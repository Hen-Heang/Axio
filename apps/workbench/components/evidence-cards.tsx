'use client';

import { useId, type ReactNode } from 'react';
import { Bot, Eye, UserRound } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { openInspectorTab } from '@/lib/client/inspector';
import type { CheckVerdict, EvidenceCard, EvidenceOrigin, GateOutcome } from '@/lib/evidence-cards';
import { formatWhen } from '@/lib/format';

/*
 * The task's evidence as cards in the conversation. Each card says what kind of
 * evidence it is (observed by Axio, reported by the assistant, or recorded by you)
 * and where it came from. The cards only read; their buttons open the panel where the
 * record lives.
 */

const ORIGIN: Record<EvidenceOrigin, { label: string; icon: typeof Eye; className: string }> = {
  observed: { label: 'Observed by Axio', icon: Eye, className: 'text-foreground' },
  assistant: { label: 'Reported by the assistant · unverified', icon: Bot, className: 'border-dashed text-muted-foreground' },
  human: { label: 'Recorded by you', icon: UserRound, className: 'text-foreground' },
};

const GATE: Record<GateOutcome, { label: string; className: string }> = {
  passed: { label: 'Passed', className: 'text-success' },
  failed: { label: 'Failed', className: 'text-destructive' },
  'timed-out': { label: 'Timed out', className: 'text-destructive' },
  'execution-error': { label: 'Could not run', className: 'text-destructive' },
  unavailable: { label: 'Unavailable', className: 'text-warning' },
  unrun: { label: 'Not run', className: 'text-muted-foreground' },
};

const VERDICT: Record<CheckVerdict, { label: string; className: string }> = {
  passed: { label: 'Passed', className: 'text-success' },
  failed: { label: 'Failed', className: 'text-destructive' },
  unavailable: { label: 'Unavailable', className: 'text-warning' },
  unrun: { label: 'Not run', className: 'text-muted-foreground' },
  stale: { label: 'Stale evidence', className: 'text-warning' },
};

const KIND_LABEL: Record<string, string> = {
  modified: 'modified', added: 'added', deleted: 'deleted', untracked: 'untracked', conflicted: 'conflicted', 'type-changed': 'type changed',
};

function Origin({ origin }: { origin: EvidenceOrigin }) {
  const { label, icon: Icon, className } = ORIGIN[origin];
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs', className)}>
      <Icon className="size-3" aria-hidden />
      {label}
    </span>
  );
}

function Card({ title, origin, source, at, children, action }: {
  title: string; origin: EvidenceOrigin; source: string; at?: string | null; children: ReactNode; action?: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('grid min-w-0 gap-2 rounded-lg border bg-card p-3', origin === 'assistant' && 'border-dashed bg-transparent')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id={id} className="text-sm font-semibold">{title}</h4>
        <Origin origin={origin} />
      </div>
      <div className="grid min-w-0 gap-2 text-sm">{children}</div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-xs break-words text-muted-foreground">
          Source: {source}{at ? ` · ${formatWhen(at)}` : ''}
        </p>
        {action}
      </div>
    </section>
  );
}

function Open({ tab, children }: { tab: 'changes' | 'evidence' | 'handoff'; children: ReactNode }) {
  return <Button type="button" variant="outline" size="sm" onClick={() => openInspectorTab(tab)}>{children}</Button>;
}

function List({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="grid gap-0.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <ul className="grid list-disc gap-0.5 pl-5">{items.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul>
    </div>
  );
}

function render(card: EvidenceCard) {
  switch (card.kind) {
    case 'changes': {
      const summary = Object.entries(card.byKind).map(([kind, count]) => `${count} ${KIND_LABEL[kind] ?? kind}`).join(', ');
      return (
        <Card key={card.kind} title="Changed files" origin={card.origin} source={card.source} at={card.at} action={card.state === 'unreadable' ? null : <Open tab="changes">Open Changes</Open>}>
          {card.state === 'unreadable' ? (
            <p className="text-muted-foreground">Git could not be read for this project, so its changes are unknown.</p>
          ) : card.state === 'clean' ? (
            <p>No changed files{card.at ? ' since the baseline' : ''}.</p>
          ) : (
            <>
              <p>{card.count} {card.count === 1 ? 'file' : 'files'}{summary ? ` · ${summary}` : ''}{card.truncated ? ' · the list was cut off at its limit' : ''}</p>
              <ul aria-label="Changed files" className="grid gap-0.5 font-mono text-xs">
                {card.files.map(file => (
                  <li key={file.path} className="flex min-w-0 gap-2">
                    <span className="w-20 shrink-0 text-muted-foreground">{KIND_LABEL[file.kind]}</span>
                    <span className="min-w-0 break-all">{file.path}</span>
                  </li>
                ))}
              </ul>
              {card.more ? <p className="text-xs text-muted-foreground">and {card.more} more</p> : null}
            </>
          )}
        </Card>
      );
    }
    case 'quality-run': {
      const title = card.state === 'none' ? 'Quality gates: not run'
        : card.state === 'unreadable' ? 'Quality gates: run unreadable'
          : `Quality gates: ${card.finalStatus === 'pass' ? 'pass' : card.finalStatus === 'fail' ? 'fail' : 'incomplete'}${card.state === 'stale' ? ' · out of date' : ''}`;
      return (
        <Card key={card.kind} title={title} origin={card.origin} source={card.source} at={card.at} action={<Open tab="evidence">Open Evidence</Open>}>
          {card.state === 'none' ? (
            <p className="text-muted-foreground">No build, test or other gate has a recorded result for this task, so every one is unrun. Run them in Evidence, or attach a run from <code>ax quality --execute</code>.</p>
          ) : card.state === 'unreadable' ? (
            <p className="text-muted-foreground">The run attached to this task cannot be read or no longer matches what was attached. Its results are not counted.</p>
          ) : (
            <>
              {card.state === 'stale' ? <p className="text-warning">This run checked a different working tree. Its results describe that tree, not this one.</p> : null}
              <ul aria-label="Gate results" className="divide-y rounded-md border">
                {card.gates.map((gate, index) => (
                  <li key={`${gate.stage}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-2.5 py-1.5">
                    <span className="min-w-0 break-words">{gate.title}</span>
                    <span className={cn('text-xs', GATE[gate.outcome].className)}>{GATE[gate.outcome].label}</span>
                    {gate.reason ? <span className="basis-full text-xs text-muted-foreground">{gate.reason}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      );
    }
    case 'checklist':
      return (
        <Card key={card.kind} title="Acceptance checklist" origin={card.origin} source={card.source} action={<Open tab="evidence">Open Evidence</Open>}>
          <ul aria-label="Acceptance checks" className="divide-y rounded-md border">
            {card.checks.map((check, index) => (
              <li key={index} className="grid gap-0.5 px-2.5 py-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0 break-words">{check.text}</span>
                  <span className={cn('text-xs', VERDICT[check.verdict].className)}>{VERDICT[check.verdict].label}</span>
                </div>
                <span className="text-xs text-muted-foreground">{check.origin === 'observed' ? 'Observed' : 'Recorded by you'}: {check.basis}</span>
              </li>
            ))}
          </ul>
          <List label="Blockers" items={card.blockers} />
        </Card>
      );
    case 'findings':
      return (
        <Card key={card.kind} title="Review findings" origin={card.origin} source={card.source} action={<Open tab="evidence">Open Evidence</Open>}>
          <p>
            {card.open} open{card.blocking ? `, ${card.blocking} blocking` : ''}
            {card.resolved ? ` · ${card.resolved} resolved` : ''}
          </p>
          {card.items.length ? (
            <ul aria-label="Open findings" className="grid gap-1">
              {card.items.map((item, index) => (
                <li key={index} className="grid gap-0.5">
                  <span className="break-words"><span className={cn('text-xs font-medium', item.severity === 'blocking' ? 'text-destructive' : 'text-muted-foreground')}>{item.severity === 'should-fix' ? 'Should fix' : item.severity === 'blocking' ? 'Blocking' : 'Note'}</span> {item.text}</span>
                  {item.where ? <code className="text-xs break-all text-muted-foreground">{item.where}</code> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      );
    case 'claims':
      return (
        <Card key={card.kind} title="What the assistant reported" origin={card.origin} source={card.source} at={card.at}>
          <p>Reported state: {card.status}. None of this has been checked; the cards above show what was observed.</p>
          <List label="Files it says it changed" items={card.changedFiles} />
          {card.notInGit ? (
            <p className="text-xs text-warning">{card.notInGit} of the files it named {card.notInGit === 1 ? 'does' : 'do'} not appear as changed in Git now.</p>
          ) : null}
          <List label="Checks it says it ran" items={card.validation} />
          <List label="Blockers it reported" items={card.blockers} />
        </Card>
      );
    case 'handoff':
      return (
        <Card key={card.kind} title="Ready to hand off" origin={card.origin} source={card.source} action={<Open tab="handoff">Open Handoff</Open>}>
          <p>The handoff summarises the goal, the changed files, the run, the checks and what is left, for whoever picks the task up next.</p>
        </Card>
      );
  }
}

export function EvidenceCards({ cards }: { cards: EvidenceCard[] }) {
  const id = useId();
  if (cards.length === 0) return null;
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-3">
      <div className="grid gap-1">
        <h3 id={id} className="text-sm font-semibold">Evidence</h3>
        <p className="text-xs text-muted-foreground">
          Each card says where it came from. Only what Axio observed counts as a result; what the assistant reported stays a claim.
        </p>
      </div>
      {cards.map(render)}
    </section>
  );
}
