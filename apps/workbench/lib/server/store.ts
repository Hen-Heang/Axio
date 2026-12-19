import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, open, readdir, rm, rmdir } from 'node:fs/promises';
import { FileGate } from './file-gate';
import { replaceFile } from './replace-file';
import { basename, join } from 'node:path';
import {
  applyTaskUpdate, createTaskRecord, emptyTaskReview, validateTaskReview, getSkill, isIdentifier, parseTemplate, skillIds, skillTemplate, validateSessionRecord,
  validateTaskRecord, validateWorkbenchProject,
} from '@ax-harness/core';
import type {
  PromptTemplate, SessionRecord, TaskRecord, TaskReviewRecord, TaskReviewValidation, TaskUpdate, WorkbenchProject,
} from '@ax-harness/core';
import { checkProjectRoot, ROOT_REASONS, sameRoot } from './roots';
import { isQualityRunId } from './verification';

/**
 * A task's reference to one recorded quality run. `fingerprint` is present when the
 * workbench ran the gates itself: it names the working tree the run checked, so a run
 * over uncommitted changes can still be matched to the tree it verified. A run
 * attached by ID from the CLI has none.
 */
export type QualityLink = { runId: string; digest: string; attachedAt: string; fingerprint?: string | null };

function isQualityLink(value: unknown): value is QualityLink {
  if (!value || typeof value !== 'object') return false;
  const link = value as Partial<QualityLink>;
  return isQualityRunId(link.runId) && typeof link.digest === 'string' && /^[0-9a-f]{64}$/.test(link.digest)
    && typeof link.attachedAt === 'string' && Number.isFinite(Date.parse(link.attachedAt))
    && (link.fingerprint === undefined || link.fingerprint === null || (typeof link.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(link.fingerprint)));
}

/**
 * Local JSON records for the workbench.
 *
 * Layout under the data home:
 *
 *   projects.json        { schemaVersion: 1, projects: WorkbenchProject[] }
 *   settings.json        { schemaVersion: 1, claudeCode: { enabled, changedAt } }
 *   tasks/<task-id>.json TaskRecord
 *   sessions/<id>.json   SessionRecord
 *   sessions/<id>.turn-<n>.jsonl  what the AI client printed during turn n
 *   prompts/<id>.md      a personal prompt template
 *   reviews/<task-id>.json         TaskReviewRecord: baseline, findings, evidence links, decision
 *   tasks/<task-id>.quality-link   the task's attached quality run
 *
 * A file name is only ever built from an identifier that has already matched the
 * schema's identifier pattern, so no request value reaches a path unchecked. Writes
 * go to a temporary sibling first and are renamed into place, so a crash leaves
 * either the old record or the new one, never half of one. Every record is validated
 * on the way in and on the way out; a file that no longer validates is reported, not
 * silently dropped or repaired.
 */

export const MAX_RECORD_BYTES = 256 * 1024;
/** Sessions keep every prompt a person sent, so they are allowed to be larger. */
export const MAX_SESSION_BYTES = 2 * 1024 * 1024;
/** Raw client output kept for one turn. The runner stops a turn that exceeds it. */
export const MAX_TURN_OUTPUT_BYTES = 8 * 1024 * 1024;
/** A review holds a baseline of up to 2000 paths, so it may be larger than a task. */
export const MAX_REVIEW_BYTES = 1024 * 1024;

export interface WorkbenchSettings {
  schemaVersion: 1;
  claudeCode: { enabled: boolean; changedAt: string | null };
}

export const DEFAULT_SETTINGS: WorkbenchSettings = { schemaVersion: 1, claudeCode: { enabled: false, changedAt: null } };

function validSettings(value: unknown): value is WorkbenchSettings {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<WorkbenchSettings>;
  const claude = record.claudeCode as Partial<WorkbenchSettings['claudeCode']> | undefined;
  return record.schemaVersion === 1
    && Object.keys(record).every(key => key === 'schemaVersion' || key === 'claudeCode')
    && !!claude && typeof claude.enabled === 'boolean'
    && (claude.changedAt === null || (typeof claude.changedAt === 'string' && !Number.isNaN(Date.parse(claude.changedAt))));
}

export interface TemplateList {
  templates: PromptTemplate[];
  unreadable: UnreadableRecord[];
}

export interface StoreError {
  code: 'invalid' | 'not-found' | 'conflict' | 'storage';
  message: string;
  issues?: { path: string; message: string }[];
}

export type StoreResult<T> = { ok: true; value: T } | { ok: false; error: StoreError };

export interface UnreadableRecord {
  file: string;
  reason: string;
}

interface ProjectsFile {
  schemaVersion: 1;
  projects: unknown[];
}

function slug(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return /^[a-z]/.test(base) ? base : `p-${base}`.replace(/-+$/, '');
}

export function newTaskId(): string {
  return `task-${randomBytes(5).toString('hex')}`;
}

export function newProjectId(name: string): string {
  return `${slug(name)}-${randomBytes(3).toString('hex')}`;
}

export function newSessionId(): string {
  return `session-${randomBytes(5).toString('hex')}`;
}

/** Reads and renames of one record take turns, so the process never blocks its own writes. */
const gate = new FileGate();

export function readBounded(file: string, limit: number = MAX_RECORD_BYTES): Promise<{ ok: true; text: string } | { ok: false; code: string }> {
  return gate.run(file, () => readUnguarded(file, limit));
}

async function readUnguarded(file: string, limit: number): Promise<{ ok: true; text: string } | { ok: false; code: string }> {
  let handle;
  try {
    handle = await open(file, 'r');
    const info = await handle.stat();
    if (!info.isFile()) return { ok: false, code: 'not-a-file' };
    if (info.size > limit) return { ok: false, code: 'too-large' };
    const buffer = Buffer.alloc(info.size);
    await handle.read(buffer, 0, info.size, 0);
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(buffer) };
  } catch (error) {
    return { ok: false, code: (error as NodeJS.ErrnoException).code ?? 'unreadable' };
  } finally {
    await handle?.close();
  }
}

/** A record larger than its limit; reported as such, unlike other storage failures. */
class RecordTooLarge extends Error {
  constructor() {
    super('Record exceeds the size limit.');
  }
}

export async function writeAtomic(file: string, value: unknown, limit: number = MAX_RECORD_BYTES): Promise<void> {
  await writeTextAtomic(file, `${JSON.stringify(value, null, 2)}\n`, limit);
}

async function writeTextAtomic(file: string, text: string, limit: number): Promise<void> {
  if (Buffer.byteLength(text) > limit) throw new RecordTooLarge();
  const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  const handle = await open(temporary, 'wx');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    // Retried briefly on Windows, where a rename over an open file can fail for a moment.
    await gate.run(file, () => replaceFile(temporary, file));
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export class WorkbenchStore {
  readonly home: string;
  private readonly platform: NodeJS.Platform;
  private readonly now: () => Date;
  /** Serialises writes within this process so two edits cannot interleave. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(home: string, options: { platform?: NodeJS.Platform; now?: () => Date } = {}) {
    this.home = home;
    this.platform = options.platform ?? process.platform;
    this.now = options.now ?? (() => new Date());
  }

  private get projectsFile(): string {
    return join(this.home, 'projects.json');
  }

  private get tasksDirectory(): string {
    return join(this.home, 'tasks');
  }

  async getQualityLink(id: string): Promise<QualityLink | 'unreadable' | null> {
    if (!isIdentifier(id)) return null;
    const read = await readBounded(join(this.tasksDirectory, `${id}.quality-link`), 2048);
    if (!read.ok) return read.code === 'ENOENT' ? null : 'unreadable';
    try {
      const value: unknown = JSON.parse(read.text);
      return isQualityLink(value) ? value : 'unreadable';
    } catch {
      return 'unreadable';
    }
  }

  async attachQualityLink(id: string, runId: string, digest: string, fingerprint?: string | null): Promise<void> {
    const link: QualityLink = { runId, digest, attachedAt: this.now().toISOString(), ...(fingerprint === undefined ? {} : { fingerprint }) };
    if (!isIdentifier(id) || !isQualityLink(link)) throw new Error('Invalid quality attachment.');
    await this.exclusive(() => writeAtomic(join(this.tasksDirectory, `${id}.quality-link`), link, 2048));
  }

  private get reviewsDirectory(): string {
    return join(this.home, 'reviews');
  }

  /**
   * A task's review record. A task nobody has reviewed yet has an empty one, which is
   * returned without being written. A file that no longer validates is reported, not
   * replaced.
   */
  async getReview(taskId: string): Promise<StoreResult<TaskReviewRecord>> {
    if (!isIdentifier(taskId)) return { ok: false, error: { code: 'not-found', message: 'No such task.' } };
    const read = await readBounded(join(this.reviewsDirectory, `${taskId}.json`), MAX_REVIEW_BYTES);
    if (!read.ok) {
      return read.code === 'ENOENT'
        ? { ok: true, value: emptyTaskReview(taskId, this.now()) }
        : { ok: false, error: { code: 'storage', message: `The review record could not be read (${read.code}).` } };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.text);
    } catch {
      return { ok: false, error: { code: 'storage', message: 'The review record is not valid JSON. It was left as it is.' } };
    }
    const checked = validateTaskReview(parsed);
    if (!checked.valid || checked.record.taskId !== taskId) {
      return { ok: false, error: { code: 'storage', message: 'The review record does not validate. It was left as it is.' } };
    }
    return { ok: true, value: checked.record };
  }

  /** Reads, changes and writes a review in one step, so two edits cannot interleave. */
  async updateReview(taskId: string, change: (review: TaskReviewRecord) => TaskReviewValidation): Promise<StoreResult<TaskReviewRecord>> {
    return this.exclusive(async () => {
      const current = await this.getReview(taskId);
      if (!current.ok) return current;
      const next = change(current.value);
      if (!next.valid) {
        return { ok: false, error: { code: 'invalid', message: next.issues[0]?.message ?? 'The review change is not valid.', issues: next.issues } };
      }
      try {
        await mkdir(this.reviewsDirectory, { recursive: true });
        await writeAtomic(join(this.reviewsDirectory, `${taskId}.json`), next.record, MAX_REVIEW_BYTES);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The review could not be saved.' } };
      }
      return { ok: true, value: next.record };
    });
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async listProjects(): Promise<{ projects: WorkbenchProject[]; unreadable: UnreadableRecord[] }> {
    const read = await readBounded(this.projectsFile);
    if (!read.ok) {
      return read.code === 'ENOENT'
        ? { projects: [], unreadable: [] }
        : { projects: [], unreadable: [{ file: 'projects.json', reason: read.code }] };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.text);
    } catch {
      return { projects: [], unreadable: [{ file: 'projects.json', reason: 'malformed JSON' }] };
    }
    const file = parsed as Partial<ProjectsFile>;
    if (!file || file.schemaVersion !== 1 || !Array.isArray(file.projects)) {
      return { projects: [], unreadable: [{ file: 'projects.json', reason: 'unexpected structure' }] };
    }
    const projects: WorkbenchProject[] = [];
    const unreadable: UnreadableRecord[] = [];
    file.projects.forEach((entry, index) => {
      const result = validateWorkbenchProject(entry);
      if (result.valid) projects.push(result.record);
      else unreadable.push({ file: `projects.json #${index + 1}`, reason: result.issues.map(issue => issue.message).join('; ') });
    });
    return { projects, unreadable };
  }

  async getProject(id: string): Promise<WorkbenchProject | undefined> {
    if (!isIdentifier(id)) return undefined;
    return (await this.listProjects()).projects.find(project => project.id === id);
  }

  addProject(input: { name?: unknown; root?: unknown }): Promise<StoreResult<WorkbenchProject>> {
    return this.exclusive(async () => {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const root = await checkProjectRoot(input.root, this.home, this.platform);
      if (!root.ok) return { ok: false, error: { code: 'invalid', message: ROOT_REASONS[root.reason] } };

      const current = await this.listProjects();
      if (current.unreadable.length) {
        return { ok: false, error: { code: 'storage', message: 'projects.json has entries that do not validate; fix or remove them before adding another.' } };
      }
      const duplicate = current.projects.find(project => sameRoot(project.root, root.root, this.platform));
      if (duplicate) return { ok: false, error: { code: 'conflict', message: `That folder is already added as “${duplicate.name}”.` } };

      const record = {
        schemaVersion: 1 as const,
        id: newProjectId(name || basename(root.root)),
        name: name || basename(root.root),
        root: root.root,
        addedAt: this.now().toISOString(),
      };
      const valid = validateWorkbenchProject(record);
      if (!valid.valid) {
        return { ok: false, error: { code: 'invalid', message: 'The project could not be recorded.', issues: valid.issues } };
      }
      try {
        await mkdir(this.home, { recursive: true });
        await writeAtomic(this.projectsFile, { schemaVersion: 1, projects: [...current.projects, valid.record] });
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The project could not be saved.' } };
      }
      return { ok: true, value: valid.record };
    });
  }

  /**
   * Takes a project off Axio's list. Only this record changes: the folder on disk, the
   * project's tasks and their sessions are left as they are (the tasks then show without
   * a project). The caller clears what else points at it.
   */
  /** The empty folder an idea's read-only planning session runs in, inside the data home. */
  ideaFolder(id: string): string {
    return join(this.home, 'ideas', id);
  }

  /**
   * Records an idea as a Personal project before any repository exists. Its root is an
   * empty folder Axio keeps in its own data home, so a read-only planning session has
   * somewhere to run that holds nothing of the person's.
   */
  addIdeaProject(input: { name?: unknown }): Promise<StoreResult<WorkbenchProject>> {
    return this.exclusive(async () => {
      const typed = typeof input.name === 'string' ? input.name.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      const name = typed || 'New idea';
      const current = await this.listProjects();
      if (current.unreadable.length) {
        return { ok: false, error: { code: 'storage', message: 'projects.json has entries that do not validate; fix or remove them before adding another.' } };
      }
      const at = this.now().toISOString();
      const record = { schemaVersion: 1 as const, id: newProjectId(name), name, root: '', addedAt: at, idea: { createdAt: at } };
      record.root = this.ideaFolder(record.id);
      const valid = validateWorkbenchProject(record);
      if (!valid.valid) return { ok: false, error: { code: 'invalid', message: 'The idea could not be recorded.', issues: valid.issues } };
      try {
        await mkdir(record.root, { recursive: true });
        await writeAtomic(this.projectsFile, { schemaVersion: 1, projects: [...current.projects, valid.record] });
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The idea could not be saved.' } };
      }
      return { ok: true, value: valid.record };
    });
  }

  /**
   * Turns an idea into a real project: the record keeps its id (so its tasks and
   * sessions stay with it), takes the new folder as its root and loses the idea mark.
   * The new root is checked like any added folder.
   */
  promoteIdea(id: string, input: { root: unknown; name?: unknown }): Promise<StoreResult<WorkbenchProject>> {
    return this.exclusive(async () => {
      const current = await this.listProjects();
      if (current.unreadable.length) return { ok: false, error: { code: 'storage', message: 'projects.json has entries that do not validate.' } };
      const found = current.projects.find(project => project.id === id);
      if (!found) return { ok: false, error: { code: 'not-found', message: 'No such idea.' } };
      if (!found.idea) return { ok: false, error: { code: 'conflict', message: 'This project is no longer an idea.' } };
      const root = await checkProjectRoot(input.root, this.home, this.platform);
      if (!root.ok) return { ok: false, error: { code: 'invalid', message: ROOT_REASONS[root.reason] } };
      const duplicate = current.projects.find(project => project.id !== id && sameRoot(project.root, root.root, this.platform));
      if (duplicate) return { ok: false, error: { code: 'conflict', message: `That folder is already added as “${duplicate.name}”.` } };
      const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 120) : found.name;
      const { idea: _idea, ...rest } = found;
      const valid = validateWorkbenchProject({ ...rest, name, root: root.root });
      if (!valid.valid) return { ok: false, error: { code: 'invalid', message: 'The project could not be recorded.', issues: valid.issues } };
      try {
        await writeAtomic(this.projectsFile, { schemaVersion: 1, projects: current.projects.map(project => project.id === id ? valid.record : project) });
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The project could not be saved.' } };
      }
      // The empty planning folder is Axio's own; remove it only if it is still empty.
      try { await rmdir(this.ideaFolder(id)); } catch { /* not empty or already gone: leave it */ }
      return { ok: true, value: valid.record };
    });
  }

  removeProject(id: string): Promise<StoreResult<WorkbenchProject>> {
    return this.exclusive(async () => {
      if (!isIdentifier(id)) return { ok: false, error: { code: 'not-found', message: 'No such project.' } };
      const current = await this.listProjects();
      if (current.unreadable.length) {
        return { ok: false, error: { code: 'storage', message: 'projects.json has entries that do not validate; fix or remove them before removing a project.' } };
      }
      const project = current.projects.find(entry => entry.id === id);
      if (!project) return { ok: false, error: { code: 'not-found', message: 'No such project.' } };
      try {
        await writeAtomic(this.projectsFile, { schemaVersion: 1, projects: current.projects.filter(entry => entry.id !== id) });
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The project could not be removed.' } };
      }
      return { ok: true, value: project };
    });
  }

  private taskFile(id: string): string {
    // Callers have checked `isIdentifier(id)`; the pattern admits no separator or dot.
    return join(this.tasksDirectory, `${id}.json`);
  }

  async getTask(id: string): Promise<StoreResult<TaskRecord>> {
    if (!isIdentifier(id)) return { ok: false, error: { code: 'not-found', message: 'No such task.' } };
    const read = await readBounded(this.taskFile(id));
    if (!read.ok) {
      return read.code === 'ENOENT'
        ? { ok: false, error: { code: 'not-found', message: 'No such task.' } }
        : { ok: false, error: { code: 'storage', message: `The task record could not be read (${read.code}).` } };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.text);
    } catch {
      return { ok: false, error: { code: 'storage', message: 'The task record is not valid JSON.' } };
    }
    const result = validateTaskRecord(parsed);
    if (!result.valid) return { ok: false, error: { code: 'storage', message: 'The task record does not validate.', issues: result.issues } };
    if (result.record.id !== id) return { ok: false, error: { code: 'storage', message: 'The task record names a different task.' } };
    return { ok: true, value: result.record };
  }

  async listTasks(projectId?: string): Promise<{ tasks: TaskRecord[]; unreadable: UnreadableRecord[] }> {
    let names: string[];
    try {
      names = await readdir(this.tasksDirectory);
    } catch {
      return { tasks: [], unreadable: [] };
    }
    const tasks: TaskRecord[] = [];
    const unreadable: UnreadableRecord[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0, -'.json'.length);
      if (!isIdentifier(id)) {
        unreadable.push({ file: name, reason: 'file name is not a task identifier' });
        continue;
      }
      const result = await this.getTask(id);
      if (!result.ok) {
        unreadable.push({ file: name, reason: result.error.message });
        continue;
      }
      if (projectId === undefined || result.value.projectId === projectId) tasks.push(result.value);
    }
    tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { tasks, unreadable };
  }

  createTask(input: { projectId?: unknown; title?: unknown; description?: unknown; acceptanceChecks?: unknown }): Promise<StoreResult<TaskRecord>> {
    return this.exclusive(async () => {
      if (typeof input.projectId !== 'string' || !(await this.getProject(input.projectId))) {
        return { ok: false, error: { code: 'invalid', message: 'Choose a registered project.' } };
      }
      const checks = Array.isArray(input.acceptanceChecks) ? input.acceptanceChecks : [];
      if (!checks.every(check => typeof check === 'string')) {
        return { ok: false, error: { code: 'invalid', message: 'Acceptance checks must be text.' } };
      }
      const created = createTaskRecord({
        id: newTaskId(),
        projectId: input.projectId,
        title: typeof input.title === 'string' ? input.title : '',
        ...(typeof input.description === 'string' ? { description: input.description } : {}),
        acceptanceChecks: checks as string[],
      }, this.now());
      if (!created.valid) return { ok: false, error: { code: 'invalid', message: 'The task is not valid.', issues: created.issues } };
      try {
        await mkdir(this.tasksDirectory, { recursive: true });
        await writeAtomic(this.taskFile(created.record.id), created.record);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The task could not be saved.' } };
      }
      return { ok: true, value: created.record };
    });
  }

  updateTask(id: string, update: TaskUpdate): Promise<StoreResult<TaskRecord>> {
    return this.exclusive(async () => {
      const current = await this.getTask(id);
      if (!current.ok) return current;
      const next = applyTaskUpdate(current.value, update, this.now());
      if (!next.valid) return { ok: false, error: { code: 'invalid', message: next.issues[0]?.message ?? 'The change is not valid.', issues: next.issues } };
      try {
        await writeAtomic(this.taskFile(id), next.record);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The task could not be saved.' } };
      }
      return { ok: true, value: next.record };
    });
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  async getSettings(): Promise<WorkbenchSettings> {
    const read = await readBounded(join(this.home, 'settings.json'));
    if (!read.ok) return DEFAULT_SETTINGS;
    try {
      const parsed: unknown = JSON.parse(read.text);
      // A damaged settings file falls back to the defaults, which keep every client off.
      return validSettings(parsed) ? parsed : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  setClaudeCodeEnabled(enabled: boolean): Promise<StoreResult<WorkbenchSettings>> {
    return this.exclusive(async () => {
      const settings: WorkbenchSettings = { schemaVersion: 1, claudeCode: { enabled, changedAt: this.now().toISOString() } };
      try {
        await mkdir(this.home, { recursive: true });
        await writeAtomic(join(this.home, 'settings.json'), settings);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The settings could not be saved.' } };
      }
      return { ok: true, value: settings };
    });
  }

  // ── Sessions ──────────────────────────────────────────────────────────────

  private get sessionsDirectory(): string {
    return join(this.home, 'sessions');
  }

  private sessionFile(id: string): string {
    // Callers have checked `isIdentifier(id)`.
    return join(this.sessionsDirectory, `${id}.json`);
  }

  private turnFile(id: string, turn: number): string {
    return join(this.sessionsDirectory, `${id}.turn-${Math.trunc(turn)}.jsonl`);
  }

  async getSession(id: string): Promise<StoreResult<SessionRecord>> {
    if (!isIdentifier(id)) return { ok: false, error: { code: 'not-found', message: 'No such session.' } };
    const read = await readBounded(this.sessionFile(id), MAX_SESSION_BYTES);
    if (!read.ok) {
      return read.code === 'ENOENT'
        ? { ok: false, error: { code: 'not-found', message: 'No such session.' } }
        : { ok: false, error: { code: 'storage', message: `The session record could not be read (${read.code}).` } };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.text);
    } catch {
      return { ok: false, error: { code: 'storage', message: 'The session record is not valid JSON.' } };
    }
    const result = validateSessionRecord(parsed);
    if (!result.valid) return { ok: false, error: { code: 'storage', message: 'The session record does not validate.', issues: result.issues } };
    if (result.record.id !== id) return { ok: false, error: { code: 'storage', message: 'The session record names a different session.' } };
    return { ok: true, value: result.record };
  }

  async listSessions(filter: { taskId?: string } = {}): Promise<{ sessions: SessionRecord[]; unreadable: UnreadableRecord[] }> {
    let names: string[];
    try {
      names = await readdir(this.sessionsDirectory);
    } catch {
      return { sessions: [], unreadable: [] };
    }
    const sessions: SessionRecord[] = [];
    const unreadable: UnreadableRecord[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0, -'.json'.length);
      if (!isIdentifier(id)) {
        unreadable.push({ file: `sessions/${name}`, reason: 'file name is not a session identifier' });
        continue;
      }
      const result = await this.getSession(id);
      if (!result.ok) {
        unreadable.push({ file: `sessions/${name}`, reason: result.error.message });
        continue;
      }
      if (filter.taskId === undefined || result.value.taskId === filter.taskId) sessions.push(result.value);
    }
    sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { sessions, unreadable };
  }

  /**
   * Writes a session after validating it. The caller computed the change from the
   * current record with core's pure functions; this only persists a valid result.
   */
  saveSession(record: SessionRecord): Promise<StoreResult<SessionRecord>> {
    return this.exclusive(() => this.writeSession(record));
  }

  /**
   * Reads a session, lets `change` compute its next state, and writes it, as one step
   * under the write lock. A change worked out from an earlier read can otherwise
   * overwrite a newer record; here `change` always sees the current one. Returning
   * null leaves the record as it is.
   */
  updateSession(id: string, change: (current: SessionRecord) => SessionRecord | null): Promise<StoreResult<SessionRecord>> {
    return this.exclusive(async () => {
      const current = await this.getSession(id);
      if (!current.ok) return current;
      const next = change(current.value);
      return next ? this.writeSession(next) : current;
    });
  }

  private async writeSession(record: SessionRecord): Promise<StoreResult<SessionRecord>> {
    const valid = validateSessionRecord(record);
    if (!valid.valid) return { ok: false, error: { code: 'invalid', message: valid.issues[0]?.message ?? 'The session is not valid.', issues: valid.issues } };
    try {
      await mkdir(this.sessionsDirectory, { recursive: true });
      await writeAtomic(this.sessionFile(record.id), valid.record, MAX_SESSION_BYTES);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // The code and the operation only: never the record, which holds the conversation.
      if (!(error instanceof RecordTooLarge)) console.error(`[axio] session ${record.id} could not be written: ${code ?? 'unknown'} (${(error as NodeJS.ErrnoException).syscall ?? 'write'})`);
      const message = error instanceof RecordTooLarge
        ? 'The session could not be saved: it has reached its size limit.'
        : `The session could not be saved. The data home could not be written (${code ?? 'unknown error'}); try again.`;
      return { ok: false, error: { code: 'storage', message } };
    }
    return { ok: true, value: valid.record };
  }

  /** Appends lines of client output to a turn's log. Not atomic: a log may end mid-turn. */
  async appendTurnOutput(id: string, turn: number, lines: string): Promise<void> {
    if (!isIdentifier(id)) throw new Error('Invalid session identifier.');
    await mkdir(this.sessionsDirectory, { recursive: true });
    await appendFile(this.turnFile(id, turn), lines, 'utf8');
  }

  async readTurnOutput(id: string, turn: number): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (!isIdentifier(id)) return { ok: false, reason: 'Invalid session identifier.' };
    const read = await readBounded(this.turnFile(id, turn), MAX_TURN_OUTPUT_BYTES + 64 * 1024);
    if (read.ok) return read;
    return { ok: false, reason: read.code === 'ENOENT' ? 'No output was recorded for this turn.' : `The output log could not be read (${read.code}).` };
  }

  // ── Prompt templates ──────────────────────────────────────────────────────

  private get promptsDirectory(): string {
    return join(this.home, 'prompts');
  }

  /** Built-in templates (generated from the harness skills) followed by personal ones. */
  async listTemplates(): Promise<TemplateList> {
    const builtIn = skillIds.map(id => skillTemplate(getSkill(id)!));
    const reserved = new Set(builtIn.map(template => template.id));
    let names: string[] = [];
    try {
      names = await readdir(this.promptsDirectory);
    } catch {
      // No personal templates yet.
    }
    const personal: PromptTemplate[] = [];
    const unreadable: UnreadableRecord[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith('.md')) continue;
      const id = name.slice(0, -'.md'.length);
      const file = `prompts/${name}`;
      if (!isIdentifier(id)) {
        unreadable.push({ file, reason: 'file name is not a template identifier' });
        continue;
      }
      const read = await readBounded(join(this.promptsDirectory, name));
      if (!read.ok) {
        unreadable.push({ file, reason: read.code });
        continue;
      }
      const parsed = parseTemplate(read.text);
      if (!parsed.valid) {
        unreadable.push({ file, reason: parsed.issues.map(issue => issue.message).join('; ') });
      } else if (parsed.template.id !== id) {
        unreadable.push({ file, reason: `its id "${parsed.template.id}" does not match the file name` });
      } else if (reserved.has(id)) {
        unreadable.push({ file, reason: `"${id}" is a built-in template name` });
      } else {
        personal.push(parsed.template);
      }
    }
    return { templates: [...builtIn, ...personal], unreadable };
  }

  async getTemplate(id: string): Promise<PromptTemplate | undefined> {
    if (!isIdentifier(id)) return undefined;
    return (await this.listTemplates()).templates.find(template => template.id === id);
  }

  /** Saves a personal template. Built-in names are refused; an existing personal one is replaced. */
  saveTemplate(source: unknown): Promise<StoreResult<PromptTemplate>> {
    return this.exclusive(async () => {
      if (typeof source !== 'string') return { ok: false, error: { code: 'invalid', message: 'Send the template text.' } };
      const parsed = parseTemplate(source);
      if (!parsed.valid) return { ok: false, error: { code: 'invalid', message: parsed.issues[0]?.message ?? 'The template is not valid.', issues: parsed.issues } };
      if (skillIds.includes(parsed.template.id)) {
        return { ok: false, error: { code: 'conflict', message: `"${parsed.template.id}" is a built-in template. Choose another id.` } };
      }
      try {
        await mkdir(this.promptsDirectory, { recursive: true });
        await writeTextAtomic(join(this.promptsDirectory, `${parsed.template.id}.md`), parsed.template.source, MAX_RECORD_BYTES);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The template could not be saved.' } };
      }
      return { ok: true, value: parsed.template };
    });
  }
}
