import { store } from '@/lib/server/context';
import type { QualityPlanView } from '@/lib/server/quality-run';
import { attachedRun, readWorktree } from '@/lib/server/task-review';
import type { WorkbenchProject } from '@ax-harness/core';
import { AttachQualityRun } from './attach-quality-run';
import { RunQualityGates } from './run-quality-gates';
import { formatWhen } from '@/lib/format';
import Link from 'next/link';
import { projectActions, type ProjectAction } from '@/lib/server/actions/project-actions';

const FRESHNESS: Record<string, string> = {
  current: 'Matches the current clean commit',
  'current-worktree': 'Matches the current working tree',
  stale: 'Stale: the working tree has changed since this run',
  historical: 'Historical: no clean commit or working tree was recorded, so it cannot match today’s tree',
};

const OUTCOME: Record<string, string> = {
  passed: 'Passed', failed: 'Failed', unavailable: 'Unavailable', unrun: 'Unrun', 'timed-out': 'Timed out', 'execution-error': 'Could not run',
};

/**
 * Verification for one task: the declared gates, running them after review, and the
 * recorded result. Results come only from a run record in the project; nothing an
 * assistant said appears here.
 */
export async function TaskVerification({ project, taskId, plan, personal = false }: { project: WorkbenchProject; taskId: string; plan: QualityPlanView; personal?: boolean }) {
  const records = store();
  const read = await readWorktree(project, records.home);
  const attached = await attachedRun(records, project, taskId, read.ok ? read.snapshot : null);
  const run = attached.state === 'attached' ? attached.run : null;
  // No declaration: suggest the project's own test, build and lint commands, read from its
  // files as data. Nothing runs here and nothing is written to the repository.
  const fallback = plan.ok ? null : await projectActions(project, records.home).catch(() => null);
  const suggested: ProjectAction[] = fallback?.ok ? fallback.actions.filter(action => !action.service) : [];
  const latest = run ? {
    current: run.current,
    finishedAt: run.record.finishedAt ?? null,
    gates: run.record.gates.map(gate => ({
      stage: gate.stage,
      outcome: gate.outcome,
      reason: gate.reason ?? null,
      exitCode: gate.execution?.exitCode ?? null,
      durationMs: gate.execution?.durationMs ?? null,
    })),
  } : null;

  return (
    <section aria-labelledby="task-verification-heading" className={`grid min-w-0 gap-4 ${personal ? '' : 'border-t pt-6'}`}>
      <div>
        <h2 id="task-verification-heading" className="text-sm font-semibold">{personal ? 'Project checks' : 'Verification'}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Project checks from the project&rsquo;s <code>.ax/project.yaml</code>. Every check is unrun until a recorded run says otherwise.</p>
      </div>

      {!plan.ok ? (
        <div className="grid gap-3" data-testid="checks-fallback">
          <p className="text-sm text-muted-foreground">Unavailable. {plan.message}</p>
          {suggested.length ? (
            <section aria-labelledby="suggested-checks-heading" className="grid gap-2">
              <h3 id="suggested-checks-heading" className="text-sm font-medium">Commands found in this project{fallback?.ok && fallback.found.length ? <span className="font-normal text-muted-foreground"> · {fallback.found.join(', ')}</span> : null}</h3>
              <ul className="divide-y divide-border/70 border-y border-border/70">
                {suggested.map(action => (
                  <li key={action.id} className="grid gap-0.5 py-2">
                    <span className="flex flex-wrap items-baseline gap-x-2"><span className="text-sm font-medium">{action.label}</span><code className="font-mono text-meta">{action.display}</code>{action.approval === 'approved' ? <span className="text-meta text-muted-foreground">approved</span> : null}</span>
                    <span className="text-meta text-muted-foreground">From {action.source}</span>
                  </li>
                ))}
              </ul>
              <p className="text-meta text-muted-foreground">
                Run one from <Link href={`/projects/${project.id}#actions`} className="underline underline-offset-2 hover:text-foreground">Project actions</Link>, where you approve the exact command once; Axio adds no file to the repository. A run there is not verification evidence: record each criterion&rsquo;s result yourself, or import a JUnit report.
              </p>
            </section>
          ) : fallback?.ok ? (
            <p className="text-meta text-muted-foreground">No Gradle, Maven, npm, pnpm or yarn test or build command was found in this project&rsquo;s files.</p>
          ) : null}
        </div>
      ) : plan.gates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No applicable project checks.</p>
      ) : (
        <RunQualityGates taskId={taskId} plan={plan} latest={latest} />
      )}

      {/* Personal shows each check's latest result in its row; the whole record stays for Work. */}
      {run && personal ? (
        <p className={`text-xs ${run.current ? 'text-muted-foreground' : 'text-warning'}`}>Latest recorded run {run.record.id} · {run.startedInWorkbench ? 'run from Axio' : 'attached from AX CLI'} · {FRESHNESS[run.freshness]}</p>
      ) : run ? (
        <div className="grid gap-2 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">Latest result: {run.record.finalStatus === 'pass' ? 'Pass' : run.record.finalStatus === 'fail' ? 'Fail' : 'Incomplete'}</h3>
            <span className={`text-xs ${run.current ? 'text-muted-foreground' : 'text-warning'}`}>{FRESHNESS[run.freshness]}</span>
          </div>
          <p className="break-all text-xs text-muted-foreground">
            {run.record.id} · {run.startedInWorkbench ? 'run from Axio' : 'attached from AX CLI'} · finished {run.record.finishedAt ? formatWhen(run.record.finishedAt) : 'unknown'}
            {run.record.repository ? ` · ${run.record.repository.commit.slice(0, 12)}` : ''}
          </p>
          <ul aria-label="Gate results" className="divide-y rounded-md border">
            {run.record.gates.map((gate, index) => (
              <li key={`${gate.stage}-${index}`} className="grid gap-1 px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>{gate.title}</span>
                  <span className="text-xs">
                    {OUTCOME[gate.outcome] ?? gate.outcome}
                    {gate.execution?.exitCode != null ? ` · exit ${gate.execution.exitCode}` : ''}
                    {gate.execution ? ` · ${(gate.execution.durationMs / 1000).toFixed(1)} s` : ''}
                  </span>
                </div>
                {gate.command ? <code className="break-all text-xs text-muted-foreground">{gate.command}</code> : null}
                {gate.reason ? <span className="text-xs text-muted-foreground">{gate.reason}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : attached.state === 'unavailable' ? (
        <p className="text-sm">The attached run is unavailable or has changed since it was attached.</p>
      ) : null}

      {personal ? null : <details className="text-sm">
        <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Attach a run from AX CLI instead</summary>
        <div className="mt-2 grid gap-2">
          <p className="text-xs text-muted-foreground">If you ran <code>ax quality --execute</code> in a terminal, paste the run ID it printed. A CLI run counts as current only on a clean commit.</p>
          <AttachQualityRun taskId={taskId} />
        </div>
      </details>}
    </section>
  );
}

/** Attaching a run from AX CLI, for the Advanced section of a Personal task. */
export function AttachCliRun({ taskId }: { taskId: string }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-sm font-medium">Attach a run from AX CLI</h3>
      <p className="text-xs text-muted-foreground">If you ran <code>ax quality --execute</code> in a terminal, paste the run ID it printed. A CLI run counts as current only on a clean commit.</p>
      <AttachQualityRun taskId={taskId} />
    </div>
  );
}
