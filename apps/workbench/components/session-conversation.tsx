'use client';

import { AiStatus, type BuildActivity } from '@/components/claude-terminal-build';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import type { SessionEvent, SessionRecord } from '@ax-harness/core';
import type { TurnHistory } from '@/lib/client/types';
import { cn } from '@ax-harness/reference/lib/utils';
import { CopyButton } from '@/components/copy-button';
import { formatElapsed } from '@/lib/format';
import { Markdown } from '@/components/markdown';
import { toolLine, toolLineText } from '@/lib/tool-line';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { status as statusOf, type Status } from '@/lib/session-status';
import { isLongReply, turnSummary, type TurnSummary } from '@/lib/turn-summary';

/**
 * A session as a conversation: each turn's prompt, then what the client said and
 * did. What Claude said is the main text; what it did is quiet. Consecutive tool calls
 * fold into one line ("3 steps · Reads …/app.ts"), written as plain sentences, and only
 * the group still in progress stays open. A turn's state is a small dot (blue while
 * working, green done, red failed, grey stopped); amber is kept for what waits on you.
 * Copy and the raw output sit in a row that shows on hover or focus. Nothing here is
 * invented: an empty turn says it recorded nothing.
 */

type ToolUse = Extract<SessionEvent, { kind: 'tool-use' }>;
type ToolResult = Extract<SessionEvent, { kind: 'tool-result' }>;

type Block =
  | { type: 'text'; text: string }
  | { type: 'tools'; uses: ToolUse[]; results: Map<string, ToolResult> }
  | { type: 'event'; event: SessionEvent };

function blocks(events: readonly SessionEvent[]): Block[] {
  const out: Block[] = [];
  for (const event of events) {
    if (event.kind === 'assistant-text') {
      out.push({ type: 'text', text: event.text });
    } else if (event.kind === 'tool-use') {
      const last = out.at(-1);
      if (last?.type === 'tools') last.uses.push(event);
      else out.push({ type: 'tools', uses: [event], results: new Map() });
    } else if (event.kind === 'tool-result') {
      const group = [...out].reverse().find((block): block is Extract<Block, { type: 'tools' }> => block.type === 'tools' && block.uses.some(use => use.id === event.toolUseId));
      if (group) group.results.set(event.toolUseId, event);
    } else if (event.kind === 'text-delta' || event.kind === 'other' || event.kind === 'started' || (event.kind === 'result' && !event.isError)) {
      // started is shown in the turn header, a successful result's time and cost in the
      // turn's quiet row; other events stay in the raw output.
    } else {
      out.push({ type: 'event', event });
    }
  }
  return out;
}

function StepText({ name, summary }: { name: string; summary: string }) {
  const line = toolLine(name, summary);
  return (
    <>
      {line.verb}
      {line.target ? <> <span className="break-all font-mono text-[0.95em]" title={line.full !== line.target ? line.full : undefined}>{line.target}</span></> : null}
    </>
  );
}

function StepMark({ result, live }: { result: ToolResult | undefined; live: boolean }) {
  if (result?.isError) return <span aria-label="failed" className="w-3 shrink-0 text-center font-semibold text-destructive">!</span>;
  if (result) return <span aria-label="done" className="w-3 shrink-0 text-center text-success">✓</span>;
  if (live) return <span aria-label="running" className="mt-1 size-2.5 shrink-0 animate-spin rounded-full border border-primary border-t-transparent motion-reduce:animate-none" />;
  return <span aria-hidden className="w-3 shrink-0 text-center text-muted-foreground">·</span>;
}

function ToolGroup({ uses, results, live }: { uses: ToolUse[]; results: Map<string, ToolResult>; live: boolean }) {
  const failed = uses.filter(use => results.get(use.id)?.isError).length;
  const latest = uses.at(-1)!;
  return (
    // Keyed by live, so a group that was open while working folds when the turn ends.
    <details key={live ? 'live' : 'done'} open={live} className="group/steps text-xs text-muted-foreground">
      <summary className="flex min-w-0 cursor-pointer select-none items-baseline gap-1.5 rounded py-0.5 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        <span aria-hidden className="inline-block transition-transform group-open/steps:rotate-90 motion-reduce:transition-none">›</span>
        <span className="shrink-0 font-medium">{uses.length} {uses.length === 1 ? 'step' : 'steps'}</span>
        {failed ? <span className="shrink-0 text-destructive">· {failed} failed</span> : null}
        <span className="min-w-0 truncate">· {toolLineText(latest.name, latest.summary)}</span>
      </summary>
      <ul className="mt-1 grid gap-1 border-l pl-3 ml-1">
        {uses.map(use => {
          const result = results.get(use.id);
          return (
            <li key={use.id || use.summary} className="flex min-w-0 items-start gap-2">
              <StepMark result={result} live={live} />
              <div className="min-w-0">
                <StepText name={use.name} summary={use.summary} />
                {result?.isError ? <div className="break-all text-destructive">Failed: {result.summary}</div> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function EventLine({ event }: { event: SessionEvent }) {
  if (event.kind === 'permission-denied') {
    return (
      <p className="text-xs text-muted-foreground">
        Not allowed in read-only mode: {toolLineText(event.tool, event.summary)}. Nothing was retried.
      </p>
    );
  }
  if (event.kind === 'notice') {
    return <p className={cn('text-xs', event.level === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{event.text}</p>;
  }
  if (event.kind === 'result') {
    const facts = [
      event.durationMs !== null ? `${(event.durationMs / 1000).toFixed(1)} s` : null,
      event.costUsd !== null && event.costUsd > 0 ? `client-reported cost estimate $${event.costUsd.toFixed(4)}` : null,
    ].filter(Boolean);
    return (
      <p className={cn('text-xs', event.isError ? 'text-destructive' : 'text-muted-foreground')}>
        {event.isError ? `The client reported an error${event.text ? `: ${event.text}` : '.'}` : 'The client finished this turn.'}
        {facts.length ? ` ${facts.join(' · ')}` : ''}
      </p>
    );
  }
  return null;
}

function RawOutput({ sessionId, turn }: { sessionId: string; turn: number }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function load(open: boolean) {
    if (!open || text !== null) return;
    try {
      const response = await fetch(`/api/sessions/${sessionId}/raw?turn=${turn}`, { credentials: 'same-origin' });
      if (response.ok) setText(await response.text());
      else setError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? 'The output could not be loaded.');
    } catch {
      setError('Axio did not respond.');
    }
  }
  return (
    <details className="text-xs open:w-full" onToggle={event => void load((event.currentTarget as HTMLDetailsElement).open)}>
      <summary className="inline-flex min-h-7 cursor-pointer select-none items-center rounded px-1.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">Raw output, turn {turn}</summary>
      {error ? <p className="mt-1 text-destructive">{error}</p> : null}
      {text !== null ? (
        <pre tabIndex={0} aria-label={`Raw output of turn ${turn}`} className="mt-1 max-h-80 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-[11px] leading-snug outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{text || '(empty)'}</pre>
      ) : null}
    </details>
  );
}

function Prompt({ text, kind }: { text: string; kind: 'message' | 'result' }) {
  const lines = text.split('\n');
  const label = kind === 'result' ? 'You asked for the structured result' : 'You';
  if (lines.length <= 6) {
    return (
      <div className="rounded-lg bg-secondary/60 px-3 py-2 text-sm">
        <div className="mb-1 text-xs font-medium text-muted-foreground">{label}</div>
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </div>
    );
  }
  return (
    <details className="rounded-lg bg-secondary/60 px-3 py-2 text-sm">
      <summary className="cursor-pointer select-none outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="text-xs font-medium text-muted-foreground">{label}</span> — {lines[0]!.slice(0, 120)} <span className="text-xs text-muted-foreground">({lines.length} lines)</span>
      </summary>
      <p className="mt-2 whitespace-pre-wrap break-words">{text}</p>
    </details>
  );
}

type TurnStatus = SessionRecord['turns'][number]['status'];

// A turn's own recorded state: the client's process ended or is running. It says nothing about whether the work was right.
const TURN_STATUS: Record<TurnStatus, { text: string; mark: Status; shown: boolean }> = {
  running: { text: 'Working', mark: statusOf('running', 'Working'), shown: true },
  // A turn that ended is a response, never a finished task: no "Completed", no success colour.
  completed: { text: 'Response ready', mark: statusOf('finished', 'Response ready'), shown: false },
  failed: { text: 'Failed', mark: statusOf('failed', 'Failed'), shown: true },
  cancelled: { text: 'Stopped', mark: statusOf('stopped', 'Stopped'), shown: true },
};

/**
 * While a turn streams and the end of the conversation is out of view, one button
 * scrolls to it. An IntersectionObserver decides, so nothing runs per frame or per event.
 */
/** What the turn's tools did, from the recorded events only; the reply below is unchanged. */
function SummaryRow({ summary }: { summary: TurnSummary }) {
  const items: { label: string; values: string[]; tone?: string }[] = [
    { label: 'Files changed', values: summary.changed },
    { label: 'Files read', values: summary.read },
    { label: 'Commands run', values: summary.commands },
    { label: 'Failed steps', values: summary.failed, tone: 'text-destructive' },
    { label: 'Not allowed in read-only mode', values: summary.refused, tone: 'text-warning' },
  ].filter(item => item.values.length);
  return (
    <details className="group/summary rounded-md border border-border/70 px-2.5 py-1.5 text-xs" data-testid="turn-summary">
      <summary className="cursor-pointer list-none text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-foreground">Summary</span>
        {/* A finished turn is a response, never "Completed"; the turn's own status already says so. */}
        {summary.outcome === 'failed' ? <span className="text-destructive"> · Ended with an error</span> : null}
        {items.map(item => <span key={item.label} className={item.tone}> · {item.label.toLowerCase()} {item.values.length}</span>)}
        <span className="sr-only"> (recorded tool events; show details)</span>
      </summary>
      <dl className="mt-1.5 grid gap-1.5">
        {items.map(item => (
          <div key={item.label} className="grid gap-0.5">
            <dt className={cn('text-muted-foreground', item.tone)}>{item.label}</dt>
            <dd><ul className="grid gap-0.5">{item.values.slice(0, 20).map(value => <li key={value} className="break-all font-mono">{value}</li>)}{item.values.length > 20 ? <li className="text-muted-foreground">and {item.values.length - 20} more</li> : null}</ul></dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-muted-foreground">From the events Claude Code reported in this turn. The reply is shown in full below.</p>
    </details>
  );
}

/** A long reply, folded to its start until asked; the full text stays on the page and in Copy. */
function LongReply({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="grid gap-1">
      <div id={id} className={cn('relative', !open && 'max-h-96 overflow-hidden after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-16 after:bg-gradient-to-t after:from-background')}>
        <Markdown text={text} />
      </div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)} className="justify-self-start rounded text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {open ? 'Show less' : 'Show the full reply'}
      </button>
    </div>
  );
}

function JumpToLatest({ active }: { active: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const target = end.current;
    if (!target || !active || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setAway(!entry!.isIntersecting), { rootMargin: '0px 0px -96px 0px' });
    observer.observe(target);
    return () => {
      observer.disconnect();
      setAway(false);
    };
  }, [active]);
  return (
    <>
      <div ref={end} aria-hidden className="h-px" />
      {active && away ? (
        <button
          type="button"
          onClick={() => end.current?.scrollIntoView({ block: 'end', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
          className="sticky bottom-28 z-20 mx-auto inline-flex h-7 items-center gap-1 justify-self-center rounded-full border bg-background px-3 text-xs shadow-sm hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 outline-none"
        >
          <ArrowDown className="size-3.5" aria-hidden />
          Jump to latest
        </button>
      ) : null}
    </>
  );
}

/** The turn's recorded start and end times; while it runs, a clock that ticks once a second. */
function Elapsed({ startedAt, endedAt }: { startedAt: string; endedAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endedAt]);
  const start = Date.parse(startedAt);
  const end = endedAt ? Date.parse(endedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return <span className="tabular-nums" title={endedAt ? 'How long the turn took' : 'Running for'}>· {formatElapsed(end - start)}</span>;
}

/** What the turn is doing now: its latest step not yet answered, in plain words. */
function nowDoing(events: readonly SessionEvent[]): string | null {
  const answered = new Set(events.filter((event): event is ToolResult => event.kind === 'tool-result').map(event => event.toolUseId));
  const pending = events.filter((event): event is ToolUse => event.kind === 'tool-use' && !answered.has(event.id)).at(-1);
  return pending ? toolLineText(pending.name, pending.summary) : null;
}

/** A successful turn's duration and the client's own cost estimate, for the quiet row. */
function turnFacts(events: readonly SessionEvent[]): string | null {
  const result = events.find((event): event is Extract<SessionEvent, { kind: 'result' }> => event.kind === 'result' && !event.isError);
  if (!result) return null;
  const facts = [
    result.durationMs !== null ? `${(result.durationMs / 1000).toFixed(1)} s` : null,
    result.costUsd !== null && result.costUsd > 0 ? `client-reported cost estimate $${result.costUsd.toFixed(4)}` : null,
  ].filter(Boolean);
  return facts.length ? facts.join(' · ') : null;
}

/** What Claude said in a turn, as plain text for the clipboard. */
function replyText(events: readonly SessionEvent[]): string {
  return events.filter((event): event is Extract<SessionEvent, { kind: 'assistant-text' }> => event.kind === 'assistant-text').map(event => event.text).join('\n\n').trim();
}

export function Conversation({
  session,
  history,
  liveEvents,
  streaming,
  label = 'Conversation',
  terminalBuild = false,
  buildActivity = null,
}: {
  /** The list's accessible name; two conversations on one page need different ones. */
  label?: string;
  /** Built in the Claude Code Terminal: nothing is pasted back. */
  terminalBuild?: boolean;
  /** That terminal's activity, from Claude Code's hooks: shown instead of the session's own "running". */
  buildActivity?: BuildActivity | null;
  session: SessionRecord;
  history: TurnHistory[];
  liveEvents: SessionEvent[];
  streaming: string;
}) {
  const byTurn = new Map(history.map(item => [item.turn, item]));
  const assistant = session.provider === 'manual' ? (terminalBuild ? 'Claude Code' : 'Reply') : 'Claude Code';
  if (session.turns.length === 0) return <p className="text-sm text-muted-foreground">No turns yet.</p>;
  const live = session.turns.some(turn => turn.status === 'running');
  return (
    <>
    <ol className="grid gap-4" aria-label={label}>
      {session.turns.map(turn => {
        const running = turn.status === 'running';
        const events = running ? liveEvents : byTurn.get(turn.index)?.events ?? [];
        const note = running ? null : byTurn.get(turn.index)?.note ?? null;
        const shown = blocks(events);
        const status = TURN_STATUS[turn.status];
        const doing = running && session.provider !== 'manual' ? nowDoing(events) : null;
        const reply = running ? '' : replyText(events);
        const facts = running ? null : turnFacts(events);
        const lastTools = shown.findLastIndex(block => block.type === 'tools');
        const summary = running ? null : turnSummary(events);
        return (
          <li key={turn.index} className="group/turn grid gap-2">
            <Prompt text={turn.prompt} kind={turn.kind} />
            <div className="grid gap-2 border-l-2 border-border pl-3">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                {running && terminalBuild ? null : <SessionStatusIndicator status={status.mark} decorative />}
                <span className="font-medium text-foreground">{assistant}</span>
                <span>turn {turn.index}</span>
                {/* A terminal build's turn is what Claude Code's hooks say, never "working" because the session is open. */}
                {running && terminalBuild ? <AiStatus activity={buildActivity} /> : <span className={cn(!status.shown && 'sr-only', turn.status === 'failed' && 'text-destructive')}>{status.text}</span>}
                {session.provider !== 'manual' ? <Elapsed startedAt={turn.startedAt} endedAt={turn.endedAt} /> : null}
                {turn.exitCode !== null && turn.exitCode !== 0 ? <span className="text-destructive">exit {turn.exitCode}</span> : null}
                {doing ? <span className="min-w-0 truncate">· {doing}</span> : null}
              </div>
              {summary ? <SummaryRow summary={summary} /> : null}
              {shown.map((block, index) =>
                block.type === 'text' ? (
                  !running && isLongReply(block.text) ? <LongReply key={index} text={block.text} /> : <Markdown key={index} text={block.text} />
                ) : block.type === 'tools' ? (
                  <ToolGroup key={index} uses={block.uses} results={block.results} live={running && index === lastTools} />
                ) : (
                  <EventLine key={index} event={block.event} />
                ))}
              {running && streaming ? <Markdown text={streaming} className="text-muted-foreground" /> : null}
              {running && session.provider === 'manual' && !terminalBuild ? <p className="text-xs text-muted-foreground">Waiting for you to paste the reply.</p> : null}
              {running && session.provider !== 'manual' && shown.length === 0 && !streaming ? <p className="text-xs text-muted-foreground">Starting Claude Code…</p> : null}
              {!running && shown.length === 0 && session.provider !== 'manual' ? <p className="text-xs text-muted-foreground">{note ?? 'Nothing was recorded for this turn.'}</p> : null}
              {turn.error ? <p className="text-sm text-destructive">{turn.error}</p> : null}
              {!running && (reply || session.provider !== 'manual') ? (
                // Quiet until wanted: shown on hover or keyboard focus, always on touch screens, and kept while raw output is open.
                <div className="flex flex-wrap items-center gap-1 text-xs opacity-0 transition-opacity group-hover/turn:opacity-100 focus-within:opacity-100 has-[details[open]]:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
                  {reply ? <CopyButton value={reply} label={`Copy ${assistant === 'Claude Code' ? 'Claude’s reply' : 'the reply'}, turn ${turn.index}`} /> : null}
                  {session.provider !== 'manual' ? <RawOutput sessionId={session.id} turn={turn.index} /> : null}
                  {facts ? <span className="px-1.5 text-muted-foreground">{facts}</span> : null}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
    <JumpToLatest active={live} />
    </>
  );
}
