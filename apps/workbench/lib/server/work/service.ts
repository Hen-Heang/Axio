import { readdir, realpath, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { isIdentifier } from '@ax-harness/core';
import { applyResult, readiness, type ResultInput } from '@/lib/work/verification';
import { validateIssues } from '@/lib/work/issues';
import { readWorktree } from '../task-review';
import { revisionSince } from '@/lib/work/revisions';
import { summaryDraft, type SummaryFormat, type SummaryLanguage } from '@/lib/work/summary';
import { assembleContext, CONTEXT_PRESETS, contextSections } from '@/lib/work/context';
import { isFailing, REVIEW_STATE_LABEL, reviewStatus, type ReviewStatus } from '@/lib/work/review-state';
import type { WorkbenchStore } from '../store';
import type { RepositoryService } from '../repos/repositories';
import { matchRepository, type MatchResult, type RepoCandidate } from '@/lib/work/matching';
import { isExternalId, ProviderError, type ConnectionStatus, type ExternalTask, type ExternalTaskProvider } from './external-task';
import { McpRelay, validEndpoint } from './mcp-relay';
import { DemoProvider, WeAdpProvider } from './providers';
import { cleanText, parseTask } from './we-adp-parse';
import { mergeRemote, recordKey, type Connection, type Source, type WorkRecord, type WorkStore } from './work-store';

/**
 * Work mode's one entry point for routes and pages. It decides which source is active,
 * refreshes from it, and keeps WE-ADP's data and the person's local work apart.
 * Nothing here writes to WE-ADP: the providers have no write method.
 */

export type WorkResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

function providerError(error: unknown): { ok: false; status: number; error: string } {
  if (error instanceof ProviderError) {
    const status = error.kind === 'not-found' ? 404 : error.kind === 'disabled' ? 409 : error.kind === 'auth-required' ? 401 : 502;
    return fail(status, error.message);
  }
  return fail(500, 'Something went wrong while reading WE-ADP.');
}

export interface ScopeInfo {
  provider: string;
  scope: string;
  demo: boolean;
}

export class WorkService {
  private relay: { endpoint: string; relay: McpRelay } | null = null;
  /** One list refresh at a time; a second request joins the first instead of starting another. */
  private listing: Promise<WorkResult<{ count: number }>> | null = null;
  private listController: AbortController | null = null;
  private readonly detailing = new Map<string, Promise<WorkResult<WorkRecord>>>();
  /** The local repository index, for matching and for connecting a discovered repository. */
  repositories: RepositoryService | null = null;

  constructor(readonly work: WorkStore, readonly records: WorkbenchStore, private readonly makeRelay: (endpoint: { url: string; http: boolean }) => McpRelay = endpoint => new McpRelay({ endpoint })) {}

  /** Stops the relay, e.g. when the source changes or Axio stops. */
  stop(): void {
    this.listController?.abort();
    this.relay?.relay.close();
    this.relay = null;
  }

  scopeFor(connection: Connection): ScopeInfo | null {
    if (connection.source === 'demo') return { provider: 'demo', scope: 'demo', demo: true };
    if (connection.source === 'we-adp' && connection.endpoint) {
      const endpoint = validEndpoint(connection.endpoint);
      if (endpoint.ok) return { provider: 'we-adp', scope: new URL(endpoint.url).host, demo: false };
    }
    return null;
  }

  async provider(): Promise<{ provider: ExternalTaskProvider; info: ScopeInfo; connection: Connection } | null> {
    const connection = await this.work.getConnection();
    const info = this.scopeFor(connection);
    if (!info) return null;
    if (info.provider === 'demo') return { provider: new DemoProvider(), info, connection };
    const endpoint = validEndpoint(connection.endpoint);
    if (!endpoint.ok) return null;
    if (!this.relay || this.relay.endpoint !== endpoint.url) {
      this.relay?.relay.close();
      this.relay = { endpoint: endpoint.url, relay: this.makeRelay(endpoint) };
    }
    return { provider: new WeAdpProvider(this.relay.relay), info, connection };
  }

  async status(test = false): Promise<ConnectionStatus & { source: Source; endpointSet: boolean; cacheRemote: boolean; sync: Awaited<ReturnType<WorkStore['getSync']>> }> {
    const connection = await this.work.getConnection();
    const sync = await this.work.getSync();
    const base = { source: connection.source, endpointSet: !!connection.endpoint, cacheRemote: connection.cacheRemote, sync };
    if (connection.source === 'none') {
      return { ...base, provider: 'none', state: 'not-configured', message: 'Connect WE-ADP to load your assigned TRDs.', capabilities: [], demo: false };
    }
    const active = await this.provider();
    if (!active) return { ...base, provider: connection.source, state: 'not-configured', message: 'Enter the WE-ADP MCP endpoint in Settings → Connections.', capabilities: [], demo: false };
    // Without an explicit test, report the last known state instead of starting the relay.
    if (!test && !active.info.demo && !this.relay?.relay.running) {
      return { ...base, provider: active.info.provider, state: sync.error ? 'error' : 'disabled', message: sync.error ?? 'Not connected yet. Refresh or test the connection to start.', capabilities: [], demo: false };
    }
    return { ...base, ...await active.provider.getConnectionStatus() };
  }

  async setConnection(input: { source?: unknown; endpoint?: unknown; cacheRemote?: unknown }): Promise<WorkResult<Connection>> {
    const current = await this.work.getConnection();
    const next: Connection = { ...current, changedAt: this.work.timestamp() };
    if (input.source !== undefined) {
      if (input.source !== 'none' && input.source !== 'we-adp' && input.source !== 'demo') return fail(400, 'Choose WE-ADP, Demo data or none.');
      next.source = input.source;
    }
    if (input.endpoint !== undefined) {
      if (input.endpoint === null || input.endpoint === '') next.endpoint = null;
      else {
        const endpoint = validEndpoint(input.endpoint);
        if (!endpoint.ok) return fail(400, endpoint.error);
        next.endpoint = endpoint.url;
      }
    }
    if (input.cacheRemote !== undefined) {
      if (typeof input.cacheRemote !== 'boolean') return fail(400, 'cacheRemote must be true or false.');
      next.cacheRemote = input.cacheRemote;
    }
    if (next.source === 'we-adp' && !next.endpoint) return fail(400, 'Enter the WE-ADP MCP endpoint first.');
    this.stop();
    await this.work.exclusive(() => this.work.saveConnection(next));
    return { ok: true, value: next };
  }

  /** The records of the active source, plus manual imports, newest activity first. */
  async listRecords(): Promise<{ records: WorkRecord[]; info: ScopeInfo | null; unreadable: number }> {
    const connection = await this.work.getConnection();
    const info = this.scopeFor(connection);
    const { records, unreadable } = await this.work.list();
    const visible = records.filter(record => record.provider === 'manual' || (info !== null && record.provider === info.provider && record.scope === info.scope));
    return { records: visible, info, unreadable };
  }

  refreshList(): Promise<WorkResult<{ count: number }>> {
    this.listing ??= this.doRefreshList().finally(() => { this.listing = null; });
    return this.listing;
  }

  private async doRefreshList(): Promise<WorkResult<{ count: number }>> {
    const active = await this.provider();
    if (!active) return fail(409, 'Connect WE-ADP (or choose Demo data) in Settings → Connections first.');
    this.listController = new AbortController();
    const now = this.work.timestamp();
    const sync = { schemaVersion: 1 as const, provider: active.info.provider, scope: active.info.scope, lastAttemptAt: now, lastSyncedAt: (await this.work.getSync()).lastSyncedAt, error: null as string | null };
    let tasks: ExternalTask[];
    try {
      tasks = (await this.retry(() => active.provider.listMyTasks(this.listController!.signal))).tasks;
    } catch (error) {
      const result = providerError(error);
      await this.work.exclusive(() => this.work.saveSync({ ...sync, error: result.error }));
      return result;
    }
    await this.work.exclusive(async () => {
      const { records } = await this.work.list();
      const mine = new Map(records.filter(record => record.provider === active.info.provider && record.scope === active.info.scope).map(record => [record.externalId, record]));
      const returned = new Set<string>();
      for (const task of tasks) {
        returned.add(task.externalId);
        const existing = mine.get(task.externalId);
        const record = existing ? mergeRemote(existing, task, false, now) : this.work.fresh(active.info.provider, active.info.scope, task, false);
        await this.work.save(record, active.connection.cacheRemote);
      }
      // Disappeared TRDs are marked, never deleted: their local work stays.
      for (const [id, record] of mine) {
        if (!returned.has(id) && !record.missingSince) await this.work.save({ ...record, missingSince: now }, active.connection.cacheRemote);
      }
      await this.work.saveSync({ ...sync, lastSyncedAt: now });
    });
    return { ok: true, value: { count: tasks.length } };
  }

  /** Read-only failures that may pass on a second try (a timeout or a dropped relay) are retried once. */
  private async retry<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof ProviderError && (error.kind === 'timeout' || error.kind === 'unavailable') && !this.listController?.signal.aborted) return work();
      throw error;
    }
  }

  async get(key: string): Promise<WorkRecord | null> {
    return this.work.get(key);
  }

  /**
   * Clear cached TRDs: WE-ADP's text leaves the disk at once. With caching on, the next
   * refresh caches it again; turn caching off to keep it in memory only.
   */
  async clearCache(): Promise<{ cleared: number }> {
    const cleared = await this.work.dropCachedRemote();
    this.work.forgetRemote();
    return { cleared };
  }

  /** The TRD whose workspace is this task, if any. */
  async recordForTask(taskId: string): Promise<WorkRecord | null> {
    const { records } = await this.work.list();
    const found = records.find(record => record.local.taskId === taskId);
    return found ? this.work.get(found.key) : null;
  }

  /** Fetches the detail and review of one TRD. Concurrent requests for the same TRD share one fetch. */
  refreshTask(key: string): Promise<WorkResult<WorkRecord>> {
    const running = this.detailing.get(key);
    if (running) return running;
    const work = this.doRefreshTask(key).finally(() => this.detailing.delete(key));
    this.detailing.set(key, work);
    return work;
  }

  private async doRefreshTask(key: string): Promise<WorkResult<WorkRecord>> {
    const record = await this.work.get(key);
    if (!record) return fail(404, 'No such TRD in Axio.');
    if (record.provider === 'manual') return fail(409, 'A manually imported TRD is refreshed by importing it again.');
    const active = await this.provider();
    if (!active || active.info.provider !== record.provider || active.info.scope !== record.scope) return fail(409, 'This TRD belongs to a source that is not active now.');
    let task: ExternalTask;
    let review;
    try {
      task = await active.provider.getTask(record.externalId);
      review = await active.provider.getReview(record.externalId);
    } catch (error) {
      return providerError(error);
    }
    return this.work.exclusive(async () => {
      const current = await this.work.get(key) ?? record;
      const next = mergeRemote(current, task, true, this.work.timestamp(), review);
      await this.work.save(next, active.connection.cacheRemote);
      return { ok: true as const, value: next };
    });
  }

  /**
   * Manual import: the JSON `get_trd` returned (pasted from Claude Code), or a form with a
   * TRD number, title, description and one criterion per line. Stored under `manual`.
   * Importing the same TRD again updates its remote part only.
   */
  async importManual(input: Record<string, unknown>): Promise<WorkResult<WorkRecord>> {
    let task: ExternalTask;
    if (typeof input['json'] === 'string') {
      let payload: unknown;
      try {
        payload = JSON.parse(input['json']);
      } catch {
        return fail(400, 'That is not valid JSON. Paste the whole get_trd result, or use the form.');
      }
      try {
        task = { ...parseTask(payload), provider: 'manual' };
      } catch (error) {
        return providerError(error);
      }
    } else {
      const externalId = cleanText(input['externalId'], 64);
      const title = cleanText(input['title'], 300);
      if (!externalId || !isExternalId(externalId)) return fail(400, 'Enter the TRD number, e.g. TRD-000000-001.');
      if (!title) return fail(400, 'Enter the TRD title.');
      const lines = (cleanText(input['criteria'], 20_000) ?? '').split('\n').map(line => line.trim()).filter(Boolean).slice(0, 32);
      const description = cleanText(input['description']);
      task = {
        provider: 'manual', externalId, title,
        acceptanceCriteria: lines.map((line, index) => {
          const match = /^(AC-\d{1,3})\s*[:.)-]?\s*(.+)$/i.exec(line);
          return match ? { id: match[1]!.toUpperCase(), text: match[2]! } : { id: `AC-${String(index + 1).padStart(2, '0')}`, text: line };
        }),
        ...(description ? { description } : {}),
      };
    }
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const key = recordKey('manual', task.externalId);
      const existing = await this.work.get(key);
      const now = this.work.timestamp();
      const record = existing ? mergeRemote(existing, task, true, now) : this.work.fresh('manual', 'manual', task, true);
      await this.work.save(record, connection.cacheRemote);
      return { ok: true as const, value: record };
    });
  }

  /** The external project a mapping is remembered under; null when WE-ADP named none. */
  mappingKey(record: WorkRecord): string | null {
    const project = record.remote?.externalProjectId ?? record.remote?.repository ?? record.remote?.externalProjectName;
    return project ? `${record.provider}:${project}` : null;
  }

  /** The person's confirmed choice of local repository (and module) for a TRD. */
  /**
   * Maps a TRD to a registered repository (and optionally a module folder in it).
   *
   * Only Work repositories are accepted. A Personal one is refused unless `reclassify`
   * is true: the person chose, after being told, to move it to Work. `remember` (default
   * true) also keeps the choice for every TRD of the same WE-ADP project; false makes it
   * an override for this TRD only. A module must be an existing folder inside the root.
   */
  async map(key: string, input: { projectId?: unknown; repositoryId?: unknown; module?: unknown; remember?: unknown; reclassify?: unknown }): Promise<WorkResult<WorkRecord>> {
    const moduleName = cleanText(input.module, 120) ?? null;
    // A module is a label for a folder inside the root; segments may not start with a dot, so `..` is impossible.
    if (moduleName !== null && !/^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(moduleName)) return fail(400, 'A module is a folder name such as olv-api.');
    // A repository discovered in a Work scan folder is registered first; it is Work by where it was found.
    // Everything that can be refused is checked before it is registered, and it is marked Work at once,
    // so a refused request never leaves it behind as a Personal project.
    let discovered = false;
    if (input.projectId === undefined && input.repositoryId !== undefined) {
      if (!this.repositories) return fail(409, 'Repository discovery is not available.');
      const indexed = await this.repositories.indexed(input.repositoryId, 'work');
      if (!indexed) return fail(404, 'That repository is not in this mode’s index. Discover again.');
      if (moduleName !== null && !(await moduleFolder(indexed.root, moduleName))) return fail(400, `No folder named ${moduleName} in ${indexed.name}.`);
      const work = await this.workProjects();
      const connected = await this.repositories.connect(input.repositoryId, 'work', id => work.has(id));
      if (!connected.ok) return connected;
      const marked = await this.setProjectScope(connected.value.id, true);
      if (!marked.ok) return marked;
      input = { ...input, projectId: connected.value.id };
      discovered = true;
    }
    if (typeof input.projectId !== 'string' || !isIdentifier(input.projectId)) return fail(400, 'Choose a registered project.');
    const project = await this.records.getProject(input.projectId);
    if (!project) return fail(404, 'That project is not registered.');
    if (!discovered && !(await this.workProjects()).has(project.id) && input.reclassify !== true) {
      return fail(409, `${project.name} is a Personal repository. Choose a Work repository, or move this one to Work explicitly.`);
    }
    if (moduleName !== null && !(await moduleFolder(project.root, moduleName))) return fail(400, `No folder named ${moduleName} in ${project.name}.`);
    const identity = this.repositories ? await this.repositories.identityOfRoot(project.root) : null;
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const record = await this.work.get(key);
      if (!record) return fail(404, 'No such TRD in Axio.');
      // The TRD's task works in its project's folder: a task of another repository is
      // unlinked (and kept), so opening the TRD starts one in the repository chosen now.
      const task = record.local.taskId ? await this.records.getTask(record.local.taskId) : null;
      const taskId = task?.ok && task.value.projectId === project.id ? record.local.taskId : null;
      const next = { ...record, local: { ...record.local, projectId: project.id, module: moduleName, repositoryIdentity: identity, taskId } };
      await this.work.save(next, connection.cacheRemote);
      const mappings = await this.work.getMappings();
      const mapKey = this.mappingKey(record);
      if (mapKey && input.remember !== false) mappings.mappings[mapKey] = { projectId: project.id, module: moduleName, confirmedAt: this.work.timestamp(), ...(identity ? { identity } : {}) };
      if (!mappings.workProjects.includes(project.id)) mappings.workProjects.push(project.id);
      await this.work.saveMappings(mappings);
      return { ok: true as const, value: next };
    });
  }

  /**
   * Removes this TRD's repository. With `forget`, the choice remembered for its WE-ADP
   * project goes too. The repository stays registered and stays Work; its task is kept.
   */
  async unmap(key: string, forget: boolean): Promise<WorkResult<WorkRecord>> {
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const record = await this.work.get(key);
      if (!record) return fail(404, 'No such TRD in Axio.');
      const next = { ...record, local: { ...record.local, projectId: null, module: null, repositoryIdentity: null } };
      await this.work.save(next, connection.cacheRemote);
      const mapKey = this.mappingKey(record);
      if (forget && mapKey) {
        const mappings = await this.work.getMappings();
        delete mappings.mappings[mapKey];
        await this.work.saveMappings(mappings);
      }
      return { ok: true as const, value: next };
    });
  }

  /**
   * Module folders a registered Work repository offers: its direct sub-folders that hold
   * a build file. Reads one directory level of a root the person registered; nothing else.
   */
  async modules(projectId: unknown): Promise<WorkResult<string[]>> {
    if (typeof projectId !== 'string' || !isIdentifier(projectId)) return fail(400, 'Choose a registered project.');
    const project = await this.records.getProject(projectId);
    if (!project) return fail(404, 'That project is not registered.');
    if (!(await this.workProjects()).has(project.id)) return { ok: true, value: [] };
    let entries;
    try {
      entries = await readdir(project.root, { withFileTypes: true });
    } catch {
      return fail(404, 'The repository folder is missing.');
    }
    const found: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || BUILD_SKIP.has(entry.name) || found.length >= 60) continue;
      const files = await readdir(join(project.root, entry.name)).catch(() => [] as string[]);
      if (files.some(name => BUILD_FILES.has(name))) found.push(entry.name);
    }
    return { ok: true, value: found.sort() };
  }

  /** A remembered mapping for this TRD's external project, offered for confirmation, never applied silently. */
  async suggestedMapping(record: WorkRecord): Promise<{ projectId: string; module: string | null } | null> {
    const key = this.mappingKey(record);
    if (!key) return null;
    const mapping = (await this.work.getMappings()).mappings[key];
    if (!mapping || !await this.records.getProject(mapping.projectId)) return null;
    return { projectId: mapping.projectId, module: mapping.module };
  }

  /**
   * The repository match for a TRD (lib/work/matching.ts): its confirmed mapping when it
   * is still valid, else ranked suggestions from Work repositories only. Never applied.
   */
  async match(record: WorkRecord): Promise<MatchResult> {
    return (await this.matchAll([record])).get(record.key)!;
  }

  /** Matches for many TRDs at once: the candidates are gathered (and their metadata read) once. */
  async matchAll(records: readonly WorkRecord[]): Promise<Map<string, MatchResult>> {
    const workProjects = await this.workProjects();
    const candidates = this.repositories ? (await this.repositories.rows('work', id => workProjects.has(id))).candidates : [];
    const { mappings } = await this.work.getMappings();
    return new Map(records.map(record => [record.key, this.matchWith(record, candidates, mappings)]));
  }

  private matchWith(record: WorkRecord, candidates: RepoCandidate[], mappings: Record<string, { projectId: string; module: string | null; identity?: string }>): MatchResult {
    const mapKey = this.mappingKey(record);
    const projectMapping = mapKey ? mappings[mapKey] ?? null : null;
    return matchRepository({
      externalId: record.externalId,
      project: { id: record.remote?.externalProjectId, name: record.remote?.externalProjectName, repository: record.remote?.repository },
      confirmed: record.local.projectId ? { projectId: record.local.projectId, module: record.local.module, identity: record.local.repositoryIdentity ?? null } : null,
      projectMapping: projectMapping ? { projectId: projectMapping.projectId, module: projectMapping.module, identity: projectMapping.identity ?? null } : null,
      rejected: record.local.rejectedRepositories ?? [],
      candidates,
    });
  }

  /** The person turned a suggested repository down for this TRD; it is not suggested again. */
  async rejectSuggestion(key: string, candidateKey: unknown): Promise<WorkResult<WorkRecord>> {
    if (typeof candidateKey !== 'string' || !/^(project|repo):[A-Za-z0-9_-]{1,80}$/.test(candidateKey)) return fail(400, 'Choose a suggestion.');
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const record = await this.work.get(key);
      if (!record) return fail(404, 'No such TRD in Axio.');
      const rejected = [...new Set([...(record.local.rejectedRepositories ?? []), candidateKey])].slice(-20);
      const next = { ...record, local: { ...record.local, rejectedRepositories: rejected } };
      await this.work.save(next, connection.cacheRemote);
      return { ok: true as const, value: next };
    });
  }

  async workProjects(): Promise<Set<string>> {
    return new Set((await this.work.getMappings()).workProjects);
  }

  /**
   * After a project was removed from Axio: every TRD connected to it goes back to "Needs
   * repository" (its notes, results and review notes stay), and remembered project
   * mappings to it are dropped, so it is never suggested from memory again. Its id stays
   * in `workProjects` on purpose: its leftover tasks are company work and must not start
   * showing in Personal mode. Returns how many TRDs were disconnected.
   */
  async forgetProject(projectId: string): Promise<number> {
    if (!isIdentifier(projectId)) return 0;
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const mappings = await this.work.getMappings();
      const kept = Object.fromEntries(Object.entries(mappings.mappings).filter(([, mapping]) => mapping.projectId !== projectId));
      if (Object.keys(kept).length !== Object.keys(mappings.mappings).length) await this.work.saveMappings({ ...mappings, mappings: kept });
      let disconnected = 0;
      for (const record of (await this.work.list()).records) {
        if (record.local.projectId !== projectId) continue;
        // The TRD's task belonged to the removed project; a new connection starts a new one.
        const local = { ...record.local, projectId: null, module: null, taskId: null, repositoryIdentity: null };
        await this.work.save({ ...record, local }, connection.cacheRemote);
        disconnected += 1;
      }
      return disconnected;
    });
  }

  /** Marks or unmarks a registered project as company work. Only the person does this. */
  async setProjectScope(projectId: unknown, work: unknown): Promise<WorkResult<string[]>> {
    if (typeof projectId !== 'string' || !isIdentifier(projectId) || !await this.records.getProject(projectId)) return fail(404, 'That project is not registered.');
    if (typeof work !== 'boolean') return fail(400, 'Say whether the project is company work.');
    return this.work.exclusive(async () => {
      const mappings = await this.work.getMappings();
      mappings.workProjects = mappings.workProjects.filter(id => id !== projectId);
      if (work) mappings.workProjects.push(projectId);
      await this.work.saveMappings(mappings);
      return { ok: true as const, value: mappings.workProjects };
    });
  }

  /**
   * Opens a TRD as an ordinary Axio task in its mapped project, creating the task the
   * first time. The task holds the prepared context, so sessions, terminals and changes
   * work as they do for any task. Nothing is started.
   */
  async open(key: string): Promise<WorkResult<{ taskId: string; created: boolean }>> {
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const record = await this.work.get(key);
      if (!record) return fail(404, 'No such TRD in Axio.');
      if (!record.local.projectId) return fail(409, 'Choose the local repository for this TRD first.');
      if (record.local.taskId) {
        const existing = await this.records.getTask(record.local.taskId);
        if (existing.ok) return { ok: true as const, value: { taskId: existing.value.id, created: false } };
      }
      const project = await this.records.getProject(record.local.projectId);
      if (!project) return fail(409, 'The mapped project is no longer registered. Choose another.');
      const remote = record.remote;
      const title = `${record.externalId} ${remote?.title ?? ''}`.trim().slice(0, 200);
      const created = await this.records.createTask({
        projectId: project.id,
        title,
        description: fitDescription(trdContext(record, project.name)),
        acceptanceChecks: (remote?.acceptanceCriteria ?? []).slice(0, 32).map(criterion => `${criterion.id} ${criterion.text}`.slice(0, 320)),
      });
      if (!created.ok) return fail(created.error.code === 'invalid' ? 400 : 500, created.error.message);
      await this.work.save({ ...record, local: { ...record.local, taskId: created.value.id } }, connection.cacheRemote);
      return { ok: true as const, value: { taskId: created.value.id, created: true } };
    });
  }

  async setResult(key: string, criterionId: unknown, input: ResultInput): Promise<WorkResult<WorkRecord>> {
    const connection = await this.work.getConnection();
    // A local check is stamped with the code it ran against, read fresh here, never sent by the browser.
    const environment = (input.evidence as { environment?: unknown } | null | undefined)?.environment;
    const stamp = environment === 'local' ? await this.worktreeStamp(key) : null;
    return this.work.exclusive(async () => {
      const record = await this.work.get(key);
      if (!record) return fail(404, 'No such TRD in Axio.');
      const criterion = record.remote?.acceptanceCriteria.find(entry => entry.id === criterionId);
      if (!criterion) return fail(404, 'No such acceptance criterion. Refresh the TRD first.');
      // The same rules as every other path: evidence must belong to the criterion as it is now.
      const result = applyResult(record.local.results[criterion.id], input, criterion, this.work.timestamp(), revisionSince(record)[criterion.id], stamp);
      if (!result.ok) return fail(400, result.error);
      const next = { ...record, local: { ...record.local, results: { ...record.local.results, [criterion.id]: result.value } } };
      await this.work.save(next, connection.cacheRemote);
      return { ok: true as const, value: next };
    });
  }

  /** The working tree of the TRD's connected project, for stamping a local check. */
  private async worktreeStamp(key: string): Promise<{ head: string | null; fingerprint: string } | null> {
    const record = await this.work.get(key);
    const project = record?.local.projectId ? await this.records.getProject(record.local.projectId) : null;
    if (!project) return null;
    const read = await readWorktree(project, this.records.home);
    return read.ok ? { head: read.snapshot.head, fingerprint: read.snapshot.fingerprint } : null;
  }

  async updateLocal(key: string, input: { notes?: unknown; reviewNote?: unknown; acknowledgeChanges?: unknown; summary?: unknown; issues?: unknown; issueProgress?: unknown; currentIssue?: unknown; archived?: unknown }): Promise<WorkResult<WorkRecord>> {
    const connection = await this.work.getConnection();
    return this.work.exclusive(async () => {
      const record = await this.work.get(key);
      if (!record) return fail(404, 'No such TRD in Axio.');
      const local = { ...record.local };
      let next: WorkRecord = record;
      if (input.notes !== undefined) {
        if (typeof input.notes !== 'string' || input.notes.length > 8000) return fail(400, 'Notes are text up to 8000 characters.');
        local.notes = input.notes;
      }
      if (input.reviewNote !== undefined) {
        const note = input.reviewNote as { index?: unknown; addressed?: unknown; note?: unknown } | null;
        if (!note || typeof note.index !== 'number' || !Number.isInteger(note.index) || note.index < 0 || note.index >= (record.review?.items.length ?? 0) || typeof note.addressed !== 'boolean') {
          return fail(400, 'Choose a review item.');
        }
        local.reviewNotes = { ...local.reviewNotes, [String(note.index)]: { addressed: note.addressed, note: typeof note.note === 'string' ? note.note.slice(0, 2000) : '', at: this.work.timestamp() } };
      }
      if (input.summary !== undefined) {
        const summary = input.summary as { language?: unknown; text?: unknown } | null;
        if (!summary || (summary.language !== 'ko' && summary.language !== 'en') || typeof summary.text !== 'string' || summary.text.length > 8000) return fail(400, 'A summary is text up to 8000 characters in ko or en.');
        local.summary = { language: summary.language, text: summary.text, savedAt: this.work.timestamp() };
      }
      if (input.issues !== undefined) {
        // null removes the grouping; the criteria and their results are untouched either way.
        if (input.issues === null) local.issues = null;
        else {
          const checked = validateIssues(input.issues, record.remote?.acceptanceCriteria ?? [], this.work.timestamp());
          if (!checked.ok) return fail(400, checked.message);
          local.issues = checked.value;
        }
      }
      if (input.currentIssue !== undefined) {
        if (!local.issues) return fail(400, 'Group the criteria into issues first.');
        if (input.currentIssue !== null && !local.issues.issues.some(issue => issue.id === input.currentIssue)) return fail(400, 'No such issue.');
        local.issues = { ...local.issues, current: input.currentIssue as string | null };
      }
      if (input.issueProgress !== undefined) {
        const change = input.issueProgress as { id?: unknown; progress?: unknown } | null;
        if (!local.issues || !change || !local.issues.issues.some(issue => issue.id === change.id) || !['todo', 'in-progress', 'done'].includes(change.progress as string)) return fail(400, 'Choose an issue and its progress.');
        local.issues = { ...local.issues, issues: local.issues.issues.map(issue => issue.id === change.id ? { ...issue, progress: change.progress as 'todo' | 'in-progress' | 'done' } : issue) };
      }
      if (input.archived !== undefined) {
        // Local only: archiving keeps every result, note and issue, and changes nothing in WE-ADP.
        if (typeof input.archived !== 'boolean') return fail(400, 'Archived is true or false.');
        local.archivedAt = input.archived ? this.work.timestamp() : null;
      }
      // Acknowledging keeps when each criterion changed, so earlier evidence still does not count afterwards.
      next = { ...record, local, ...(input.acknowledgeChanges === true ? { requirementsChangedAt: null, criteriaSince: revisionSince(record) } : {}) };
      await this.work.save(next, connection.cacheRemote);
      return { ok: true as const, value: next };
    });
  }

  draftSummary(record: WorkRecord, language: SummaryLanguage, changedFiles?: number, format: SummaryFormat = 'detailed', git?: { paths: string[]; worktree: string | null }): string {
    return summaryDraft({
      module: record.local.module,
      externalId: record.externalId,
      title: record.remote?.title ?? record.externalId,
      criteria: record.remote?.acceptanceCriteria ?? [],
      results: record.local.results,
      since: revisionSince(record),
      notes: record.local.notes,
      unresolvedReview: unresolvedReview(record),
      ...(changedFiles === undefined ? {} : { changedFiles }),
      ...(git ? { changedPaths: git.paths, worktree: git.worktree } : {}),
    }, language, format);
  }
}

/** A task description holds 8000 characters; a longer TRD says where the rest is. */
function fitDescription(text: string): string {
  if (text.length <= 8000) return text;
  const note = '\n\n… (cut to fit; the full requirement is on the TRD page in Axio)';
  return text.slice(0, 8000 - note.length) + note;
}

/** The review's status for this record (see lib/work/review-state.ts). */
export function recordReview(record: WorkRecord): ReviewStatus {
  return reviewStatus({ review: record.review, officialStatus: record.remote?.status, addressed: index => !!record.local.reviewNotes[String(index)]?.addressed });
}

/**
 * Failed review items that still need work. Only a current failure counts: on a DONE TRD
 * WE-ADP gives no resolution, so its failed items are "Resolution unknown", not open work.
 */
export function unresolvedReview(record: WorkRecord): number {
  const status = recordReview(record);
  return status.state === 'failed' ? status.open : 0;
}

export { isFailing };

/** `worktree`: the connected project's current fingerprint, when the caller read it; local checks of older code then stop counting. */
export function recordReadiness(record: WorkRecord, worktree?: string | null) {
  return readiness(record.remote?.acceptanceCriteria ?? [], record.local.results, unresolvedReview(record), revisionSince(record), worktree);
}

/**
 * The context an AI session starts from, from permitted fields only. The source
 * requirement is quoted as WE-ADP's text, kept apart from anything Axio or an AI adds,
 * and marked as data rather than instructions.
 */
export function trdContext(record: WorkRecord, projectName: string, branch?: string | null): string {
  // The Standard preset, plus the review and the person's notes: what a workspace starts from.
  const sections = contextSections({ record, projectName, branch: branch ?? null, review: recordReview(record) });
  return assembleContext(sections, [...CONTEXT_PRESETS.standard.sections, 'review', 'notes']);
}

const BUILD_FILES = new Set(['pom.xml', 'build.gradle', 'build.gradle.kts', 'package.json', 'settings.gradle', 'settings.gradle.kts']);
const BUILD_SKIP = new Set(['node_modules', 'build', 'target', 'dist', 'out', 'bin', 'gradle']);

/** True when `module` is a real folder inside `root`, after following links. */
async function moduleFolder(root: string, moduleName: string): Promise<boolean> {
  try {
    const [base, folder] = await Promise.all([realpath(root), realpath(join(root, ...moduleName.split('/')))]);
    const inside = relative(base, folder);
    if (!inside || inside.startsWith('..') || inside.split(sep).includes('..')) return false;
    return (await stat(folder)).isDirectory();
  } catch {
    return false;
  }
}
