import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { checkBranchName, checkSlug } from '../delivery/validate.js';
import { firstLine, nulEntries, type GitClient } from './client.js';

/**
 * What a repository looks like right now, read without changing anything.
 *
 * Every field comes from a query in the allowlist, and a value that cannot be
 * established is reported as unknown rather than assumed. The default branch in
 * particular is never taken to be `main`: it is whatever the evidence says, a
 * conflict when two sources disagree, or unknown when there is none.
 */

export type ChangeKind = 'modified' | 'added' | 'deleted' | 'untracked' | 'conflicted' | 'type-changed';

export interface GitChange {
  /** Repository-relative, forward slashes. */
  path: string;
  /** Porcelain index column. */
  index: string;
  /** Porcelain worktree column. */
  worktree: string;
  kind: ChangeKind;
  /** Whether anything about this path is in the index. */
  staged: boolean;
}

export type InProgress = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'bisect';

export type DefaultBranchSource = 'remote-head' | 'declared' | 'explicit' | 'github';

export interface DefaultBranch {
  /** Null when unknown or when the sources disagree. */
  name: string | null;
  status: 'known' | 'unknown' | 'conflict';
  /** Every source consulted and what it said, so a conflict can be explained. */
  evidence: { source: DefaultBranchSource; name: string }[];
}

export interface RemoteState {
  name: string;
  exists: boolean;
  /** Host of the push URL, never the URL itself: URLs can carry credentials. */
  host: string | null;
  /** `owner/name` when the host is github.com. */
  slug: string | null;
  /** A mirror remote pushes every ref, so delivery refuses one. */
  mirror: boolean;
}

export interface GitRepositoryState {
  kind: 'repository';
  /** The repository top level, resolved. */
  root: string;
  /** Whether that is the project root the declaration lives in. */
  matchesProjectRoot: boolean;
  /** Null for a repository with no commit yet. */
  head: string | null;
  /** Null when HEAD is detached. */
  branch: string | null;
  remotes: string[];
  remote: RemoteState | null;
  defaultBranch: DefaultBranch;
  /** False when status could not be read; nothing may be planned against that. */
  statusRead: boolean;
  changes: GitChange[];
  counts: Record<ChangeKind, number>;
  inProgress: InProgress[];
}

export type RepositoryRead =
  | GitRepositoryState
  | { kind: 'not-a-repository' }
  | { kind: 'git-unavailable'; code: string };

export interface ReadStateOptions {
  /** The remote delivery uses. Defaults to origin. */
  remote?: string;
  /** Default-branch claims from outside git, each reported as its own evidence. */
  declaredDefault?: string;
  explicitDefault?: string;
  githubDefault?: string;
}

function kindOf(index: string, worktree: string): ChangeKind {
  if (index === '?' && worktree === '?') return 'untracked';
  if (index === 'U' || worktree === 'U' || (index === 'A' && worktree === 'A') || (index === 'D' && worktree === 'D')) {
    return 'conflicted';
  }
  if (index === 'D' || worktree === 'D') return 'deleted';
  if (index === 'A') return 'added';
  if (index === 'T' || worktree === 'T') return 'type-changed';
  return 'modified';
}

/**
 * Whether a path is AX's own local evidence. Run and delivery records live under
 * `.ax/runs/`, which an adopted project ignores; in one that does not, a record the
 * harness just wrote must not make the tree it describes look edited.
 */
export function isHarnessRecord(path: string): boolean {
  return path.startsWith('.ax/runs/');
}

/** Parses `status --porcelain=v1 -z --no-renames`. */
export function parseStatus(output: string): GitChange[] {
  return nulEntries(output).map(entry => {
    const index = entry[0] ?? ' ';
    const worktree = entry[1] ?? ' ';
    const path = entry.slice(3);
    return {
      path,
      index,
      worktree,
      kind: kindOf(index, worktree),
      staged: index !== ' ' && index !== '?' && index !== '!',
    };
  });
}

/**
 * The host and GitHub slug of a remote URL, discarding everything else.
 *
 * An HTTPS remote can embed a token as its user information. Nothing of that is
 * kept: the parse extracts a host and a path, and returns only those.
 */
export function describeRemoteUrl(url: string): { host: string | null; slug: string | null } {
  const trimmed = url.trim();
  let host: string | null = null;
  let path: string | null = null;

  const scp = /^[^@/\s]+@([A-Za-z0-9.-]+):(.+)$/.exec(trimmed);
  if (scp) {
    host = scp[1] ?? null;
    path = scp[2] ?? null;
  } else {
    try {
      const parsed = new URL(trimmed);
      if (['https:', 'http:', 'ssh:', 'git:'].includes(parsed.protocol)) {
        host = parsed.hostname || null;
        path = parsed.pathname.replace(/^\/+/, '');
      }
    } catch {
      // A local path or something unrecognised: no host, no slug.
    }
  }

  if (host === null || path === null) return { host: null, slug: null };
  const candidate = path.replace(/\.git$/, '').replace(/\/+$/, '');
  const slug = host.toLowerCase() === 'github.com' && checkSlug(candidate).ok ? candidate : null;
  return { host: host.toLowerCase(), slug };
}

/** Combines default-branch claims without choosing between disagreeing ones. */
export function resolveDefaultBranch(evidence: DefaultBranch['evidence']): DefaultBranch {
  const names = [...new Set(evidence.map(item => item.name))];
  if (names.length === 0) return { name: null, status: 'unknown', evidence };
  if (names.length > 1) return { name: null, status: 'conflict', evidence };
  return { name: names[0] ?? null, status: 'known', evidence };
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function real(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
}

const IN_PROGRESS: [string, InProgress][] = [
  ['MERGE_HEAD', 'merge'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
];

/** Reads repository state for a project root. Starts only allowlisted read queries. */
export async function readRepositoryState(
  git: GitClient,
  options: ReadStateOptions = {},
): Promise<RepositoryRead> {
  const top = await git.run({ op: 'toplevel' });
  if (top.status === 'unavailable') return { kind: 'git-unavailable', code: top.errorCode ?? 'unavailable' };
  const toplevel = firstLine(top);
  if (toplevel === null) return { kind: 'not-a-repository' };

  const root = await real(toplevel);
  const matchesProjectRoot = root === await real(git.root);

  // The read queries below do not depend on one another, so they run side by side: on
  // Windows each git start costs tens of milliseconds, and in sequence they added up.
  const [headResult, branchResult, remotesResult, statusResult, gitDirResult] = await Promise.all([
    git.run({ op: 'head' }),
    git.run({ op: 'current-branch' }),
    git.run({ op: 'remotes' }),
    git.run({ op: 'status' }),
    git.run({ op: 'git-dir' }),
  ]);
  const head = firstLine(headResult);
  const branch = firstLine(branchResult);

  const remotes = remotesResult.status === 'succeeded'
    ? remotesResult.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    : [];

  const remoteName = options.remote ?? 'origin';
  let remote: RemoteState | null = null;
  const evidence: DefaultBranch['evidence'] = [];
  if (remotes.includes(remoteName)) {
    const [urlResult, mirrorResult, symbolicResult] = await Promise.all([
      git.run({ op: 'remote-url', remote: remoteName }),
      git.run({ op: 'remote-mirror', remote: remoteName }),
      git.run({ op: 'remote-head', remote: remoteName }),
    ]);
    const url = firstLine(urlResult);
    const described = url === null ? { host: null, slug: null } : describeRemoteUrl(url);
    const mirror = firstLine(mirrorResult) === 'true';
    remote = { name: remoteName, exists: true, ...described, mirror };

    const symbolic = firstLine(symbolicResult);
    const prefix = `refs/remotes/${remoteName}/`;
    if (symbolic?.startsWith(prefix)) {
      const name = symbolic.slice(prefix.length);
      if (checkBranchName(name).ok) evidence.push({ source: 'remote-head', name });
    }
  } else {
    remote = { name: remoteName, exists: false, host: null, slug: null, mirror: false };
  }
  if (options.declaredDefault) evidence.push({ source: 'declared', name: options.declaredDefault });
  if (options.githubDefault) evidence.push({ source: 'github', name: options.githubDefault });
  if (options.explicitDefault) evidence.push({ source: 'explicit', name: options.explicitDefault });

  const statusRead = statusResult.status === 'succeeded' && !statusResult.outputTruncated;
  const changes = statusRead ? parseStatus(statusResult.stdout) : [];
  const counts: Record<ChangeKind, number> = {
    modified: 0, added: 0, deleted: 0, untracked: 0, conflicted: 0, 'type-changed': 0,
  };
  for (const change of changes) counts[change.kind] += 1;

  const inProgress: InProgress[] = [];
  const gitDir = firstLine(gitDirResult);
  if (gitDir !== null) {
    for (const [marker, state] of IN_PROGRESS) {
      if (!inProgress.includes(state) && await exists(join(gitDir, marker))) inProgress.push(state);
    }
  }

  return {
    kind: 'repository',
    root,
    matchesProjectRoot,
    head,
    branch,
    remotes,
    remote,
    defaultBranch: resolveDefaultBranch(evidence),
    statusRead,
    changes,
    counts,
    inProgress,
  };
}

/**
 * The commit a quality run is about to verify, and whether the tree matches it.
 *
 * Recorded with the run so a later delivery step can tell a run over this exact
 * commit from one over local edits. Null when there is no repository or no commit,
 * in which case the run simply verifies no commit.
 */
export async function commitSnapshot(
  git: GitClient,
): Promise<{ commit: string; branch?: string; clean: boolean } | null> {
  const read = await readRepositoryState(git);
  if (read.kind !== 'repository' || read.head === null || !read.matchesProjectRoot) return null;
  return {
    commit: read.head,
    ...(read.branch === null || !/^[A-Za-z0-9._/-]{1,128}$/.test(read.branch) ? {} : { branch: read.branch }),
    clean: read.statusRead && read.changes.every(change => isHarnessRecord(change.path)),
  };
}
