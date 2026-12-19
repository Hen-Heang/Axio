import { createHash, randomBytes } from 'node:crypto';
import { appendFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { gitClient, isHarnessRecord, isSecretPath } from '@ax-harness/core';
import { unifiedDiff, type TextDiff } from '../text-diff';

/*
 * Personal checkpoints (AGENTS.md, *Checkpoints*): what each AI turn of a Build terminal
 * changed, so it can be read as its own diff and undone or redone safely.
 *
 * The relay (hook-relay.mjs) appends to `<data home>/checkpoints/<project>/log.jsonl`:
 * turn boundaries (UserPromptSubmit, Stop, StopFailure, Interrupt), each file Claude Code's
 * Write/Edit/MultiEdit/NotebookEdit touches, before (PreToolUse) and after (PostToolUse),
 * and that a shell command ran. File contents go to `blobs/<sha256>`, deduplicated, 512 KB
 * per file and 100 MB per project at most. Nothing is written in the repository, and Git
 * (index, commits, stash) is never touched.
 *
 * This module reads that log into turns, diffs a turn's before and after, and restores one
 * direction or the other only when every file is exactly as the turn left it (or as it
 * found it, for redo): never over the person's own later edits, never for a staged file,
 * never on another branch, never through a link or outside the root, and all or nothing.
 */

export const MAX_STORE_BYTES = 100 * 1024 * 1024;
const HASH = /^[0-9a-f]{64}$/;
const TURN_ID = /^[0-9a-f]{16}$/;
const TERMINAL = /^term-[0-9a-f]{12}$/;

export function checkpointDir(home: string, projectId: string): string {
  return join(home, 'checkpoints', projectId);
}

/** A file's state: a content hash, null for "did not exist", undefined for "not captured". */
type State = string | null | undefined;

export interface TurnFile {
  path: string;
  before: State;
  after: State;
  /** Why a state was not captured: excluded, too-large, binary, outside, storage-full… */
  note?: string;
}

export interface Turn {
  id: string;
  number: number;
  terminalId: string;
  sessionId: string | null;
  promptId: string | null;
  startedAt: number;
  endedAt: number | null;
  ended: 'Stop' | 'StopFailure' | 'Interrupt' | null;
  branch: string | null;
  files: TurnFile[];
  /** A shell command ran in this turn: files it changed are not captured. */
  shell: boolean;
  state: 'applied' | 'undone';
}

interface LogLine {
  at: number;
  event: string;
  terminalId?: string;
  sessionId?: string;
  promptId?: string;
  tool?: string;
  path?: string;
  hash?: string | null;
  note?: string;
  branch?: string;
  turn?: string;
}

function parse(text: string): LogLine[] {
  const lines: LogLine[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    try {
      const value = JSON.parse(raw) as Record<string, unknown>;
      if (typeof value['event'] !== 'string' || typeof value['at'] !== 'number') continue;
      const hash = value['hash'];
      lines.push({
        at: value['at'],
        event: value['event'],
        ...(typeof value['terminalId'] === 'string' && TERMINAL.test(value['terminalId']) ? { terminalId: value['terminalId'] } : {}),
        ...(typeof value['sessionId'] === 'string' ? { sessionId: value['sessionId'] } : {}),
        ...(typeof value['promptId'] === 'string' ? { promptId: value['promptId'] } : {}),
        ...(typeof value['tool'] === 'string' ? { tool: value['tool'] } : {}),
        ...(typeof value['path'] === 'string' && value['path'].length <= 500 ? { path: value['path'] } : {}),
        ...(hash === null || (typeof hash === 'string' && HASH.test(hash)) ? { hash: hash as string | null } : {}),
        ...(typeof value['note'] === 'string' ? { note: value['note'] } : {}),
        ...(typeof value['branch'] === 'string' ? { branch: value['branch'] } : {}),
        ...(typeof value['turn'] === 'string' && TURN_ID.test(value['turn']) ? { turn: value['turn'] } : {}),
      });
    } catch {
      // A torn or foreign line is skipped, never guessed.
    }
  }
  return lines;
}

const turnId = (terminalId: string, promptId: string | null, at: number) =>
  createHash('sha256').update(`${terminalId}\n${promptId ?? ''}\n${at}`).digest('hex').slice(0, 16);

/** The log, as turns in order. Pure, for the tests. */
export function buildTurns(lines: readonly LogLine[]): Turn[] {
  const turns: Turn[] = [];
  const current = new Map<string, Turn>();
  const byId = new Map<string, Turn>();
  const seenBefore = new Set<string>();
  for (const line of lines) {
    if (line.event === 'Undo' || line.event === 'Redo') {
      const turn = line.turn ? byId.get(line.turn) : undefined;
      if (turn) turn.state = line.event === 'Undo' ? 'undone' : 'applied';
      continue;
    }
    if (!line.terminalId) continue;
    if (line.event === 'UserPromptSubmit') {
      const turn: Turn = {
        id: turnId(line.terminalId, line.promptId ?? null, line.at),
        number: turns.length + 1,
        terminalId: line.terminalId,
        sessionId: line.sessionId ?? null,
        promptId: line.promptId ?? null,
        startedAt: line.at,
        endedAt: null,
        ended: null,
        branch: line.branch ?? null,
        files: [],
        shell: false,
        state: 'applied',
      };
      turns.push(turn);
      byId.set(turn.id, turn);
      current.set(line.terminalId, turn);
      continue;
    }
    let turn = current.get(line.terminalId);
    // An event of an earlier prompt belongs to that prompt's turn, never the current one.
    if (turn && line.promptId && turn.promptId && line.promptId !== turn.promptId) {
      turn = turns.findLast(item => item.terminalId === line.terminalId && item.promptId === line.promptId);
    }
    if (!turn) continue;
    if (line.event === 'Stop' || line.event === 'StopFailure' || line.event === 'Interrupt') {
      if (turn.ended === null) { turn.ended = line.event; turn.endedAt = line.at; }
      continue;
    }
    if (line.event === 'PreToolUse' && line.tool === 'Bash') { turn.shell = true; continue; }
    if ((line.event === 'PreToolUse' || line.event === 'PostToolUse') && line.path !== undefined) {
      let file = turn.files.find(item => item.path === line.path);
      if (!file) { file = { path: line.path, before: undefined, after: undefined }; turn.files.push(file); }
      const state: State = line.note ? undefined : line.hash;
      if (line.note) file.note = line.note;
      // The first "before" of the turn is its starting state; the last "after" its result.
      const key = `${turn.id}\0${line.path}`;
      if (line.event === 'PreToolUse' && !seenBefore.has(key)) {
        file.before = state;
        seenBefore.add(key);
      }
      if (line.event === 'PostToolUse') file.after = state;
    }
  }
  return turns;
}

async function readLog(home: string, projectId: string): Promise<LogLine[]> {
  try {
    return parse(await readFile(join(checkpointDir(home, projectId), 'log.jsonl'), 'utf8'));
  } catch {
    return [];
  }
}

export async function listTurns(home: string, projectId: string): Promise<Turn[]> {
  return buildTurns(await readLog(home, projectId));
}

export async function storageUsage(home: string, projectId: string): Promise<{ bytes: number; blobs: number; limit: number }> {
  const blobs = join(checkpointDir(home, projectId), 'blobs');
  let bytes = 0;
  let count = 0;
  try {
    for (const name of await readdir(blobs)) {
      if (!HASH.test(name)) continue;
      bytes += (await stat(join(blobs, name))).size;
      count += 1;
    }
  } catch {
    // No checkpoints yet.
  }
  try { bytes += (await stat(join(checkpointDir(home, projectId), 'log.jsonl'))).size; } catch { /* none */ }
  return { bytes, blobs: count, limit: MAX_STORE_BYTES };
}

async function blob(home: string, projectId: string, hash: string): Promise<Buffer | null> {
  if (!HASH.test(hash)) return null;
  try {
    const content = await readFile(join(checkpointDir(home, projectId), 'blobs', hash));
    return createHash('sha256').update(content).digest('hex') === hash ? content : null;
  } catch {
    return null;
  }
}

async function text(home: string, projectId: string, state: State): Promise<string | null | undefined> {
  if (state === undefined) return undefined;
  if (state === null) return null;
  const content = await blob(home, projectId, state);
  return content === null ? undefined : content.toString('utf8');
}

export interface TurnFileDiff extends TextDiff {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'unchanged' | 'not-captured';
  note?: string;
}

/** What one turn changed, file by file: its own before and after, never the whole Git history. */
export async function turnDiff(home: string, projectId: string, turn: Turn): Promise<TurnFileDiff[]> {
  const out: TurnFileDiff[] = [];
  for (const file of turn.files) {
    if (isSecretPath(file.path)) continue;
    const before = await text(home, projectId, file.before);
    const after = await text(home, projectId, file.after);
    if (before === undefined || after === undefined) {
      out.push({ path: file.path, status: 'not-captured', text: '', additions: 0, deletions: 0, tooLarge: false, note: file.note ?? 'not captured' });
      continue;
    }
    const diff = unifiedDiff(file.path, before, after);
    const status = before === null && after !== null ? 'added' : after === null && before !== null ? 'deleted' : diff.text ? 'modified' : 'unchanged';
    out.push({ path: file.path, status, ...diff });
  }
  return out;
}

export interface RestoreFile {
  path: string;
  action: 'write' | 'delete' | 'none';
  ok: boolean;
  reason?: string;
}

export interface RestorePlan {
  turn: string;
  direction: 'undo' | 'redo';
  files: RestoreFile[];
  /** Why it cannot run; empty when it can. */
  blocked: string[];
  /** True but not blocking: what a restore does not cover. */
  warnings: string[];
  /** Ties a confirmation to this exact plan and these exact file states. */
  digest: string;
}

async function hashOnDisk(root: string, path: string): Promise<{ state: State; reason?: string }> {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { state: undefined, reason: 'outside the project' };
  let info;
  try { info = await lstat(absolute); } catch { return { state: null }; }
  if (info.isSymbolicLink() || !info.isFile()) return { state: undefined, reason: 'not a regular file' };
  const realRoot = await realpath(root);
  const realRel = relative(realRoot, await realpath(absolute));
  if (realRel.startsWith('..') || isAbsolute(realRel)) return { state: undefined, reason: 'outside the project' };
  return { state: createHash('sha256').update(await readFile(absolute)).digest('hex') };
}

function safePath(path: string): boolean {
  if (!path || path.includes('\0') || isAbsolute(path) || path.split(/[\\/]/).includes('..')) return false;
  if (/(^|[\\/])\.git([\\/]|$)/.test(path)) return false;
  return !isSecretPath(path) && !isHarnessRecord(path);
}

/** A restore plan, checked against the files as they are now. Changes nothing. */
export async function planRestore(home: string, projectId: string, root: string, turns: readonly Turn[], id: string, direction: 'undo' | 'redo'): Promise<RestorePlan | null> {
  const turn = turns.find(item => item.id === id);
  if (!turn) return null;
  const blocked: string[] = [];
  const warnings: string[] = [];
  if (turn.ended === null) blocked.push('This AI turn has not finished.');
  if (direction === 'undo' && turn.state === 'undone') blocked.push('This change is already undone.');
  if (direction === 'redo' && turn.state === 'applied') blocked.push('This change is already applied.');
  if (turn.files.length === 0) blocked.push('No file edits were recorded in this turn.');
  if (turn.shell) warnings.push('Shell commands ran in this turn. Files they changed were not captured and are not restored.');
  warnings.push('Code only: browser storage, databases and other side effects are not restored.');

  const git = gitClient(root, { timeoutSeconds: 10 });
  const branch = await git.run({ op: 'current-branch' });
  const current = branch.exitCode === 0 ? branch.stdout.trim() : null;
  if (turn.branch && turn.branch !== 'detached' && current !== null && current !== turn.branch) blocked.push(`The branch changed: this turn ran on ${turn.branch}, the folder is now on ${current}.`);
  const staged = await git.run({ op: 'staged' });
  const stagedPaths = new Set(staged.exitCode === 0 ? staged.stdout.split('\0').filter(Boolean) : []);

  // A later AI turn that is still applied and touched the same file must be undone first.
  const later = turns.filter(item => item.startedAt > turn.startedAt && item.state === 'applied');
  const files: RestoreFile[] = [];
  const states: string[] = [];
  for (const file of turn.files) {
    const expected = direction === 'undo' ? file.after : file.before;
    const target = direction === 'undo' ? file.before : file.after;
    const entry: RestoreFile = { path: file.path, action: target === null ? 'delete' : 'write', ok: false };
    if (!safePath(file.path)) entry.reason = 'not restorable here (outside the project, .git, or credential-like)';
    else if (expected === undefined || target === undefined) entry.reason = `not captured (${file.note ?? 'unknown'})`;
    else if (target !== null && (await blob(home, projectId, target)) === null) entry.reason = 'the saved version is missing';
    else if (direction === 'undo' && later.some(item => item.files.some(other => other.path === file.path))) entry.reason = 'a later AI change touched this file: undo that one first';
    else if (stagedPaths.has(file.path)) entry.reason = 'staged in Git: unstage it first';
    else {
      const disk = await hashOnDisk(root, file.path);
      states.push(`${file.path}\0${String(disk.state)}`);
      if (disk.reason) entry.reason = disk.reason;
      else if (disk.state !== expected) entry.reason = direction === 'undo' ? 'changed after the AI turn (your edit or another change): not overwritten' : 'changed since the undo: not overwritten';
      else if (expected === target) { entry.action = 'none'; entry.ok = true; }
      else entry.ok = true;
    }
    files.push(entry);
  }
  const notOk = files.filter(item => !item.ok);
  if (notOk.length > 0) blocked.push(`${notOk.length} file${notOk.length === 1 ? '' : 's'} cannot be restored safely.`);
  const digest = createHash('sha256').update(JSON.stringify({ id, direction, files, states })).digest('hex');
  return { turn: id, direction, files, blocked, warnings, digest };
}

const busy = new Set<string>();

/**
 * Applies a plan the person confirmed (by its digest), all or nothing: every file is written
 * to a temporary file and renamed into place; if any step fails, the files already changed
 * are put back from their saved versions, and what each file holds is reported.
 */
export async function applyRestore(home: string, projectId: string, root: string, id: string, direction: 'undo' | 'redo', digest: string): Promise<{ ok: true; plan: RestorePlan } | { ok: false; status: number; error: string; plan?: RestorePlan }> {
  if (busy.has(projectId)) return { ok: false, status: 409, error: 'A restore is already running for this project.' };
  busy.add(projectId);
  try {
    const turns = await listTurns(home, projectId);
    const plan = await planRestore(home, projectId, root, turns, id, direction);
    if (!plan) return { ok: false, status: 404, error: 'No such checkpoint.' };
    if (plan.digest !== digest) return { ok: false, status: 409, error: 'The files changed since the preview. Review it again.', plan };
    if (plan.blocked.length > 0) return { ok: false, status: 409, error: plan.blocked.join(' '), plan };
    const turn = turns.find(item => item.id === id)!;
    const done: { path: string; previous: string | null }[] = [];
    try {
      for (const file of plan.files) {
        if (file.action === 'none') continue;
        const record = turn.files.find(item => item.path === file.path)!;
        const previous = (direction === 'undo' ? record.after : record.before) as string | null;
        const target = (direction === 'undo' ? record.before : record.after) as string | null;
        await put(home, projectId, root, file.path, target);
        done.push({ path: file.path, previous });
      }
    } catch (error) {
      const failures: string[] = [];
      for (const item of done.reverse()) {
        try { await put(home, projectId, root, item.path, item.previous); } catch { failures.push(item.path); }
      }
      return {
        ok: false,
        status: 500,
        error: failures.length
          ? `The restore failed (${(error as Error).message}) and these files could not be put back: ${failures.join(', ')}. Their saved versions are kept in Axio's checkpoints.`
          : `The restore failed (${(error as Error).message}); every file was put back as it was.`,
        plan,
      };
    }
    await appendFile(join(checkpointDir(home, projectId), 'log.jsonl'), `${JSON.stringify({ at: Date.now(), event: direction === 'undo' ? 'Undo' : 'Redo', turn: id })}\n`);
    return { ok: true, plan };
  } finally {
    busy.delete(projectId);
  }
}

/** Writes a saved version (or removes the file, for null) atomically, inside the root. */
async function put(home: string, projectId: string, root: string, path: string, state: string | null): Promise<void> {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('outside the project');
  if (state === null) { await rm(absolute, { force: true }); return; }
  const content = await blob(home, projectId, state);
  if (content === null) throw new Error(`the saved version of ${path} is missing`);
  const folder = dirname(absolute);
  await mkdir(folder, { recursive: true });
  const realFolder = relative(await realpath(root), await realpath(folder));
  if (realFolder.startsWith('..') || isAbsolute(realFolder)) throw new Error('outside the project');
  const temporary = join(folder, `.axio-restore-${randomBytes(6).toString('hex')}`);
  await writeFile(temporary, content);
  try { await rename(temporary, absolute); } catch (error) { await rm(temporary, { force: true }); throw error; }
}

