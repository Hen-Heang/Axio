import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, parse, posix, resolve, win32 } from 'node:path';

/*
 * Repository discovery inside folders the person chose. It lists folder names only,
 * looking for a `.git` entry; it opens no file (metadata is read afterwards, per
 * repository, by metadata.ts) and runs no program.
 *
 * Bounded on every axis: depth below the chosen folder, folders visited, repositories
 * found, time, and concurrent directory reads. A cancelled or cut-short scan says so.
 * Links and junctions are never followed (a Dirent for one is not a directory), and every
 * folder is checked to stay inside the chosen folder after resolving it. Hidden folders,
 * build output and dependency folders are skipped. A drive root or the home folder itself
 * is refused: discovery covers a projects folder, never a whole disk or profile.
 */

export const DISCOVERY_LIMITS: { depth: number; folders: number; repositories: number; concurrency: number; timeMs: number } = { depth: 4, folders: 4000, repositories: 200, concurrency: 8, timeMs: 20_000 };

/** Folders that never hold a repository worth listing, or are too large to walk. */
export const SKIPPED_FOLDERS = new Set([
  'node_modules', '.git', '.next', 'target', 'build', 'dist', 'out', '.gradle', '.idea', '.vscode', 'vendor', 'coverage',
  'bin', 'obj', '.venv', 'venv', '__pycache__', '.cache', '.turbo', 'tmp', 'temp',
]);

export interface DiscoveredRepository {
  /** The repository root, as resolved on disk. */
  root: string;
  /** The chosen folder it was found under. */
  under: string;
}

export interface DiscoveryReport {
  repositories: DiscoveredRepository[];
  /** Folders listed. */
  visited: number;
  /** Folders that could not be opened (permissions, removed while scanning). */
  inaccessible: number;
  /** The scan stopped early: cancelled, or a limit was reached. Results are partial. */
  complete: boolean;
  cancelled: boolean;
  /** Which limit cut it short, if any. */
  limit: 'folders' | 'repositories' | 'time' | null;
  /** Chosen folders that were refused or missing, with the reason. */
  refused: Array<{ folder: string; reason: string }>;
}

/** Why a chosen folder cannot be scanned, or null. */
export async function scanFolderRefusal(input: unknown, platform: NodeJS.Platform = process.platform, home = homedir()): Promise<{ folder: string } | { reason: string }> {
  if (typeof input !== 'string' || !input.trim()) return { reason: 'Choose a folder.' };
  const typed = input.trim().replace(/^"(.*)"$/, '$1');
  if (typed.length > 1024 || /[\u0000-\u001f]/.test(typed)) return { reason: 'That is not a usable path.' };
  if (platform === 'win32' && (typed.startsWith('\\\\') || typed.startsWith('//'))) return { reason: 'Network shares and device paths cannot be scanned.' };
  // Judged by the platform named, so a Windows path is read as one on any computer.
  if (!(platform === 'win32' ? win32.isAbsolute(typed) : posix.isAbsolute(typed))) return { reason: 'Use a full path.' };
  let folder: string;
  try {
    folder = await realpath(resolve(typed));
    if (!(await stat(folder)).isDirectory()) return { reason: 'That path is not a folder.' };
  } catch {
    return { reason: 'No folder exists at that path, or it cannot be opened.' };
  }
  if (platform === 'win32' && folder.startsWith('\\\\')) return { reason: 'Network shares and device paths cannot be scanned.' };
  if (parse(folder).root === folder) return { reason: 'A whole drive is too broad. Choose the folder that holds your projects.' };
  let realHome = home;
  try { realHome = await realpath(home); } catch { /* keep as given */ }
  if (isInside(realHome, folder, platform)) return { reason: 'Your whole home folder is too broad. Choose the folder that holds your projects.' };
  return { folder };
}

/** Compares two resolved folders the way the platform does (Windows paths ignore case). */
export function sameFolder(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  return normalizeFolder(a, platform) === normalizeFolder(b, platform);
}

export function normalizeFolder(path: string, platform: NodeJS.Platform = process.platform): string {
  const trimmed = path.replace(/[\\/]+$/, '') || path;
  return platform === 'win32' ? trimmed.replace(/\//g, '\\').toLowerCase() : trimmed;
}

/** Runs at most `limit` tasks at once. */
function pool(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>(resolve => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

export async function discoverRepositories(folders: readonly string[], options: { signal?: AbortSignal; limits?: Partial<typeof DISCOVERY_LIMITS>; platform?: NodeJS.Platform; home?: string; now?: () => number } = {}): Promise<DiscoveryReport> {
  const limits = { ...DISCOVERY_LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const started = now();
  const report: DiscoveryReport = { repositories: [], visited: 0, inaccessible: 0, complete: true, cancelled: false, limit: null, refused: [] };
  const seen = new Set<string>();
  const run = pool(limits.concurrency);
  const stop = (limit: DiscoveryReport['limit']) => {
    if (report.complete) { report.complete = false; report.limit = limit; }
  };
  const halted = () => {
    if (options.signal?.aborted) { report.cancelled = true; report.complete = false; return true; }
    if (now() - started > limits.timeMs) { stop('time'); return true; }
    return !report.complete;
  };

  async function visit(folder: string, under: string, depth: number): Promise<void> {
    if (halted()) return;
    if (report.visited >= limits.folders) { stop('folders'); return; }
    report.visited += 1;
    let entries;
    try {
      entries = await run(() => readdir(folder, { withFileTypes: true }));
    } catch {
      report.inaccessible += 1;
      return;
    }
    // A `.git` folder or file (a worktree or submodule) marks a repository root.
    if (entries.some(entry => entry.name === '.git' && (entry.isDirectory() || entry.isFile()))) {
      const key = normalizeFolder(folder, options.platform);
      if (!seen.has(key)) {
        if (report.repositories.length >= limits.repositories) { stop('repositories'); return; }
        seen.add(key);
        report.repositories.push({ root: folder, under });
      }
    }
    if (depth >= limits.depth) return;
    const children = entries.filter(entry => entry.isDirectory() && !skipped(entry.name)).map(entry => join(folder, entry.name));
    await Promise.all(children.map(async child => {
      // A Dirent is never a directory for a link or junction; check containment anyway.
      try {
        const info = await lstat(child);
        if (!info.isDirectory() || info.isSymbolicLink()) return;
        const real = await realpath(child);
        if (!isInside(real, under, options.platform)) return;
      } catch {
        report.inaccessible += 1;
        return;
      }
      await visit(child, under, depth + 1);
    }));
  }

  for (const input of folders) {
    const checked = await scanFolderRefusal(input, options.platform, options.home);
    if ('reason' in checked) { report.refused.push({ folder: input, reason: checked.reason }); continue; }
    await visit(checked.folder, checked.folder, 0);
    if (report.cancelled) break;
  }
  report.repositories.sort((a, b) => a.root.localeCompare(b.root));
  return report;
}

/** True when `path` is `folder` or inside it (both already resolved). */
export function isInside(path: string, folder: string, platform: NodeJS.Platform = process.platform): boolean {
  const a = normalizeFolder(path, platform);
  const b = normalizeFolder(folder, platform);
  const separator = platform === 'win32' ? '\\' : '/';
  return a === b || a.startsWith(b.endsWith(separator) ? b : b + separator);
}

function skipped(name: string): boolean {
  return name.startsWith('.') || name.startsWith('$') || SKIPPED_FOLDERS.has(name) || SKIPPED_FOLDERS.has(name.toLowerCase());
}
