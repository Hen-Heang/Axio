'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AcceptanceEvaluation, CheckVerdict, TaskReviewRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { AddFinding, announceReviewChange, FindingList, REVIEW_CHANGED } from '@/components/review-findings';
import { get, send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';

interface ReviewReply {
  review: TaskReviewRecord;
  acceptance: AcceptanceEvaluation;
  runState: 'none' | 'unavailable' | 'attached';
}

const VERDICT: Record<CheckVerdict, { label: string; className: string }> = {
  passed: { label: 'Passed', className: 'text-success' },
  failed: { label: 'Failed', className: 'text-destructive' },
  unavailable: { label: 'Unavailable', className: 'text-warning' },
  unrun: { label: 'Unrun', className: 'text-muted-foreground' },
  stale: { label: 'Stale evidence', className: 'text-warning' },
};

/**
 * Review and acceptance. Each check either takes its verdict from a quality gate of
 * the attached run, or keeps the state you recorded, and says which. Accepting is
 * decided on the server from the evidence as it is at that moment.
 */
export function TaskAcceptance({ taskId, gates }: { taskId: string; gates: Array<{ stage: string; title: string }> }) {
  const router = useRouter();
  const [state, setState] = useState<ReviewReply | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(() => get<ReviewReply>(`/api/tasks/${encodeURIComponent(taskId)}/review`), [taskId]);

  useEffect(() => {
    let current = true;
    const apply = (result: Awaited<ReturnType<typeof load>>) => {
      if (!current) return;
      if (result.ok) {
        setState(result.data);
        setLoadError(null);
      } else {
        setLoadError(result.error);
      }
    };
    void load().then(apply);
    const changed = () => { void load().then(apply); };
    window.addEventListener(REVIEW_CHANGED, changed);
    return () => {
      current = false;
      window.removeEventListener(REVIEW_CHANGED, changed);
    };
  }, [load]);

  async function post(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const result = await send('POST', `/api/tasks/${encodeURIComponent(taskId)}/review`, body);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    announceReviewChange();
    return true;
  }

  async function decide(outcome: 'accepted' | 'changes-requested') {
    if (await post({ action: 'decision', outcome, ...(outcome === 'changes-requested' ? { note } : {}) })) {
      setRequesting(false);
      setNote('');
      router.refresh();
    }
  }

  const gateTitle = (stage: string | null) => gates.find(gate => gate.stage === stage)?.title ?? stage;

  return (
    <section aria-labelledby="task-review-heading" className="grid min-w-0 gap-4 border-t pt-6">
      <div>
        <h2 id="task-review-heading" className="text-sm font-semibold">Review and acceptance</h2>
        <p className="mt-1 text-xs text-muted-foreground">Link a check to a quality gate to let a recorded run decide it. A check you record yourself stays labelled as yours and never counts as verified.</p>
      </div>
      {loadError ? <p role="alert" className="text-sm text-destructive">{loadError}</p> : null}
      {!state && !loadError ? <p role="status" className="text-sm text-muted-foreground">Reading the review&hellip;</p> : null}

      {state ? (
        <>
          {state.acceptance.checks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No acceptance checks yet. Add them with Edit task, or take them from a session result.</p>
          ) : (
            <ul aria-label="Acceptance checks" className="divide-y rounded-lg border">
              {state.acceptance.checks.map(item => (
                <li key={item.checkId} className="grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] sm:items-center">
                  <div className="grid min-w-0 gap-0.5">
                    <span className="text-sm break-words">{item.text}</span>
                    <span className="text-xs">
                      <span className={VERDICT[item.verdict].className}>{VERDICT[item.verdict].label}</span>
                      <span className="text-muted-foreground"> · {item.source === 'evidence' ? `by gate ${gateTitle(item.stage)}` : 'recorded by you, no run evidence'}</span>
                    </span>
                  </div>
                  <div className="grid gap-1.5">
                    <label htmlFor={`evidence-${item.checkId}`} className="text-xs font-medium">Evidence<span className="sr-only"> for {item.text}</span></label>
                    <Select
                      id={`evidence-${item.checkId}`}
                      value={item.stage ?? ''}
                      disabled={busy}
                      onChange={event => void post({ action: 'evidence', checkId: item.checkId, stage: event.target.value || null })}
                    >
                      <option value="">Recorded by me</option>
                      {gates.map(gate => <option key={gate.stage} value={gate.stage}>Gate: {gate.title}</option>)}
                    </Select>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-2">
            <h3 className="text-xs font-semibold text-muted-foreground">Findings</h3>
            {state.review.findings.length === 0 ? <p className="text-sm text-muted-foreground">No findings. Add one here, or on a file in Changes.</p> : null}
            <FindingList taskId={taskId} findings={state.review.findings} />
            <AddFinding taskId={taskId} path={null} />
          </div>

          <div className="grid gap-3 rounded-lg border p-3">
            <h3 className="text-sm font-semibold">Decision</h3>
            {state.review.decision ? (
              <p className="text-sm">
                {state.review.decision.outcome === 'accepted' ? 'Accepted' : 'Changes requested'} on {formatWhen(state.review.decision.decidedAt)}
                {state.review.decision.outcome === 'accepted'
                  ? state.review.decision.verifiedByEvidence ? ' · every check verified by a recorded run' : ' · some checks rest on your own record'
                  : ''}
                {state.review.decision.note ? <span className="block text-muted-foreground whitespace-pre-wrap">{state.review.decision.note}</span> : null}
              </p>
            ) : <p className="text-sm text-muted-foreground">Not reviewed yet.</p>}

            {state.acceptance.blockers.length ? (
              <ul aria-label="Why it cannot be accepted yet" className="grid gap-1 text-sm">
                {state.acceptance.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {state.acceptance.verifiedByEvidence ? 'Every check passed in a current recorded run.' : 'Every check passed, but at least one rests on your own record rather than a run.'}
              </p>
            )}

            {requesting ? (
              <div className="grid gap-2">
                <Field label="What needs to change" htmlFor="review-note">
                  <TextArea id="review-note" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} className="min-h-20" />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void decide('changes-requested')} disabled={busy || note.trim() === ''}>Request changes</Button>
                  <Button type="button" variant="ghost" onClick={() => setRequesting(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void decide('accepted')} disabled={busy || state.acceptance.blockers.length > 0}>Accept</Button>
                <Button type="button" variant="outline" onClick={() => setRequesting(true)} disabled={busy}>Request changes&hellip;</Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Accepting marks the task done. It does not commit, push or open a pull request.</p>
          </div>
          <FormError message={error} />
        </>
      ) : null}
    </section>
  );
}
