import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { checkRepositoryPath, isSecretPath } from '../delivery/validate.js';
import type { GitClient } from './client.js';
import { isHarnessRecord, readRepositoryState, type ChangeKind } from './state.js';

/**
 * What the working tree looked like at one moment, as evidence rather than as a copy.
 *
 * A snapshot records HEAD, the branch, and one content digest per changed path. It is
 * taken when a person approves an implementation session (the baseline) and around a
 * quality run (so the run can later be matched to the tree it actually checked).
 * Comparing two snapshots says which paths changed between them; it cannot say who
 * changed them, and nothing here claims to.
 *
 * Only Git's allowlisted read queries run. File contents are hashed in this process
 * and never kept. Secret-looking paths are not read at all: their entry records that
 * they were skipped, so a change to one is invisible to the comparison, which the
 * caller must say.
 */

/** Files above this size are recorded by size alone. */
export const MAX_HASHED_FILE_BYTES = 4 * 1024 * 1024;
/** A snapshot of more paths than this is marked incomplete. */
export const MAX_SNAPSHOT_FILES = 2000;

export interface WorktreeFile {
  path: string;
  kind: ChangeKind;
  /**
   * `sha256:<hex>` for a hashed file. Otherwise a marker: `deleted`, `secret-skipped`,
   * `symlink`, `not-a-file`, `unreadable`, or `size:<bytes>` for a file too large to hash.
   */
  digest: string;
}

export interface WorktreeSnapshot {
  head: string | null;
  branch: string | null;
  files: WorktreeFile[];
  /** More changed paths existed than a snapshot keeps. */
  truncated: boolean;
  /** One digest over HEAD and every file entry, so two snapshots compare in one step. */
  fingerprint: string;
}

export type SnapshotRead =
  | { ok: true; snapshot: WorktreeSnapshot }
  | { ok: false; reason: 'not-a-repository' | 'repository-root-mismatch' | 'status-unavailable' };

async function digestOf(root: string, path: string): Promise<string> {
  if (isSecretPath(path)) return 'secret-skipped';
  const checked = checkRepositoryPath(path);
  if (!checked.ok || checked.value !== path) return 'unreadable';
  const file = join(root, ...path.split('/'));
  let info;
  try {
    info = await lstat(file);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'deleted' : 'unreadable';
  }
  if (info.isSymbolicLink()) return 'symlink';
  if (!info.isFile()) return 'not-a-file';
  if (info.size > MAX_HASHED_FILE_BYTES) return `size:${info.size}`;
  let handle;
  try {
    handle = await open(file, 'r');
    const hash = createHash('sha256');
    const buffer = Buffer.alloc(64 * 1024);
    let read = 0;
    do {
      ({ bytesRead: read } = await handle.read(buffer, 0, buffer.length, null));
      hash.update(buffer.subarray(0, read));
    } while (read > 0);
    return `sha256:${hash.digest('hex')}`;
  } catch {
    return 'unreadable';
  } finally {
    await handle?.close();
  }
}

export function fingerprintOf(head: string | null, files: readonly WorktreeFile[]): string {
  const hash = createHash('sha256');
  hash.update(`head ${head ?? 'none'}\n`);
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(`${file.path}\u0000${file.kind}\u0000${file.digest}\n`);
  }
  return hash.digest('hex');
}

/**
 * Reads the working tree of `git.root`. AX's own run records are left out, because a
 * quality run writes one and must not make the tree it checked look edited.
 */
export async function captureWorktree(git: GitClient): Promise<SnapshotRead> {
  const state = await readRepositoryState(git);
  if (state.kind !== 'repository') return { ok: false, reason: 'not-a-repository' };
  if (!state.matchesProjectRoot) return { ok: false, reason: 'repository-root-mismatch' };
  if (!state.statusRead) return { ok: false, reason: 'status-unavailable' };

  const changes = state.changes.filter(change => !isHarnessRecord(change.path));
  const kept = changes.slice(0, MAX_SNAPSHOT_FILES);
  // Hashed a few at a time, in the order Git listed them.
  const files: WorktreeFile[] = new Array(kept.length);
  let next = 0;
  const worker = async () => {
    for (let index = next++; index < kept.length; index = next++) {
      const change = kept[index]!;
      const digest = change.kind === 'deleted' ? 'deleted' : await digestOf(state.root, change.path);
      files[index] = { path: change.path, kind: change.kind, digest };
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, kept.length) }, worker));
  return {
    ok: true,
    snapshot: {
      head: state.head,
      branch: state.branch,
      files,
      truncated: changes.length > kept.length,
      fingerprint: fingerprintOf(state.head, files),
    },
  };
}

export type BaselineStatus = 'since-baseline' | 'changed-again' | 'unchanged-since-baseline';

export interface BaselineComparison {
  /** Status of each currently changed path, relative to the baseline. */
  files: Record<string, BaselineStatus>;
  /** Paths changed at the baseline that are no longer changed: reverted or committed. */
  cleared: string[];
  /** HEAD moved, so commits happened in between and paths may have left the comparison. */
  headMoved: boolean;
  /** Secret-looking paths whose contents were not compared. */
  uncompared: string[];
}

/**
 * Classifies today's changes against a baseline:
 *
 * - `since-baseline`: not changed at the baseline, changed now.
 * - `changed-again`: already changed at the baseline, with different contents now.
 * - `unchanged-since-baseline`: changed before the baseline and not touched since.
 */
export function compareToBaseline(baseline: WorktreeSnapshot, current: WorktreeSnapshot): BaselineComparison {
  const before = new Map(baseline.files.map(file => [file.path, file]));
  const files: Record<string, BaselineStatus> = {};
  const uncompared: string[] = [];
  for (const file of current.files) {
    const earlier = before.get(file.path);
    if (file.digest === 'secret-skipped') uncompared.push(file.path);
    if (!earlier) files[file.path] = 'since-baseline';
    else if (earlier.digest === file.digest && earlier.kind === file.kind && file.digest !== 'unreadable') files[file.path] = 'unchanged-since-baseline';
    else files[file.path] = 'changed-again';
  }
  const now = new Set(current.files.map(file => file.path));
  return {
    files,
    cleared: baseline.files.filter(file => !now.has(file.path)).map(file => file.path),
    headMoved: baseline.head !== current.head,
    uncompared,
  };
}
