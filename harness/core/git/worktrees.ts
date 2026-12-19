import type { GitClient } from './client.js';

/**
 * A repository's working trees, as `git worktree list --porcelain -z` reports them:
 * attributes end with NUL and an empty attribute ends a record. Read-only: nothing is
 * created, pruned or moved. A path here is what Git recorded, not a checked folder.
 */
export interface GitWorktree {
  path: string;
  head: string | null;
  /** The branch without `refs/heads/`, or null when HEAD is detached. */
  branch: string | null;
  bare: boolean;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
}

export const MAX_WORKTREES = 32;

export function parseWorktreeList(output: string): GitWorktree[] {
  const worktrees: GitWorktree[] = [];
  let current: GitWorktree | null = null;
  for (const field of output.split('\0')) {
    if (field === '') {
      if (current) worktrees.push(current);
      current = null;
      if (worktrees.length >= MAX_WORKTREES) break;
      continue;
    }
    const space = field.indexOf(' ');
    const key = space === -1 ? field : field.slice(0, space);
    const value = space === -1 ? '' : field.slice(space + 1);
    if (key === 'worktree') {
      if (current) worktrees.push(current);
      current = { path: value, head: null, branch: null, bare: false, detached: false, locked: false, prunable: false };
      continue;
    }
    if (!current) continue;
    if (key === 'HEAD') current.head = /^[0-9a-f]{40,64}$/.test(value) ? value : null;
    else if (key === 'branch') current.branch = value.startsWith('refs/heads/') ? value.slice('refs/heads/'.length) : value || null;
    else if (key === 'bare') current.bare = true;
    else if (key === 'detached') current.detached = true;
    else if (key === 'locked') current.locked = true;
    else if (key === 'prunable') current.prunable = true;
  }
  if (current && worktrees.length < MAX_WORKTREES) worktrees.push(current);
  return worktrees;
}

export async function listWorktrees(git: GitClient): Promise<GitWorktree[] | null> {
  const result = await git.run({ op: 'worktree-list' }, { maxOutputBytes: 256 * 1024 });
  return result.status === 'succeeded' ? parseWorktreeList(result.stdout) : null;
}
