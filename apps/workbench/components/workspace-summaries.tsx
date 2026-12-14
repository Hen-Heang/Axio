import type { ReactNode } from 'react';
import { ChevronRight, TerminalSquare } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import type { AttachedRunRead } from '@/lib/server/task-review';
import { formatWhen } from '@/lib/format';
import { ViewLink } from '@/components/workspace-views';

/*
 * Read-only summaries for the Code and Review views. They show what is already on
 * record (the attached quality run, the Git snapshot, the acceptance evaluation) and
 * never start anything. A run's output tails are shown once by the run itself and are
 * not stored, so the Output area here is the recorded summary, labelled as such: it is
 * not a terminal and it never shows raw logs.
 */

const OUTCOME: Record<string, { label: string; className: string }> = {
  passed: { label: 'Passed', className: 'text-success' },
  failed: { label: 'Failed', className: 'text-destructive' },
  'timed-out': { label: 'Timed out', className: 'text-destructive' },
  'execution-error': { label: 'Could not run', className: 'text-destructive' },
  unavailable: { label: 'Unavailable', className: 'text-warning' },
  unrun: { label: 'Not run', className: 'text-muted-foreground' },
};

const FRESHNESS: Record<string, string> = {
  current: 'current: matches the clean commit',
  'current-worktree': 'current: matches the working tree',
  stale: 'stale: the tree changed after this run',
  historical: 'historical: cannot match today’s tree',
};

/** The Code view's collapsible Output: the recorded summary of the attached run. */
export function RecordedOutput({ run }: { run: AttachedRunRead | null }) {
  const attached = run?.state === 'attached' ? run.run : null;
  return (
    <details className="group mt-6 rounded-lg border" open={attached ? !attached.current || attached.record.finalStatus !== 'pass' : false}>
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        <TerminalSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        Output
        <span className="ml-auto text-xs font-normal text-muted-foreground">Recorded run summary · read-only</span>
      </summary>
      <div className="grid gap-3 border-t px-3 py-3 text-sm">
        {attached ? (
          <>
            <p className="text-xs break-all text-muted-foreground">
              {attached.record.id} · {attached.startedInWorkbench ? 'run from Axweft' : 'attached from AX CLI'} · {FRESHNESS[attached.freshness] ?? attached.freshness}
              {attached.record.finishedAt ? ` · finished ${formatWhen(attached.record.finishedAt)}` : ''}
            </p>
            <ol aria-label="Recorded gate output" className="grid gap-1 rounded-md bg-muted/40 p-2 font-mono text-xs">
              {attached.record.gates.map((gate, index) => {
                const outcome = OUTCOME[gate.outcome] ?? { label: gate.outcome, className: 'text-muted-foreground' };
                return (
                  <li key={`${gate.stage}-${index}`} className="grid min-w-0 gap-0.5">
                    <span className="flex min-w-0 flex-wrap gap-x-2">
                      <span className={outcome.className}>{outcome.label}</span>
                      <span className="text-foreground">{gate.title ?? gate.stage}</span>
                      {gate.execution?.exitCode != null ? <span className="text-muted-foreground">exit {gate.execution.exitCode}</span> : null}
                      {gate.execution ? <span className="text-muted-foreground">{(gate.execution.durationMs / 1000).toFixed(1)} s</span> : null}
                    </span>
                    {gate.command ? <span className="break-all text-muted-foreground">$ {gate.command}</span> : null}
                    {gate.reason ? <span className="break-words text-muted-foreground">{gate.reason}</span> : null}
                  </li>
                );
              })}
            </ol>
            <p className="text-xs text-muted-foreground">Full command output is shown once when a run finishes and is not stored, so only this summary is available here.</p>
          </>
        ) : (
          <p className="text-muted-foreground">
            {run?.state === 'unavailable' ? 'The attached run is unavailable or has changed since it was attached. ' : 'No run is attached to this task, so there is no recorded output. '}
            Approve and run the declared checks in <ViewLink view="review">Review</ViewLink>.
          </p>
        )}
      </div>
    </details>
  );
}

export interface ReviewFacts {
  changed: number | null;
  baselineAt: string | null;
  run: AttachedRunRead | null;
  blockers: number | null;
  findings: number;
  handoffReady: boolean;
}

function Row({ term, tone, children }: { term: string; tone?: 'ok' | 'warn' | 'bad' | undefined; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-3 px-3 py-2">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className={cn('min-w-0 break-words', tone === 'ok' && 'text-success', tone === 'warn' && 'text-warning', tone === 'bad' && 'text-destructive')}>{children}</dd>
    </div>
  );
}

/** The Review view's first lines: where the task stands, each fact from a record. */
export function ReviewSummary({ facts }: { facts: ReviewFacts }) {
  const attached = facts.run?.state === 'attached' ? facts.run.run : null;
  const status = attached?.record.finalStatus;
  return (
    <section aria-labelledby="review-summary-heading" className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="review-summary-heading" className="text-sm font-semibold">Where this task stands</h2>
        <span className="text-xs text-muted-foreground">From Git, the attached run and your records · nothing here ran just now</span>
      </div>
      <dl className="divide-y rounded-lg border text-sm">
        <Row term="Changes">
          {facts.changed === null ? 'Unavailable: the project folder is not a readable Git repository.' : `${facts.changed} changed file${facts.changed === 1 ? '' : 's'}`}
          {facts.changed !== null ? (facts.baselineAt ? ` since the baseline of ${formatWhen(facts.baselineAt)}` : ' · no baseline, so some may predate this task') : ''}
        </Row>
        <Row term="Checks" tone={!attached ? undefined : status === 'fail' ? 'bad' : !attached.current || status !== 'pass' ? 'warn' : 'ok'}>
          {attached
            ? `${status === 'pass' ? 'Passed' : status === 'fail' ? 'Failed' : 'Incomplete'} · ${FRESHNESS[attached.freshness] ?? attached.freshness}`
            : facts.run?.state === 'unavailable' ? 'The attached run is unavailable.' : 'No recorded run. Every gate is unrun until one is recorded.'}
        </Row>
        <Row term="Acceptance" tone={facts.blockers ? 'warn' : facts.blockers === 0 ? 'ok' : undefined}>
          {facts.blockers === null ? 'Unavailable' : facts.blockers === 0 ? 'No blockers' : `${facts.blockers} blocker${facts.blockers === 1 ? '' : 's'}`}
          {facts.findings ? ` · ${facts.findings} open finding${facts.findings === 1 ? '' : 's'}` : ''}
        </Row>
        <Row term="Handoff" tone={facts.handoffReady ? 'ok' : undefined}>
          {facts.handoffReady ? 'Ready to prepare' : 'Not yet: accept the review first'}
        </Row>
      </dl>
    </section>
  );
}
