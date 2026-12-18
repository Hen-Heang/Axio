import { randomBytes } from 'node:crypto';
import { displayGitClient } from './git-reads';
import {
  buildTaskHandoff, captureWorktree, compareToBaseline, evaluateAcceptance, gitClient, isHarnessRecord, isSecretPath,
  type AcceptanceEvaluation, type SnapshotRead, type TaskRecord, type TaskReviewRecord,
  type WorkbenchProject, type WorktreeSnapshot,
} from '@ax-harness/core';
import { checkProjectRoot } from './roots';
import type { StoreResult, WorkbenchStore } from './store';
import { qualityFreshness, readQualityRun } from './verification';

/**
 * The review side of a task: the attached run and whether it still describes the
 * working tree, the baseline comparison, acceptance, and the handoff.
 *
 * Freshness has two grounds and both are evidence. A run recorded on a clean commit is
 * current while the checkout is still that clean commit. A run the workbench started
 * itself also recorded the working-tree fingerprint it checked, so it stays current
 * while the tree is unchanged, committed or not. Anything else is stale or historical,
 * and acceptance treats it as no evidence.
 */

export type Freshness = 'current' | 'current-worktree' | 'stale' | 'historical';

export interface AttachedRun {
  record: NonNullable<Awaited<ReturnType<typeof readQualityRun>>>['record'];
  freshness: Freshness;
  current: boolean;
  startedInWorkbench: boolean;
}

export type AttachedRunRead =
  | { state: 'none' }
  | { state: 'unavailable' }
  | { state: 'attached'; run: AttachedRun };

/**
 * Reads the working tree of a registered project, after checking the root again. `display`
 * shares git reads made within a moment (lib/server/git-reads.ts); anything recorded as
 * evidence reads fresh, which is the default.
 */
export async function readWorktree(project: WorkbenchProject, home: string, options: { display?: boolean } = {}): Promise<SnapshotRead | { ok: false; reason: 'root-unavailable' }> {
  const checked = await checkProjectRoot(project.root, home);
  if (!checked.ok || checked.root !== project.root) return { ok: false, reason: 'root-unavailable' };
  return captureWorktree(options.display ? displayGitClient(checked.root) : gitClient(checked.root, { timeoutSeconds: 10 }));
}

export async function attachedRun(store: WorkbenchStore, project: WorkbenchProject, taskId: string, worktree: WorktreeSnapshot | null): Promise<AttachedRunRead> {
  const link = await store.getQualityLink(taskId);
  if (link === null) return { state: 'none' };
  if (link === 'unreadable') return { state: 'unavailable' };
  const run = await readQualityRun(project.root, store.home, link.runId);
  if (!run || run.digest !== link.digest) return { state: 'unavailable' };
  let freshness: Freshness = await qualityFreshness(project.root, run.record.repository) as Freshness;
  if (freshness !== 'current' && link.fingerprint && worktree && worktree.fingerprint === link.fingerprint) freshness = 'current-worktree';
  return {
    state: 'attached',
    run: {
      record: run.record,
      freshness,
      current: freshness === 'current' || freshness === 'current-worktree',
      startedInWorkbench: link.fingerprint !== undefined,
    },
  };
}

export interface ReviewState {
  task: TaskRecord;
  project: WorkbenchProject;
  review: TaskReviewRecord;
  run: AttachedRunRead;
  worktree: WorktreeSnapshot | null;
  acceptance: AcceptanceEvaluation;
}

/** `display`: for showing only (shared git reads); a decision or handoff reads fresh. */
export async function reviewState(store: WorkbenchStore, taskId: string, options: { display?: boolean } = {}): Promise<StoreResult<ReviewState>> {
  const task = await store.getTask(taskId);
  if (!task.ok) return task;
  const project = await store.getProject(task.value.projectId);
  if (!project) return { ok: false, error: { code: 'conflict', message: 'The task’s project is no longer registered.' } };
  const review = await store.getReview(task.value.id);
  if (!review.ok) return review;
  const read = await readWorktree(project, store.home, options);
  const worktree = read.ok ? read.snapshot : null;
  const run = await attachedRun(store, project, task.value.id, worktree);
  const acceptance = evaluateAcceptance(task.value, review.value, run.state === 'attached'
    ? { id: run.run.record.id, current: run.run.current, gates: run.run.record.gates.map(gate => ({ stage: gate.stage, outcome: gate.outcome })) }
    : null);
  return { ok: true, value: { task: task.value, project, review: review.value, run, worktree, acceptance } };
}

/** Paths the handoff and the changes panel may show: no secrets, no AX run records. */
export function visiblePath(path: string): boolean {
  return !isSecretPath(path) && !isHarnessRecord(path);
}

export async function taskHandoff(store: WorkbenchStore, taskId: string) {
  const state = await reviewState(store, taskId);
  if (!state.ok) return state;
  const { task, review, run, worktree, acceptance } = state.value;
  const { sessions } = await store.listSessions({ taskId: task.id });
  let changed = worktree ? worktree.files.map(file => file.path).filter(visiblePath) : [];
  if (worktree && review.baseline) {
    const comparison = compareToBaseline(review.baseline.snapshot, worktree);
    changed = changed.filter(path => comparison.files[path] !== 'unchanged-since-baseline');
  }
  const built = buildTaskHandoff({
    task,
    review,
    acceptance,
    sessions,
    changedFiles: changed,
    baselineAt: review.baseline?.capturedAt ?? null,
    run: run.state === 'attached'
      ? { id: run.run.record.id, finalStatus: run.run.record.finalStatus ?? 'unknown', finishedAt: run.run.record.finishedAt ?? 'unknown', current: run.run.current }
      : null,
  }, randomBytes(3).toString('hex'));
  if (!built.valid) return { ok: false as const, error: { code: 'invalid' as const, message: 'The handoff could not be built from the recorded state.', issues: built.issues } };
  return { ok: true as const, value: { record: built.record, markdown: built.markdown, worktreeRead: worktree !== null } };
}
