import Link from 'next/link';
import type { ReactNode } from 'react';
import type { AcceptanceCriterion, WorkRecord } from '@/lib/work/types';
import { ISSUE_PROGRESS_LABEL, type WorkIssue } from '@/lib/work/issues';
import { VERIFY_LABEL, type VerifyState } from '@/lib/work/verification';
import { RequirementText } from './requirement-text';
import { StateMark } from './trd-verify';
import { ReconcileNotice } from './reconcile-notice';
import type { Reconciled } from '@/lib/work/reconcile';

/**
 * The TRD task's details drawer, in three parts:
 * - Task: the current issue, a short requirement and the one next step.
 * - Checks: the related criteria, their verification and what is left.
 * - Details (on the page): project and branch, technical context, source, lifecycle, record.
 * Long text (the whole requirement, every criterion) is collapsed by default.
 */

export interface DrawerCriterion { criterion: AcceptanceCriterion; state: VerifyState; verified: boolean }

/** One next step for the task, from the evidence, never from an assistant's claim. */
export function taskNextStep(related: readonly DrawerCriterion[], issue: WorkIssue | null): { label: string; detail: string } {
  const remaining = related.filter(entry => !entry.verified);
  const first = (state: VerifyState) => remaining.find(entry => entry.state === state);
  const pick = first('needs-reverify') ?? first('failed') ?? first('blocked') ?? remaining[0];
  if (!related.length) return { label: 'Read the requirement', detail: 'No acceptance criteria are loaded for this TRD.' };
  if (!pick) return issue ? { label: 'Move to the next issue', detail: `Every criterion of “${issue.title}” is verified.` } : { label: 'Prepare the review summary', detail: 'Every criterion is verified with current evidence.' };
  const verb = pick.state === 'needs-reverify' ? 'Verify again' : pick.state === 'failed' ? 'Fix and verify' : pick.state === 'blocked' ? 'Resolve the blocker for' : 'Implement and verify';
  return { label: `${verb} ${pick.criterion.id}`, detail: pick.criterion.expected ?? pick.criterion.text };
}

function Collapsed({ summary, children, testId }: { summary: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <details className="group rounded-md border px-3 py-2" data-testid={testId}>
      <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">{summary}</summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}

export function TrdTaskPanel({ trd, officialStatus, issue, related, all, verifyHref, trdHref, reconciled = null }: {
  trd: WorkRecord;
  officialStatus: string | null;
  issue: WorkIssue | null;
  /** The current issue's criteria, else every criterion. */
  related: DrawerCriterion[];
  all: readonly AcceptanceCriterion[];
  verifyHref: string;
  trdHref: string;
  /** Completed in WE-ADP or archived: shown instead of a step to implement (lib/work/reconcile.ts). */
  reconciled?: Reconciled | null;
}) {
  const next = taskNextStep(related, issue);
  const verified = related.filter(entry => entry.verified).length;
  return (
    <div className="grid gap-4" data-testid="drawer-task">
      <section aria-label="Current work" className="grid gap-1.5">
        <p className="text-xs text-muted-foreground"><span className="font-mono">{trd.externalId}</span>{officialStatus ? <span title="Official status in WE-ADP. Axio never changes it."> · {officialStatus}</span> : null}</p>
        {issue ? (
          <>
            <h3 className="text-ko text-sm font-semibold">Issue: {issue.title}</h3>
            <p className="text-xs text-muted-foreground">{ISSUE_PROGRESS_LABEL[issue.progress]} · {verified} of {related.length} criteria verified · change it under Issues below</p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">{verified} of {related.length} criteria verified. Group them into issues below to work one piece at a time.</p>
        )}
      </section>
      {reconciled ? (
        <ReconcileNotice recordKey={trd.key} state={reconciled} reviewEvidence={`${trdHref}?view=verify`} continueHref={verifyHref} compact />
      ) : (
        <section aria-label="Next step" className="grid gap-1 rounded-md border border-primary/40 bg-primary/5 px-3 py-2" data-testid="drawer-next">
          <p className="text-sm font-medium">Next: {next.label}</p>
          <p className="text-ko line-clamp-3 text-body-sm leading-relaxed text-muted-foreground">{next.detail}</p>
          <Link href={verifyHref} className="justify-self-start text-xs underline underline-offset-2">Open Verify</Link>
        </section>
      )}
      <Collapsed summary="Requirement" testId="drawer-requirement">
        {trd.remote?.description ? <RequirementText text={trd.remote.description} /> : <p className="text-sm text-muted-foreground">No requirement text was loaded.</p>}
      </Collapsed>
      {all.length ? (
        <Collapsed summary={`All acceptance criteria (${all.length})`}>
          <ul className="grid divide-y divide-border/60">
            {all.map(criterion => <li key={criterion.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2 py-2"><span className="pt-0.5 font-mono text-meta text-muted-foreground">{criterion.id}</span><span className="text-read">{criterion.expected ?? criterion.text}</span></li>)}
          </ul>
        </Collapsed>
      ) : null}
    </div>
  );
}

export function TrdChecksPanel({ related, issue, verifyHref, children }: { related: DrawerCriterion[]; issue: WorkIssue | null; verifyHref: string; children?: ReactNode }) {
  const remaining = related.filter(entry => !entry.verified);
  return (
    <div className="grid gap-5" data-testid="drawer-checks">
      <section aria-label="Related criteria" className="grid gap-2">
        <h3 className="text-sm font-semibold">{issue ? `Criteria of “${issue.title}”` : 'Acceptance criteria'} <span className="font-normal text-muted-foreground tabular-nums">· {remaining.length} left</span></h3>
        <ul className="divide-y divide-border/60 text-sm">
          {related.map(({ criterion, state }) => (
            <li key={criterion.id} className="grid grid-cols-[auto_3.5rem_minmax(0,1fr)] items-start gap-2 py-1.5">
              <StateMark state={state} className="mt-0.5" />
              <span className="font-mono text-xs text-muted-foreground">{criterion.id}</span>
              <span className="text-read min-w-0"><span className="line-clamp-2">{criterion.expected ?? criterion.text}</span><span className="text-xs text-muted-foreground">{VERIFY_LABEL[state]}</span></span>
            </li>
          ))}
        </ul>
        <Link href={verifyHref} className="justify-self-start text-xs underline underline-offset-2">Record evidence in Verify</Link>
        <p className="text-xs text-muted-foreground">A criterion counts as verified only with tool-observed or human-confirmed evidence. An AI reply never verifies one.</p>
      </section>
      {children}
    </div>
  );
}
