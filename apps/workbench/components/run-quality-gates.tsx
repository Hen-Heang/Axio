'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError } from '@/components/fields';
import { announceReviewChange } from '@/components/review-findings';
import { send } from '@/lib/client/api';

interface PlanGate { stage: string; title: string; readiness: string; command: string | null; source: string | null }
interface Plan { root: string; digest: string; timeoutSeconds: number; gates: PlanGate[] }
interface RunReply {
  runId: string;
  finalStatus: string;
  fingerprint: string | null;
  output: Array<{ stage: string; title: string; outcome: string; tail: string }>;
}

const READINESS: Record<string, string> = { ready: 'Will run', unavailable: 'Unavailable: no command', manual: 'Manual review' };

/**
 * Shows the exact commands, asks once, then runs them. The request carries the
 * digest of the plan on screen, so the server refuses if the declaration changed in
 * between. Output tails are shown here once and not stored.
 */
export function RunQualityGates({ taskId, plan }: { taskId: string; plan: Plan }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<RunReply | null>(null);
  const runnable = plan.gates.filter(gate => gate.readiness === 'ready');

  async function run() {
    setRunning(true);
    setError(null);
    setReply(null);
    const result = await send<RunReply>('POST', `/api/tasks/${encodeURIComponent(taskId)}/quality`, { approvedDigest: plan.digest });
    setRunning(false);
    setConfirming(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setReply(result.data);
    announceReviewChange();
    router.refresh();
  }

  return (
    <div className="grid gap-3">
      <ul aria-label="Quality gates" className="divide-y rounded-lg border">
        {plan.gates.map(gate => (
          <li key={gate.stage} className="grid gap-1 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span>{gate.title}</span>
              <span className="text-xs text-muted-foreground">{READINESS[gate.readiness] ?? gate.readiness}</span>
            </div>
            {gate.command ? <code className="break-all text-xs">{gate.command} <span className="text-muted-foreground">({gate.source})</span></code> : null}
          </li>
        ))}
      </ul>
      <p className="break-all text-xs text-muted-foreground">Working directory: {plan.root}</p>

      {runnable.length === 0 ? (
        <p className="text-sm text-muted-foreground">No gate has a command, so there is nothing to run.</p>
      ) : confirming ? (
        <div role="group" aria-labelledby="confirm-run-heading" className="grid gap-2 rounded-lg border p-3">
          <p id="confirm-run-heading" className="text-sm font-medium">Run {runnable.length} command{runnable.length === 1 ? '' : 's'} in this project as you?</p>
          <p className="text-xs text-muted-foreground">
            Each stops after {plan.timeoutSeconds} s, and later gates are skipped once one fails. The commands get your environment without API keys or Axio&rsquo;s token. A run record is written to the project&rsquo;s <code>.ax/runs/</code>. Nothing is committed.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void run()} disabled={running}>{running ? 'Running…' : 'Run now'}</Button>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)} disabled={running}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div>
          <Button type="button" variant="outline" onClick={() => { setConfirming(true); setError(null); }}>Run quality gates&hellip;</Button>
        </div>
      )}

      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {running ? 'Running quality gates. This can take a few minutes; keep this page open to see the output.' : ''}
        {reply ? `Recorded ${reply.runId}: ${reply.finalStatus}.${reply.fingerprint ? '' : ' A gate changed the working tree (or Git could not be read), so this run does not verify a tree.'}` : ''}
      </p>
      <FormError message={error} />

      {reply?.output.some(gate => gate.tail) ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Output of this run (not stored)</summary>
          <div className="mt-2 grid gap-2">
            {reply.output.filter(gate => gate.tail).map(gate => (
              <section key={gate.stage} aria-label={`${gate.title} output`} className="grid gap-1">
                <h4 className="text-xs font-semibold">{gate.title} · {gate.outcome}</h4>
                <pre className="max-h-64 max-w-full overflow-auto rounded-md border bg-muted/40 p-2 text-xs whitespace-pre-wrap break-all">{gate.tail}</pre>
              </section>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
