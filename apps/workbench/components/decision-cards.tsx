'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Undo2 } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { FormError } from '@/components/fields';
import { send } from '@/lib/client/api';
import { openInspectorTab } from '@/lib/client/inspector';
import type { DecisionCard, ScopeFacts } from '@/lib/decision-cards';
import { formatWhen } from '@/lib/format';

/*
 * The decisions a task is waiting on, as cards in the conversation. Every action here
 * goes through the control that already enforces it: the plan card moves the
 * lifecycle through the task route (which refuses a move the lifecycle does not
 * allow); the implementation card opens the start form, whose approval the session
 * route records; verification and acceptance open the Verify view, where the run
 * and the decision are made. A card never records a decision by itself.
 */

const openEvidence = () => openInspectorTab('evidence');

function Card({
  title, state, tone, children, actions,
}: { title: string; state: string; tone: 'waiting' | 'done' | 'warning'; children: ReactNode; actions?: ReactNode }) {
  const id = `decision-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="grid gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={id} className="text-sm font-semibold">{title}</h3>
        <span
          className={cn(
            'rounded-full border px-2 py-0.5 text-xs',
            tone === 'waiting' && 'border-primary/40 text-primary',
            tone === 'done' && 'text-muted-foreground',
            tone === 'warning' && 'border-destructive/40 text-destructive',
          )}
        >
          {state}
        </span>
      </div>
      <div className="grid gap-2 text-sm">{children}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </section>
  );
}

function Scope({ scope }: { scope: ScopeFacts }) {
  return (
    <p className="text-xs text-muted-foreground">
      {scope.projectName} · {scope.taskTitle} · {scope.checks === 0 ? 'no acceptance checks' : `${scope.checks} acceptance ${scope.checks === 1 ? 'check' : 'checks'}`}
    </p>
  );
}

function Risks({ risks }: { risks: string[] }) {
  if (risks.length === 0) return null;
  return (
    <div className="grid gap-1">
      <p className="text-xs font-medium text-muted-foreground">Before you decide</p>
      <ul className="grid list-disc gap-1 pl-5 text-sm">{risks.map(risk => <li key={risk}>{risk}</li>)}</ul>
    </div>
  );
}

function PlanApproval({ card, taskId }: { card: Extract<DecisionCard, { kind: 'plan-approval' }>; taskId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // One move at a time, each through the task route, which refuses a move the
  // lifecycle does not allow. A refusal stops the walk where it is, and says so.
  async function move(phase: string, via: readonly { id: string; title: string }[] = []) {
    setBusy(phase);
    setError(null);
    for (const step of [...via, { id: phase, title: phase }]) {
      const result = await send('PATCH', `/api/tasks/${taskId}`, { phase: step.id });
      if (!result.ok) {
        setBusy(null);
        setError(result.error);
        router.refresh();
        return;
      }
    }
    setBusy(null);
    router.refresh();
  }

  return (
    <Card
      title="Approve the plan"
      state="Waiting for you"
      tone="waiting"
      actions={(
        <>
          <Button type="button" onClick={() => void move(card.forward.id, card.via)} disabled={busy !== null}>
            {busy === card.forward.id ? 'Approving…' : <>Approve plan <ArrowRight aria-hidden /></>}
          </Button>
          {card.back ? (
            <Button type="button" variant="outline" onClick={() => void move(card.back!.id)} disabled={busy !== null}>
              <Undo2 aria-hidden /> {busy === card.back.id ? 'Moving…' : `Return to ${card.back.title}`}
            </Button>
          ) : null}
          <span className="text-xs text-muted-foreground">Or keep planning in the conversation.</span>
        </>
      )}
    >
      <Scope scope={card.scope} />
      {card.via.length ? (
        <p>Approving moves the task through {card.via.map(step => step.title).join(', then ')}, and on to {card.forward.title}, where an implementation session can start. Axio records each phase; it keeps no separate approval record yet.</p>
      ) : (
        <p>Approving moves the task from Plan to {card.forward.title}, where an implementation session can start. Axio records the new phase; it keeps no separate approval record yet.</p>
      )}
      {card.claims ? (
        <div className="grid gap-1 rounded-md border border-dashed p-3">
          <p className="text-xs font-medium text-muted-foreground">The assistant’s plan, as it described it · unverified</p>
          <p>{card.claims.goal}</p>
          {card.claims.nextSteps.length ? <ol className="grid list-decimal gap-0.5 pl-5">{card.claims.nextSteps.map(step => <li key={step}>{step}</li>)}</ol> : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No structured result has been recorded yet, so the plan exists only in the conversation above.</p>
      )}
      <Risks risks={card.risks} />
      <FormError message={error} />
    </Card>
  );
}

function Implementation({ card, onSetUp }: { card: Extract<DecisionCard, { kind: 'implementation' }>; onSetUp: () => void }) {
  if (card.status === 'approved') {
    return (
      <Card title="Changes approved" state={card.approvedAt ? `Approved ${formatWhen(card.approvedAt)}` : 'Approved'} tone={card.baselineRecorded ? 'done' : 'warning'}>
        <Scope scope={card.scope} />
        <p>
          You approved changes to this project for this task.{' '}
          {card.baselineRecorded ? 'The working tree was recorded at that moment; Changes compares against it.' : 'No working-tree baseline was recorded.'}
        </p>
        <Risks risks={card.risks} />
      </Card>
    );
  }
  return (
    <Card
      title="Approve changes for this task"
      state="Waiting for you"
      tone="waiting"
      actions={<Button type="button" onClick={onSetUp}>Set up the implementation session</Button>}
    >
      <Scope scope={card.scope} />
      <p>The plan is approved. An implementation session runs the prompt in your own Claude Code or IDE, which asks before each edit; you approve it in the session form, and Axio records your approval and the working tree. In Personal mode, Build with Claude Code then opens your Claude Code in a terminal here.</p>
      <Risks risks={card.risks} />
    </Card>
  );
}

const RUN_STATE = {
  'not-run': { text: 'No quality run yet', tone: 'waiting' },
  current: { text: 'Latest run matches the working tree', tone: 'done' },
  stale: { text: 'Latest run is out of date', tone: 'warning' },
  unreadable: { text: 'The attached run cannot be read', tone: 'warning' },
} as const;

function Verification({ card }: { card: Extract<DecisionCard, { kind: 'verification' }> }) {
  const state = RUN_STATE[card.status];
  return (
    <Card
      title="Run the project checks"
      state={state.text}
      tone={state.tone}
      actions={<Button type="button" variant={card.status === 'current' ? 'outline' : 'default'} onClick={openEvidence}>Open Verify</Button>}
    >
      <Scope scope={card.scope} />
      <p>Verification runs the gates the project declares and links each acceptance check to the gate that decides it. You authorise each run in Verify; nothing runs from here.</p>
      <Risks risks={card.risks} />
    </Card>
  );
}

function Acceptance({ card }: { card: Extract<DecisionCard, { kind: 'acceptance' }> }) {
  const decided = card.status !== 'awaiting';
  const state = card.status === 'accepted'
    ? `Accepted ${card.decidedAt ? formatWhen(card.decidedAt) : ''}`.trim()
    : card.status === 'changes-requested' ? 'Changes requested' : card.blockers.length ? 'Blocked' : 'Waiting for you';
  return (
    <Card
      title="Accept the change"
      state={state}
      tone={card.status === 'accepted' ? 'done' : card.blockers.length || card.status === 'changes-requested' ? 'warning' : 'waiting'}
      actions={<Button type="button" variant={decided ? 'outline' : 'default'} onClick={openEvidence}>Open Verify</Button>}
    >
      <Scope scope={card.scope} />
      {card.status === 'accepted' ? (
        <p>{card.verifiedByEvidence ? 'Every acceptance check was verified by a recorded quality run.' : 'At least one check rests on your own record rather than a run.'}</p>
      ) : card.status === 'changes-requested' ? (
        <p>You asked for changes{card.note ? `: ${card.note}` : '.'}</p>
      ) : (
        <p>Accepting records your decision with the current run and working tree. It marks the task done; it does not commit, push or open a pull request.</p>
      )}
      {!decided && card.blockers.length ? (
        <div className="grid gap-1">
          <p className="text-xs font-medium text-muted-foreground">It cannot be accepted yet</p>
          <ul aria-label="Why it cannot be accepted yet" className="grid list-disc gap-1 pl-5">{card.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
        </div>
      ) : null}
    </Card>
  );
}

export function DecisionCards({ cards, taskId, onSetUpImplementation }: { cards: DecisionCard[]; taskId: string; onSetUpImplementation: () => void }) {
  if (cards.length === 0) return null;
  return (
    <div className="grid gap-3" aria-label="Decisions" role="group">
      {cards.map(card => {
        switch (card.kind) {
          case 'plan-approval': return <PlanApproval key={card.kind} card={card} taskId={taskId} />;
          case 'implementation': return <Implementation key={card.kind} card={card} onSetUp={onSetUpImplementation} />;
          case 'verification': return <Verification key={card.kind} card={card} />;
          case 'acceptance': return <Acceptance key={card.kind} card={card} />;
        }
      })}
    </div>
  );
}
