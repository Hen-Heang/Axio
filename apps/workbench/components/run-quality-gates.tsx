'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play, RotateCw, Sparkles } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { FormError } from '@/components/fields';
import { announceReviewChange } from '@/components/review-findings';
import { send } from '@/lib/client/api';
import { askAssistant } from '@/lib/client/ask-assistant';
import { goToView } from '@/lib/client/workspace-view';
import { checkFixRequest, checkState, type CheckLatest, type CheckOutput } from '@/lib/project-checks';
import { formatElapsed } from '@/lib/format';

interface PlanGate { stage: string; title: string; readiness: string; command: string | null; source: string | null }
interface Plan { root: string; digest: string; timeoutSeconds: number; gates: PlanGate[] }
interface RunReply {
  runId: string;
  finalStatus: string;
  fingerprint: string | null;
  output: CheckOutput[];
  context: { root: string; branch: string | null; commit: string | null; clean: boolean | null; startedAt: string; finishedAt: string; only: string | null };
}

const READINESS: Record<string, string> = { unavailable: 'No command declared', manual: 'Manual review' };
const TONE: Record<string, string> = {
  neutral: 'text-muted-foreground',
  running: 'text-status-running',
  success: 'text-status-success',
  danger: 'text-status-error',
  warning: 'text-warning',
};

/**
 * The project's checks, each with its own Run, and Run all. A click runs the command the
 * row shows, resolved again on the server from the plan whose digest the request carries,
 * so a changed declaration is refused rather than run. A run of one check records the
 * others as unrun: one passing check never verifies the task. Output is shown here once
 * and not stored; the run record keeps outcome, exit code and duration.
 */
export function RunQualityGates({ taskId, plan, latest }: { taskId: string; plan: Plan; latest: CheckLatest | null }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<RunReply | null>(null);
  const runnable = plan.gates.filter(gate => gate.readiness === 'ready');

  async function run(stage: string | null) {
    setRunning(stage ?? 'all');
    setError(null);
    const result = await send<RunReply>('POST', `/api/tasks/${encodeURIComponent(taskId)}/quality`, stage ? { approvedDigest: plan.digest, stage } : { approvedDigest: plan.digest });
    setRunning(null);
    setConfirming(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setReply(result.data);
    announceReviewChange();
    router.refresh();
  }

  function askToFix(output: CheckOutput) {
    askAssistant(checkFixRequest(output, reply?.context ?? null));
    goToView('agent');
  }

  return (
    <div className="grid gap-3">
      <ul aria-label="Project checks" className="divide-y rounded-lg border">
        {plan.gates.map(gate => {
          const output = reply?.output.find(item => item.stage === gate.stage && item.reason !== 'not-selected') ?? null;
          const state = checkState(gate.stage, { running, output, latest });
          const ready = gate.readiness === 'ready';
          const busy = running !== null;
          return (
            <li key={gate.stage} className="grid gap-1.5 px-3 py-2.5 text-sm" data-check={gate.stage}>
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 font-medium">{gate.title}</span>
                <span className={cn('text-xs', TONE[state.tone])} data-testid={`check-state-${gate.stage}`}>
                  {ready ? state.label : READINESS[gate.readiness] ?? gate.readiness}
                  {running === gate.stage || running === 'all' ? <Elapsed /> : null}
                </span>
                {ready ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7"
                    disabled={busy}
                    onClick={() => void run(gate.stage)}
                    aria-label={`${state.ran ? 'Run again' : 'Run'}: ${gate.title}`}
                  >
                    {state.ran ? <RotateCw aria-hidden /> : <Play aria-hidden />}
                    {state.ran ? 'Run again' : 'Run'}
                  </Button>
                ) : null}
              </div>
              {gate.command ? <code className="break-all text-xs text-muted-foreground">{gate.command}</code> : null}
              {state.facts ? <p className="text-xs text-muted-foreground">{state.facts}</p> : null}
              {output && output.durationMs !== null && (output.tail || output.outcome !== 'passed') ? (
                <details className="text-xs" open={output.outcome !== 'passed'}>
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Output (shown once, not stored)</summary>
                  <pre aria-label={`${gate.title} output`} className="mt-1.5 max-h-72 max-w-full overflow-auto rounded-md border bg-muted/40 p-2 whitespace-pre-wrap break-all">{output.tail || 'No output.'}</pre>
                </details>
              ) : null}
              {output && ['failed', 'timed-out', 'execution-error'].includes(output.outcome) ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => askToFix(output)}>
                    <Sparkles aria-hidden />Ask AI to fix
                  </Button>
                  <span className="text-xs text-muted-foreground">Puts the failure in the composer; nothing is sent or changed until you do.</span>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="break-all text-xs text-muted-foreground">
        Working directory: <span className="font-mono">{plan.root}</span>
        {reply ? ` · ${reply.context.branch ? `branch ${reply.context.branch}` : 'no branch'}${reply.context.commit ? ` at ${reply.context.commit.slice(0, 12)}` : ''} · ${reply.context.clean === null ? 'tree state unknown' : reply.context.clean ? 'clean tree' : 'uncommitted changes'}` : ''}
      </p>

      {runnable.length === 0 ? (
        <p className="text-sm text-muted-foreground">No check has a command, so there is nothing to run.</p>
      ) : confirming ? (
        <div role="group" aria-labelledby="confirm-run-heading" className="grid gap-2 rounded-lg border p-3">
          <p id="confirm-run-heading" className="text-sm font-medium">Run {runnable.length} command{runnable.length === 1 ? '' : 's'} in this project as you?</p>
          <p className="text-xs text-muted-foreground">
            Each stops after {plan.timeoutSeconds} s, and later checks are skipped once one fails. The commands get your environment without API keys or Axio&rsquo;s token. A run record is written to the project&rsquo;s <code>.ax/runs/</code>. Nothing is committed.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void run(null)} disabled={running !== null}>{running === 'all' ? 'Running…' : 'Run now'}</Button>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)} disabled={running !== null}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={running !== null} onClick={() => { setConfirming(true); setError(null); }}>Run all project checks&hellip;</Button>
          <span className="text-xs text-muted-foreground">One check runs only its own command and records the others as not run. Acceptance needs every required check.</span>
        </div>
      )}

      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {running ? `Running ${running === 'all' ? 'the project checks' : plan.gates.find(gate => gate.stage === running)?.title ?? running}. Keep this page open to see the output.` : ''}
        {!running && reply ? `Recorded ${reply.runId}.${reply.fingerprint ? '' : ' A check changed the working tree (or Git could not be read), so this run does not verify a tree.'}` : ''}
      </p>
      <FormError message={error} />
    </div>
  );
}

/** Time since the run started (this mark appears when it does), ticking once a second. */
function Elapsed() {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="tabular-nums"> · {formatElapsed(now - since)}</span>;
}

