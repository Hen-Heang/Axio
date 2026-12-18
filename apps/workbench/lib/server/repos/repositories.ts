import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { WorkbenchProject } from '@ax-harness/core';
import type { Mode } from '@/lib/mode';
import { textHash } from '@/lib/work/verification';
import type { RepoCandidate } from '@/lib/work/matching';
import { readBounded, writeAtomic, type WorkbenchStore } from '../store';
import { discoverRepositories, normalizeFolder, scanFolderRefusal, type DiscoveryReport } from './discover';
import { readRepositoryMetadata, type RepositoryMetadata, type Technology } from './metadata';

/*
 * The local repository index: the scan folders the person chose, per mode, and what
 * discovery found in them. Kept in `<home>/repositories.json`, on this computer only;
 * nothing here is sent anywhere, and no repository content is stored (names, branch
 * names, sanitized remote identity and module names only).
 *
 * Work and Personal are kept apart by the scan folder's mode: repositories found under
 * a Personal folder are never offered for a TRD, and Work ones are not listed in
 * Personal mode. Registering a discovered repository is an explicit action.
 */

export interface ScanFolder {
  path: string;
  mode: Mode;
  addedAt: string;
}

export interface IndexedRepository {
  id: string;
  root: string;
  name: string;
  /** Gradle `rootProject.name`, when declared (older index entries lack it). */
  buildName?: string | null;
  mode: Mode;
  /** The scan folder it was found under. */
  under: string;
  remote: string | null;
  branch: string | null;
  branches: string[];
  modules: string[];
  modulesIncomplete: boolean;
  technologies: Technology[];
  worktree: boolean;
  checkedAt: string;
}

export interface ScanSummary {
  at: string;
  found: number;
  visited: number;
  inaccessible: number;
  complete: boolean;
  cancelled: boolean;
  limit: DiscoveryReport['limit'];
  refused: DiscoveryReport['refused'];
}

export interface RepositoryIndexFile {
  schemaVersion: 1;
  scanFolders: ScanFolder[];
  repositories: IndexedRepository[];
  lastScan: Partial<Record<Mode, ScanSummary>>;
}

const INDEX_LIMIT = 2 * 1024 * 1024;
export const MAX_SCAN_FOLDERS = 12;

export type RepoResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

export function repositoryId(root: string): string {
  return `repo-${textHash(normalizeFolder(root))}${textHash(`${normalizeFolder(root)}#`)}`;
}

/** Remote identity when there is one, else the normalized folder. */
export function identityOf(metadata: Pick<RepositoryMetadata, 'remote' | 'root'> | null, root: string): string {
  return metadata?.remote ?? `path:${normalizeFolder(root)}`;
}

export interface RepositoryRow {
  key: string;
  projectId: string | null;
  repositoryId: string | null;
  name: string;
  /** Gradle `rootProject.name`, when declared. */
  buildName: string | null;
  root: string;
  branch: string | null;
  remote: string | null;
  modules: string[];
  technologies: Technology[];
  checkedAt: string | null;
  missing: boolean;
  /** Is it a Git repository (registered projects need not be)? */
  git: boolean;
}

export class RepositoryService {
  private queue: Promise<unknown> = Promise.resolve();
  private running: { mode: Mode; controller: AbortController; done: Promise<RepoResult<ScanSummary>> } | null = null;

  constructor(readonly home: string, private readonly records: WorkbenchStore, private readonly now: () => Date = () => new Date()) {}

  private get file(): string {
    return join(this.home, 'repositories.json');
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async read(): Promise<RepositoryIndexFile> {
    const empty: RepositoryIndexFile = { schemaVersion: 1, scanFolders: [], repositories: [], lastScan: {} };
    const read = await readBounded(this.file, INDEX_LIMIT);
    if (!read.ok) return empty;
    try {
      const value = JSON.parse(read.text) as Partial<RepositoryIndexFile>;
      if (value.schemaVersion !== 1 || !Array.isArray(value.scanFolders) || !Array.isArray(value.repositories)) return empty;
      return { schemaVersion: 1, scanFolders: value.scanFolders, repositories: value.repositories, lastScan: value.lastScan ?? {} };
    } catch {
      return empty;
    }
  }

  private async save(index: RepositoryIndexFile): Promise<void> {
    await mkdir(this.home, { recursive: true });
    await writeAtomic(this.file, index, INDEX_LIMIT);
  }

  isRunning(mode: Mode): boolean {
    return this.running?.mode === mode;
  }

  async addScanFolder(input: unknown, mode: Mode): Promise<RepoResult<ScanFolder[]>> {
    const checked = await scanFolderRefusal(input);
    if ('reason' in checked) return fail(400, checked.reason);
    return this.exclusive(async () => {
      const index = await this.read();
      const key = normalizeFolder(checked.folder);
      const existing = index.scanFolders.find(folder => normalizeFolder(folder.path) === key);
      if (existing) {
        if (existing.mode !== mode) return fail(409, `That folder is already a ${existing.mode === 'work' ? 'Work' : 'Personal'} scan folder. Remove it there first.`);
        return { ok: true as const, value: index.scanFolders.filter(folder => folder.mode === mode) };
      }
      if (index.scanFolders.length >= MAX_SCAN_FOLDERS) return fail(400, `At most ${MAX_SCAN_FOLDERS} scan folders.`);
      index.scanFolders.push({ path: checked.folder, mode, addedAt: this.now().toISOString() });
      await this.save(index);
      return { ok: true as const, value: index.scanFolders.filter(folder => folder.mode === mode) };
    });
  }

  /** Removes a scan folder and the repositories found only under it. Registered projects stay. */
  async removeScanFolder(input: unknown, mode: Mode): Promise<RepoResult<ScanFolder[]>> {
    if (typeof input !== 'string') return fail(400, 'Choose a scan folder.');
    return this.exclusive(async () => {
      const index = await this.read();
      const key = normalizeFolder(input);
      const folder = index.scanFolders.find(entry => normalizeFolder(entry.path) === key && entry.mode === mode);
      if (!folder) return fail(404, 'No such scan folder.');
      index.scanFolders = index.scanFolders.filter(entry => entry !== folder);
      index.repositories = index.repositories.filter(repository => !(repository.mode === mode && normalizeFolder(repository.under) === key));
      await this.save(index);
      return { ok: true as const, value: index.scanFolders.filter(entry => entry.mode === mode) };
    });
  }

  /**
   * Removes one discovered repository whose folder is gone from this mode's index. Only the
   * index entry goes: nothing on disk is read beyond checking that the folder is missing, and a
   * folder that still exists is refused (a scan would only find it again).
   */
  async forgetMissing(id: unknown, mode: Mode): Promise<RepoResult<{ id: string }>> {
    if (typeof id !== 'string') return fail(400, 'Choose a repository.');
    return this.exclusive(async () => {
      const index = await this.read();
      const repository = index.repositories.find(entry => entry.id === id && entry.mode === mode);
      if (!repository) return fail(404, 'That repository is not in this mode’s index.');
      const exists = await stat(repository.root).then(info => info.isDirectory(), () => false);
      if (exists) return fail(409, 'The folder is still there. Refresh the index instead.');
      index.repositories = index.repositories.filter(entry => entry !== repository);
      await this.save(index);
      return { ok: true as const, value: { id } };
    });
  }

  /** Runs discovery over this mode's scan folders. One scan at a time; a second request joins it. */
  discover(mode: Mode): Promise<RepoResult<ScanSummary>> {
    if (this.running) {
      if (this.running.mode !== mode) return Promise.resolve(fail(409, 'A scan for the other mode is running. Wait for it or cancel it.'));
      return this.running.done;
    }
    const controller = new AbortController();
    const done = this.runDiscovery(mode, controller.signal).finally(() => { this.running = null; });
    this.running = { mode, controller, done };
    return done;
  }

  cancel(mode: Mode): boolean {
    if (this.running?.mode !== mode) return false;
    this.running.controller.abort();
    return true;
  }

  private async runDiscovery(mode: Mode, signal: AbortSignal): Promise<RepoResult<ScanSummary>> {
    const folders = (await this.read()).scanFolders.filter(folder => folder.mode === mode);
    if (folders.length === 0) return fail(409, 'Add a scan folder first: the folder that holds your repositories.');
    const report = await discoverRepositories(folders.map(folder => folder.path), { signal });
    const at = this.now().toISOString();
    const found: IndexedRepository[] = [];
    // Metadata of up to four repositories at a time; reading is bounded per repository.
    for (let index = 0; index < report.repositories.length && !signal.aborted; index += 4) {
      const batch = await Promise.all(report.repositories.slice(index, index + 4).map(async repository => {
        const metadata = await readRepositoryMetadata(repository.root);
        return metadata ? toIndexed(metadata, repository.under, mode, at) : null;
      }));
      found.push(...batch.filter((entry): entry is IndexedRepository => entry !== null));
    }
    const summary: ScanSummary = {
      at, found: found.length, visited: report.visited, inaccessible: report.inaccessible,
      complete: report.complete && !signal.aborted, cancelled: report.cancelled || signal.aborted, limit: report.limit, refused: report.refused,
    };
    return this.exclusive(async () => {
      const index = await this.read();
      const scanned = new Set(folders.map(folder => normalizeFolder(folder.path)));
      // A cut-short scan only adds and updates; a complete one also drops what is gone.
      const keep = index.repositories.filter(repository => repository.mode !== mode || !scanned.has(normalizeFolder(repository.under)) || !summary.complete);
      const byRoot = new Map(keep.map(repository => [normalizeFolder(repository.root), repository]));
      for (const repository of found) {
        const existing = byRoot.get(normalizeFolder(repository.root));
        if (existing && existing.mode !== mode) continue; // never move a repository between modes by scanning
        byRoot.set(normalizeFolder(repository.root), repository);
      }
      index.repositories = [...byRoot.values()].sort((a, b) => a.root.localeCompare(b.root));
      index.lastScan = { ...index.lastScan, [mode]: summary };
      await this.save(index);
      return { ok: true as const, value: summary };
    });
  }

  /** A discovered repository of this mode, or null. */
  async indexed(id: unknown, mode: Mode): Promise<IndexedRepository | null> {
    if (typeof id !== 'string') return null;
    return (await this.read()).repositories.find(entry => entry.id === id && entry.mode === mode) ?? null;
  }

  /**
   * Registers a discovered repository as an Axio project. Work: also marked as Work by the caller.
   * `keep` says which registered projects belong to this mode: a folder already registered in
   * the other mode is refused, never silently moved between Work and Personal.
   */
  async connect(id: unknown, mode: Mode, keep: (projectId: string) => boolean): Promise<RepoResult<WorkbenchProject>> {
    if (typeof id !== 'string') return fail(400, 'Choose a repository.');
    const repository = await this.indexed(id, mode);
    if (!repository) return fail(404, 'That repository is not in this mode’s index. Discover again.');
    const { projects } = await this.records.listProjects();
    const registered = projects.find(project => normalizeFolder(project.root) === normalizeFolder(repository.root));
    if (registered && !keep(registered.id)) return fail(409, `${registered.name} is already a ${mode === 'work' ? 'Personal' : 'Work'} project. Move it from there if you want to use it here.`);
    if (registered) return { ok: true, value: registered };
    const added = await this.records.addProject({ name: repository.name, root: repository.root });
    if (!added.ok) return fail(added.error.code === 'invalid' ? 400 : 500, added.error.message);
    return { ok: true, value: added.value };
  }

  /**
   * Every repository this mode can use, for the Projects page and for matching: the
   * registered projects of the mode (read live, so a branch or a moved folder shows at
   * once) and discovered repositories of the mode that are not registered yet.
   */
  async rows(mode: Mode, keep: (projectId: string) => boolean): Promise<{ rows: RepositoryRow[]; candidates: RepoCandidate[] }> {
    const [index, { projects }] = await Promise.all([this.read(), this.records.listProjects()]);
    const mine = projects.filter(project => keep(project.id));
    const rows: RepositoryRow[] = [];
    const candidates: RepoCandidate[] = [];
    // Folders registered in the other mode are never shown or offered here, even if a scan found them.
    const registeredRoots = new Set(projects.filter(project => !keep(project.id)).map(project => normalizeFolder(project.root)));
    const live = await Promise.all(mine.map(async project => {
      const exists = await stat(project.root).then(info => info.isDirectory(), () => false);
      return { project, exists, metadata: exists ? await readRepositoryMetadata(project.root) : null };
    }));
    for (const { project, exists, metadata } of live) {
      registeredRoots.add(normalizeFolder(project.root));
      const repositoryId_ = repositoryId(project.root);
      rows.push({
        key: `project:${project.id}`, projectId: project.id, repositoryId: index.repositories.some(entry => entry.id === repositoryId_) ? repositoryId_ : null,
        name: project.name, buildName: metadata?.buildName ?? null, root: project.root, branch: metadata?.branch ?? null, remote: metadata?.remote ?? null, modules: metadata?.modules ?? [],
        technologies: metadata?.technologies ?? [], checkedAt: this.now().toISOString(), missing: !exists, git: !!metadata,
      });
      candidates.push({
        key: `project:${project.id}`, projectId: project.id, repositoryId: null, name: project.name, root: project.root,
        remote: metadata?.remote ?? null, identity: identityOf(metadata, project.root), branch: metadata?.branch ?? null,
        branches: metadata?.branches ?? [], modules: metadata?.modules ?? [], aliases: aliasesOf(project.name, metadata?.name, metadata?.buildName), buildName: metadata?.buildName ?? null, missing: !exists,
      });
    }
    for (const repository of index.repositories) {
      if (repository.mode !== mode || registeredRoots.has(normalizeFolder(repository.root))) continue;
      const exists = await stat(repository.root).then(info => info.isDirectory(), () => false);
      rows.push({
        key: `repo:${repository.id}`, projectId: null, repositoryId: repository.id, name: repository.name, buildName: repository.buildName ?? null, root: repository.root, branch: repository.branch,
        remote: repository.remote, modules: repository.modules, technologies: repository.technologies, checkedAt: repository.checkedAt, missing: !exists, git: true,
      });
      candidates.push({
        key: `repo:${repository.id}`, projectId: null, repositoryId: repository.id, name: repository.name, root: repository.root, remote: repository.remote,
        identity: identityOf(repository, repository.root), branch: repository.branch, branches: repository.branches, modules: repository.modules, aliases: aliasesOf(repository.name, repository.buildName), buildName: repository.buildName ?? null, missing: !exists,
      });
    }
    return { rows, candidates };
  }

  /** The identity of a registered project's folder now, for recording with a confirmed mapping. */
  async identityOfRoot(root: string): Promise<string> {
    return identityOf(await readRepositoryMetadata(root), root);
  }
}

/** Other names a repository is known by: its folder name and its build's own name. */
function aliasesOf(name: string, ...others: Array<string | null | undefined>): string[] {
  return [...new Set(others.filter((other): other is string => !!other && other !== name))];
}

function toIndexed(metadata: RepositoryMetadata, under: string, mode: Mode, at: string): IndexedRepository {
  return {
    id: repositoryId(metadata.root), root: metadata.root, name: metadata.name, buildName: metadata.buildName, mode, under,
    remote: metadata.remote, branch: metadata.branch, branches: metadata.branches, modules: metadata.modules,
    modulesIncomplete: metadata.modulesIncomplete, technologies: metadata.technologies, worktree: metadata.worktree, checkedAt: at,
  };
}
