import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readBounded, writeAtomic } from '../store';
import type { ExternalReview, ExternalTask, WorkLocal, WorkRecord } from '@/lib/work/types';
export type { ReviewNote, WorkLocal, WorkRecord } from '@/lib/work/types';
import { isExternalId } from './external-task';
import { criterionRevision, textHash, type ResultMap } from '@/lib/work/verification';
import { compareCriteria, type PreviousCriterion } from '@/lib/work/revisions';

/**
 * Work-mode records, kept apart from the personal records under `<home>/work/`:
 *
 *   work/connection.json  which source is used, the endpoint, the caching choice
 *   work/sync.json        when the TRD list was last refreshed and how it went
 *   work/mappings.json    external project → registered project (+ module); Work projects
 *   work/trds/<key>.json  one TRD: `remote` (WE-ADP's data, replaced on refresh) and
 *                         `local` (the person's work, never touched by a refresh)
 *
 * With `cacheRemote: false` the remote part is kept in memory only and written as null,
 * for teams that do not allow TRD text on disk; local work is still kept.
 */

export const SOURCES = ['none', 'we-adp', 'demo'] as const;
export type Source = (typeof SOURCES)[number];

export interface Connection {
  schemaVersion: 1;
  source: Source;
  endpoint: string | null;
  cacheRemote: boolean;
  changedAt: string | null;
}

export const DEFAULT_CONNECTION: Connection = { schemaVersion: 1, source: 'none', endpoint: null, cacheRemote: true, changedAt: null };

export interface SyncState {
  schemaVersion: 1;
  provider: string | null;
  scope: string | null;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  error: string | null;
}

export interface Mapping {
  projectId: string;
  module: string | null;
  confirmedAt: string;
  /** The repository identity when confirmed (lib/server/repos/repositories.ts identityOf). */
  identity?: string;
}

export interface MappingsFile {
  schemaVersion: 1;
  /** Keyed by `<provider>:<external project>`. */
  mappings: Record<string, Mapping>;
  /** Registered projects the person marked as company work. Never inferred. */
  workProjects: string[];
}

export function emptyLocal(): WorkLocal {
  return { projectId: null, module: null, taskId: null, notes: '', results: {}, reviewNotes: {}, summary: null };
}

export function recordKey(provider: string, externalId: string): string {
  return `${provider}--${externalId.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;
}

export function isRecordKey(value: unknown): value is string {
  return typeof value === 'string' && /^(we-adp|demo|manual)--[a-z0-9_-]{1,64}$/.test(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validRecord(value: unknown, key: string): value is WorkRecord {
  if (!isObject(value) || value['schemaVersion'] !== 1 || value['key'] !== key) return false;
  if (typeof value['provider'] !== 'string' || typeof value['scope'] !== 'string' || !isExternalId(value['externalId'])) return false;
  if (recordKey(value['provider'], value['externalId']) !== key) return false;
  const local = value['local'];
  return isObject(local) && isObject(local['results']) && isObject(local['reviewNotes']) && typeof local['notes'] === 'string'
    && isObject(value['criteriaHashes']);
}

export class WorkStore {
  /** Remote snapshots when they are not cached on disk. Lost when Axio stops, by design. */
  private readonly memory = new Map<string, { remote: ExternalTask | null; review: ExternalReview | null; previousCriteria?: Record<string, PreviousCriterion> }>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly home: string, private readonly now: () => Date = () => new Date()) {}

  private get directory(): string {
    return join(this.home, 'work');
  }

  private file(name: string): string {
    return join(this.directory, name);
  }

  private trdFile(key: string): string {
    return join(this.directory, 'trds', `${key}.json`);
  }

  timestamp(): string {
    return this.now().toISOString();
  }

  /** Every write takes its turn, so a refresh and an edit cannot interleave. */
  exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async readJson(file: string): Promise<unknown> {
    const read = await readBounded(file);
    if (!read.ok) return undefined;
    try {
      return JSON.parse(read.text);
    } catch {
      return undefined;
    }
  }

  private async write(file: string, value: unknown): Promise<void> {
    await mkdir(join(this.directory, 'trds'), { recursive: true });
    await writeAtomic(file, value);
  }

  async getConnection(): Promise<Connection> {
    const value = await this.readJson(this.file('connection.json'));
    if (!isObject(value) || value['schemaVersion'] !== 1 || !(SOURCES as readonly unknown[]).includes(value['source'])) return { ...DEFAULT_CONNECTION };
    return {
      schemaVersion: 1,
      source: value['source'] as Source,
      endpoint: typeof value['endpoint'] === 'string' ? value['endpoint'] : null,
      cacheRemote: value['cacheRemote'] !== false,
      changedAt: typeof value['changedAt'] === 'string' ? value['changedAt'] : null,
    };
  }

  async saveConnection(connection: Connection): Promise<void> {
    await this.write(this.file('connection.json'), connection);
    if (!connection.cacheRemote) await this.dropCachedRemote();
  }

  async getSync(): Promise<SyncState> {
    const value = await this.readJson(this.file('sync.json'));
    const empty: SyncState = { schemaVersion: 1, provider: null, scope: null, lastSyncedAt: null, lastAttemptAt: null, error: null };
    if (!isObject(value) || value['schemaVersion'] !== 1) return empty;
    return { ...empty, ...value as Partial<SyncState>, schemaVersion: 1 };
  }

  saveSync(sync: SyncState): Promise<void> {
    return this.write(this.file('sync.json'), sync);
  }

  async getMappings(): Promise<MappingsFile> {
    const value = await this.readJson(this.file('mappings.json'));
    if (!isObject(value) || value['schemaVersion'] !== 1 || !isObject(value['mappings']) || !Array.isArray(value['workProjects'])) {
      return { schemaVersion: 1, mappings: {}, workProjects: [] };
    }
    return value as unknown as MappingsFile;
  }

  saveMappings(mappings: MappingsFile): Promise<void> {
    return this.write(this.file('mappings.json'), mappings);
  }

  async get(key: string): Promise<WorkRecord | null> {
    if (!isRecordKey(key)) return null;
    const value = await this.readJson(this.trdFile(key));
    if (!validRecord(value, key)) return null;
    const held = this.memory.get(key);
    if (value.remote === null && held) return { ...value, remote: held.remote, review: held.review, ...(held.previousCriteria ? { previousCriteria: held.previousCriteria } : {}) };
    return value;
  }

  async list(): Promise<{ records: WorkRecord[]; unreadable: number }> {
    let names: string[];
    try {
      names = await readdir(join(this.directory, 'trds'));
    } catch {
      return { records: [], unreadable: 0 };
    }
    const records: WorkRecord[] = [];
    let unreadable = 0;
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const record = await this.get(name.slice(0, -5));
      if (record) records.push(record);
      else unreadable += 1;
    }
    return { records, unreadable };
  }

  async save(record: WorkRecord, cacheRemote: boolean): Promise<void> {
    if (cacheRemote) {
      this.memory.delete(record.key);
      await this.write(this.trdFile(record.key), record);
      return;
    }
    this.memory.set(record.key, { remote: record.remote, review: record.review, ...(record.previousCriteria ? { previousCriteria: record.previousCriteria } : {}) });
    // The previous requirement text is WE-ADP's text too: kept in memory only, like `remote`.
    const { previousCriteria: _previous, ...rest } = record;
    void _previous;
    await this.write(this.trdFile(record.key), { ...rest, remote: null, review: null });
  }

  /**
   * Removes cached WE-ADP text (requirement, criteria, review) from every record on disk.
   * Local work (results, evidence, notes, mappings, drafts) is kept. Returns how many
   * records were rewritten.
   */
  async dropCachedRemote(): Promise<number> {
    const { records } = await this.list();
    for (const record of records) await this.save(record, false);
    return records.length;
  }

  /** Drops the in-memory copy too, so nothing of WE-ADP's text remains until a refresh. */
  forgetRemote(): void {
    this.memory.clear();
  }

  /** A new record for an external task, with nothing local yet. */
  fresh(provider: string, scope: string, task: ExternalTask, detailed: boolean): WorkRecord {
    const now = this.timestamp();
    return {
      schemaVersion: 1, key: recordKey(provider, task.externalId), provider, scope, externalId: task.externalId,
      remote: task, review: null, detailed,
      criteriaHashes: Object.fromEntries(task.acceptanceCriteria.map(criterion => [criterion.id, textHash(criterion.text)])),
      criteriaRevisions: Object.fromEntries(task.acceptanceCriteria.map(criterion => [criterion.id, criterionRevision(criterion)])),
      criteriaSince: {},
      requirementsChangedAt: null, firstSeenAt: now, lastSyncedAt: now, missingSince: null, local: emptyLocal(),
    };
  }
}

/**
 * Merges a fresh remote copy into a record. Only `remote`, `review` and the sync
 * fields change; `local` is returned untouched. A list row (no detail) never replaces
 * criteria a detail fetch already brought. Changed or removed criteria set
 * `requirementsChangedAt`; verification results then show as Needs re-verification
 * through their own text hashes.
 */
export function mergeRemote(record: WorkRecord, task: ExternalTask, detailed: boolean, now: string, review?: ExternalReview | null): WorkRecord {
  const keepDetail = !detailed && record.detailed && record.remote;
  const remote: ExternalTask = keepDetail
    ? { ...record.remote!, ...withoutUndefined(task), acceptanceCriteria: record.remote!.acceptanceCriteria, description: task.description ?? record.remote!.description } as ExternalTask
    // A detail lacks some list-only fields (the design-view link); keep the last known value.
    : { ...task, ...(task.originalUrl === undefined && record.remote?.originalUrl ? { originalUrl: record.remote.originalUrl } : {}) };
  let changed = false;
  let criteria: Pick<WorkRecord, 'criteriaHashes' | 'criteriaRevisions' | 'criteriaSince' | 'previousCriteria'> = record;
  if (detailed) {
    const comparison = compareCriteria(record, task.acceptanceCriteria, now);
    changed = comparison.changed.length > 0;
    criteria = { criteriaHashes: comparison.hashes, criteriaRevisions: comparison.revisions, criteriaSince: comparison.since, previousCriteria: comparison.previous };
  }
  return {
    ...record,
    ...criteria,
    remote,
    review: review === undefined ? record.review : review,
    detailed: record.detailed || detailed,
    requirementsChangedAt: changed ? now : record.requirementsChangedAt,
    lastSyncedAt: now,
    missingSince: null,
    local: record.local,
  };
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && !(Array.isArray(entry) && entry.length === 0))) as Partial<T>;
}
