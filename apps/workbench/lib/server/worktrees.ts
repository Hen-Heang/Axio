import { gitClient, listWorktrees, type WorkbenchProject } from '@ax-harness/core';
import { parseBranchStatus } from '../git-status';
import { checkProjectRoot, sameRoot } from './roots';

/*
 * The project's other Git worktrees: an assistant (Claude Code can) may work in a linked
 * worktree on its own branch, outside the folder Axio registered, so Changes would show
 * nothing. Read-only: Git's own list, then each worktree's status, counted. No file
 * contents and no file names leave here; nothing is created, pruned or switched. Showing
 * a worktree's changes needs the person to add it as a project, like any folder.
 */

export const MAX_SHOWN_WORKTREES = 8;

export interface OtherWorktree {
  path: string;
  branch: string | null;
  /** Changed, staged, untracked or conflicted files; null when its status could not be read. */
  changed: number | null;
  /** The registered project with this folder, if any. */
  projectId: string | null;
}

export async function otherWorktrees(
  project: WorkbenchProject, home: string, registered: readonly WorkbenchProject[],
): Promise<{ ok: true; worktrees: OtherWorktree[] } | { ok: false; reason: string }> {
  if (project.idea) return { ok: true, worktrees: [] };
  const checked = await checkProjectRoot(project.root, home);
  if (!checked.ok || checked.root !== project.root) return { ok: false, reason: 'root-unavailable' };
  const listed = await listWorktrees(gitClient(checked.root, { timeoutSeconds: 10 }));
  if (!listed) return { ok: false, reason: 'not-a-repository' };
  const others = listed.filter(item => !item.bare && !item.prunable && !sameRoot(item.path, checked.root)).slice(0, MAX_SHOWN_WORKTREES);
  const worktrees = await Promise.all(others.map(async (item): Promise<OtherWorktree> => {
    const folder = await checkProjectRoot(item.path, home);
    let changed: number | null = null;
    if (folder.ok) {
      const status = await gitClient(folder.root, { timeoutSeconds: 10 }).run({ op: 'status-branch' }, { maxOutputBytes: 4 * 1024 * 1024 });
      if (status.status === 'succeeded') changed = parseBranchStatus(status.stdout).files.length;
    }
    const known = folder.ok ? registered.find(entry => sameRoot(entry.root, folder.root)) : undefined;
    return { path: folder.ok ? folder.root : item.path, branch: item.branch, changed, projectId: known?.id ?? null };
  }));
  return { ok: true, worktrees };
}
