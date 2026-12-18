import {
  isHarnessRecord, isSecretPath, readGitFileDiff, readRepositoryState, gitClient,
  checkRepositoryPath, captureWorktree, compareToBaseline,
  type BaselineStatus, type GitChange, type GitFileDiff, type TaskReviewRecord,
} from '@ax-harness/core';
import type { WorkbenchProject } from '@ax-harness/core';
import { checkProjectRoot } from './roots';
import { displayGitClient } from './git-reads';

export const MAX_TASK_CHANGE_FILES = 200;

export interface TaskChangesSnapshot {
  branch: string | null;
  head: string | null;
  changes: Array<Pick<GitChange, 'path' | 'kind' | 'index' | 'worktree' | 'staged'> & { sinceBaseline: BaselineStatus | null }>;
  /** Present when the task has a baseline: how today's tree compares with it. */
  baseline: {
    capturedAt: string;
    headMoved: boolean;
    /** Paths changed at the baseline that are no longer changed. */
    cleared: string[];
    /** Secret-looking paths whose contents are never read, so not compared. */
    uncompared: number;
    truncated: boolean;
  } | null;
  hasMore: boolean;
  diff: GitFileDiff | null;
}

export type TaskChangesResult =
  | { ok: true; snapshot: TaskChangesSnapshot }
  | { ok: false; reason: 'root-unavailable' | 'not-a-repository' | 'repository-root-mismatch' | 'status-unavailable' | 'file-not-changed' | 'diff-unavailable' };

/** Read only the registered project's current status and, optionally, one changed file. */
export async function taskChanges(
  project: WorkbenchProject,
  workbenchHome: string,
  selectedPath?: string,
  baseline: TaskReviewRecord['baseline'] = null,
): Promise<TaskChangesResult> {
  const checked = await checkProjectRoot(project.root, workbenchHome);
  if (!checked.ok || checked.root !== project.root) return { ok: false, reason: 'root-unavailable' };

  // Shown only: the status is shared with other reads made within a moment. A diff and a
  // baseline comparison read fresh.
  const git = gitClient(checked.root, { timeoutSeconds: 10 });
  const repository = await readRepositoryState(displayGitClient(checked.root));
  if (repository.kind !== 'repository') return { ok: false, reason: 'not-a-repository' };
  if (!repository.matchesProjectRoot) return { ok: false, reason: 'repository-root-mismatch' };
  if (!repository.statusRead) return { ok: false, reason: 'status-unavailable' };

  // Never return credential-like paths or Axio's own local run records.
  const visible = repository.changes.filter(change => {
    const checkedPath = checkRepositoryPath(change.path);
    return checkedPath.ok && checkedPath.value === change.path && !isSecretPath(change.path) && !isHarnessRecord(change.path);
  });
  const selected = selectedPath === undefined ? null : visible.find(change => change.path === selectedPath) ?? null;
  if (selectedPath !== undefined && selected === null) return { ok: false, reason: 'file-not-changed' };

  const diff = selected ? await readGitFileDiff(git, selected) : null;

  let comparison: ReturnType<typeof compareToBaseline> | null = null;
  let truncated = false;
  if (baseline) {
    const now = await captureWorktree(git);
    if (now.ok) {
      comparison = compareToBaseline(baseline.snapshot, now.snapshot);
      truncated = baseline.snapshot.truncated || now.snapshot.truncated;
    }
  }

  return {
    ok: true,
    snapshot: {
      branch: repository.branch,
      head: repository.head,
      changes: visible.slice(0, MAX_TASK_CHANGE_FILES).map(({ path, kind, index, worktree, staged }) => ({
        path, kind, index, worktree, staged, sinceBaseline: comparison?.files[path] ?? null,
      })),
      hasMore: visible.length > MAX_TASK_CHANGE_FILES,
      baseline: baseline && comparison ? {
        capturedAt: baseline.capturedAt,
        headMoved: comparison.headMoved,
        cleared: comparison.cleared.filter(path => !isSecretPath(path) && !isHarnessRecord(path)).slice(0, MAX_TASK_CHANGE_FILES),
        uncompared: comparison.uncompared.length,
        truncated,
      } : null,
      diff,
    },
  };
}
