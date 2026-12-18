/*
 * Parses `git status --porcelain=v2 --branch -z --untracked-files=all --no-renames`
 * (core's `status-branch` query). Pure: no process, no filesystem. Paths are returned
 * as git printed them; a caller that acts on one checks it again.
 */

export interface StatusFile {
  path: string;
  /** Index (staged) state letter, `.` when unchanged; `?` for untracked; `U` sides for conflicts. */
  index: string;
  /** Work-tree state letter, `.` when unchanged. */
  worktree: string;
  kind: 'tracked' | 'untracked' | 'conflict';
}

export interface BranchStatus {
  branch: string | null;
  detached: boolean;
  /** The commit HEAD names, or null before the first commit. */
  head: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  files: StatusFile[];
}

export interface StatusCounts {
  staged: number;
  unstaged: number;
  untracked: number;
  conflicts: number;
}

export function parseBranchStatus(output: string): BranchStatus {
  const status: BranchStatus = { branch: null, detached: false, head: null, upstream: null, ahead: null, behind: null, files: [] };
  for (const entry of output.split('\0')) {
    if (!entry) continue;
    if (entry.startsWith('# ')) {
      const [key, ...rest] = entry.slice(2).split(' ');
      const value = rest.join(' ');
      if (key === 'branch.oid') status.head = /^[0-9a-f]{40,64}$/.test(value) ? value : null;
      else if (key === 'branch.head') {
        status.detached = value === '(detached)';
        status.branch = status.detached ? null : value;
      } else if (key === 'branch.upstream') status.upstream = value || null;
      else if (key === 'branch.ab') {
        const match = /^\+(\d+) -(\d+)$/.exec(value);
        if (match) {
          status.ahead = Number(match[1]);
          status.behind = Number(match[2]);
        }
      }
      continue;
    }
    if (entry.startsWith('? ')) {
      status.files.push({ path: entry.slice(2), index: '?', worktree: '?', kind: 'untracked' });
      continue;
    }
    if (entry.startsWith('1 ')) {
      // 1 XY sub mH mI mW hH hI path — the path is everything after the eighth space.
      const parts = entry.split(' ');
      const xy = parts[1] ?? '..';
      status.files.push({ path: parts.slice(8).join(' '), index: xy[0] ?? '.', worktree: xy[1] ?? '.', kind: 'tracked' });
      continue;
    }
    if (entry.startsWith('u ')) {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const parts = entry.split(' ');
      const xy = parts[1] ?? 'UU';
      status.files.push({ path: parts.slice(10).join(' '), index: xy[0] ?? 'U', worktree: xy[1] ?? 'U', kind: 'conflict' });
    }
    // `2` (renames) cannot appear with --no-renames; `!` (ignored) is not requested.
  }
  return status;
}

export function statusCounts(files: readonly StatusFile[]): StatusCounts {
  const counts: StatusCounts = { staged: 0, unstaged: 0, untracked: 0, conflicts: 0 };
  for (const file of files) {
    if (file.kind === 'untracked') counts.untracked += 1;
    else if (file.kind === 'conflict') counts.conflicts += 1;
    else {
      if (file.index !== '.') counts.staged += 1;
      if (file.worktree !== '.') counts.unstaged += 1;
    }
  }
  return counts;
}
