import {
  buildRunRecord, commitSnapshot, executeQualityPlan, gitClient, persistRunRecord, planDigest,
  type QualityActor, type WorkbenchProject,
} from '@ax-harness/core';
import { clientEnvironment } from './providers/process';
import { readWorktree } from './task-review';
import type { StoreResult, WorkbenchStore } from './store';
import { readQualityRun, verificationPlan } from './verification';
import { forgetDisplayGitReads } from './git-reads';

/**
 * Runs a project's declared quality gates from the task workspace.
 *
 * This reuses the CLI's engine unchanged: the commands come only from the resolved
 * declaration, `executeQualityPlan` takes its own authorization decision, and the run
 * is written to the project's `.ax/runs/` exactly as `ax quality --execute` writes it.
 * The workbench adds three things around it:
 *
 * - **Approval of the exact plan.** The person is shown the gates and commands, and
 *   the request carries the digest of what they saw. A plan that changed since (a
 *   declaration edit, a different profile) is refused rather than run.
 * - **The tree it checked.** The working-tree fingerprint is read before and after.
 *   When both match, the run is linked to that fingerprint, so it stays evidence while
 *   the tree is unchanged even if nothing was committed. When a gate changed the tree,
 *   the run verifies no tree, and is linked without one.
 * - **No secrets in the children.** Commands get the person's environment without the
 *   workbench's own token and without API keys, the same set withheld from AI clients.
 *
 * One run at a time in the whole workbench. A person's click starts it; nothing
 * retries or repeats it.
 */

export const WORKBENCH_ACTOR: QualityActor = { kind: 'human-workbench' };

const shared = globalThis as typeof globalThis & { __axQualityRunning?: string | null };

export function runningQuality(): string | null {
  return shared.__axQualityRunning ?? null;
}

export type QualityPlanView =
  | { ok: false; message: string }
  | {
    ok: true;
    root: string;
    digest: string;
    timeoutSeconds: number;
    gates: Array<{ stage: string; title: string; readiness: string; command: string | null; source: string | null }>;
  };

export async function qualityPlanView(project: WorkbenchProject, home: string): Promise<QualityPlanView> {
  const plan = await verificationPlan(project.root, home);
  if (!plan.ok) return plan;
  const gates = plan.gates.map(gate => ({
    stage: gate.stage.id,
    title: gate.stage.title,
    readiness: gate.readiness,
    command: gate.command ?? null,
    source: gate.commandSource ?? null,
  }));
  const timeoutSeconds = plan.config.limits.max_duration_seconds;
  return { ok: true, root: plan.root, gates, timeoutSeconds, digest: planDigest({ root: plan.root, profile: plan.profile, timeoutSeconds, gates }) };
}

export interface QualityRunOutcome {
  runId: string;
  finalStatus: string;
  /** The tree the run checked; null when a gate changed it or Git could not be read. */
  fingerprint: string | null;
  /**
   * The end of each gate's output, for the person who just ran it. Run records do not
   * keep output, so neither does the workbench: this is returned once and not stored.
   */
  output: Array<{
    stage: string;
    title: string;
    outcome: string;
    tail: string;
    /** Why a gate did not run, such as "not-selected" when only another check was asked for. */
    reason: string | null;
    command: string | null;
    exitCode: number | null;
    durationMs: number | null;
    startedAt: string | null;
    finishedAt: string | null;
  }>;
  /** Where and on what the run happened. */
  context: { root: string; branch: string | null; commit: string | null; clean: boolean | null; startedAt: string; finishedAt: string; only: string | null };
}

export const OUTPUT_TAIL_CHARS = 2000;

function outputTail(stdout: string, stderr: string): string {
  const text = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
  return text.length > OUTPUT_TAIL_CHARS ? text.slice(-OUTPUT_TAIL_CHARS) : text;
}

export async function runTaskQuality(
  store: WorkbenchStore,
  taskId: string,
  approvedDigest: unknown,
  options: { env?: NodeJS.ProcessEnv; stage?: unknown } = {},
): Promise<StoreResult<QualityRunOutcome>> {
  if (options.stage !== undefined && (typeof options.stage !== 'string' || !/^[a-z_]{1,40}$/.test(options.stage))) {
    return { ok: false, error: { code: 'invalid', message: 'Choose one of the project checks.' } };
  }
  const only = typeof options.stage === 'string' ? options.stage : null;
  if (typeof approvedDigest !== 'string' || !/^[0-9a-f]{16}$/.test(approvedDigest)) {
    return { ok: false, error: { code: 'invalid', message: 'Review the plan and approve it before running.' } };
  }
  if (runningQuality() !== null) {
    return { ok: false, error: { code: 'conflict', message: 'Project checks are already running. Wait for them to finish.' } };
  }
  shared.__axQualityRunning = taskId;
  try {
    const task = await store.getTask(taskId);
    if (!task.ok) return task;
    const project = await store.getProject(task.value.projectId);
    if (!project) return { ok: false, error: { code: 'conflict', message: 'The task’s project is no longer registered.' } };

    const view = await qualityPlanView(project, store.home);
    if (!view.ok) return { ok: false, error: { code: 'conflict', message: view.message } };
    if (view.digest !== approvedDigest) {
      return { ok: false, error: { code: 'conflict', message: 'The quality plan changed since you reviewed it. Review it again.' } };
    }
    const plan = await verificationPlan(project.root, store.home);
    if (!plan.ok) return { ok: false, error: { code: 'conflict', message: plan.message } };
    if (!plan.gates.some(gate => gate.readiness === 'ready')) {
      return { ok: false, error: { code: 'conflict', message: 'No gate has a command to run.' } };
    }
    // One check: it must be a check of this plan with a command. The command itself still
    // comes from the plan the person reviewed, never from the request.
    if (only !== null && !plan.gates.some(gate => gate.stage.id === only && gate.readiness === 'ready')) {
      return { ok: false, error: { code: 'invalid', message: 'That check has no command to run in this project.' } };
    }

    const git = gitClient(plan.root, { timeoutSeconds: 10 });
    const commitBefore = await commitSnapshot(git);
    const before = await readWorktree(project, store.home);

    const result = await executeQualityPlan(plan.gates, {
      root: plan.root,
      timeoutSeconds: plan.config.limits.max_duration_seconds,
      execute: true,
      actor: WORKBENCH_ACTOR,
      project: plan.config,
      env: clientEnvironment(options.env ?? process.env) as NodeJS.ProcessEnv,
      ...(only === null ? {} : { only: [only] }),
    });

    // The gates may have changed the tree; a page render after this reads Git again.
    forgetDisplayGitReads(project.root);
    const after = await readWorktree(project, store.home);
    const commitAfter = commitBefore === null ? null : await commitSnapshot(git);
    const fingerprint = before.ok && after.ok && before.snapshot.fingerprint === after.snapshot.fingerprint
      ? before.snapshot.fingerprint
      : null;
    const repository = commitBefore === null ? undefined : {
      ...commitBefore,
      clean: commitBefore.clean && commitAfter !== null && commitAfter.clean && commitAfter.commit === commitBefore.commit,
    };

    const record = buildRunRecord({
      project: plan.config.project.name,
      profile: plan.profile,
      actor: WORKBENCH_ACTOR,
      execution: result,
      ...(repository === undefined ? {} : { repository }),
    });
    if (!record.valid) return { ok: false, error: { code: 'storage', message: 'The run record did not validate, so nothing was attached.' } };
    const persisted = await persistRunRecord(plan.root, record.record);
    if (!persisted.saved) return { ok: false, error: { code: 'storage', message: `The run finished but its record was not saved (${persisted.code}).` } };

    const saved = await readQualityRun(project.root, store.home, record.record.id);
    if (!saved) return { ok: false, error: { code: 'storage', message: 'The run record was saved but could not be read back.' } };
    await store.attachQualityLink(task.value.id, record.record.id, saved.digest, fingerprint);
    return {
      ok: true,
      value: {
        runId: record.record.id,
        finalStatus: result.finalStatus,
        fingerprint,
        output: result.gates.map(gate => ({
          stage: gate.stage,
          title: gate.title,
          outcome: gate.outcome,
          tail: gate.execution ? outputTail(gate.execution.stdout, gate.execution.stderr) : '',
          reason: gate.reason,
          command: gate.command,
          exitCode: gate.execution?.exitCode ?? null,
          durationMs: gate.execution?.durationMs ?? null,
          startedAt: gate.execution?.startedAt ?? null,
          finishedAt: gate.execution?.finishedAt ?? null,
        })),
        context: {
          root: plan.root,
          branch: commitBefore?.branch ?? null,
          commit: commitBefore?.commit ?? null,
          clean: repository?.clean ?? null,
          startedAt: result.startedAt,
          finishedAt: result.finishedAt,
          only,
        },
      },
    };
  } finally {
    shared.__axQualityRunning = null;
  }
}
