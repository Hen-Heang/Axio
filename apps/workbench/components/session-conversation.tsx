'use client';

import { useState } from 'react';
import type { SessionEvent, SessionRecord } from '@ax-harness/core';
import type { TurnHistory } from '@/lib/client/types';
import { cn } from '@ax-harness/reference/lib/utils';
import { Markdown } from '@/components/markdown';

/**
 * A session as a conversation: each turn's prompt, then what the client said and
 * did. Tool calls fold into one line per group, and the raw output of each turn can
 * be opened. Nothing here is invented: an empty turn says it recorded nothing.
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
    } else if (event.kind === 'text-delta' || event.kind === 'other' || (event.kind === 'started')) {
      // started is shown in the turn header; other events stay in the raw output.
    } else {
      out.push({ type: 'event', event });
    }
  }
  return out;
}

function ToolGroup({ uses, results }: { uses: ToolUse[]; results: Map<string, ToolResult> }) {
  const failed = uses.filter(use => results.get(use.id)?.isError).length;
  return (
    <details className="rounded-md border bg-muted/30 text-xs">
      <summary className="cursor-pointer select-none px-2 py-1 text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        {uses.length} tool {uses.length === 1 ? 'call' : 'calls'} ({[...new Set(uses.map(use => use.name))].join(', ')}){failed ? `, ${failed} failed` : ''}
      </summary>
      <ul className="grid gap-1 px-2 pb-2">
        {uses.map(use => {
          const result = results.get(use.id);
          return (
            <li key={use.id || use.summary} className="min-w-0">
              <span className="font-mono">{use.name}</span>
              {use.summary ? <span className="break-all text-muted-foreground"> {use.summary}</span> : null}
              {result?.isError ? <div className="break-all text-destructive">failed: {result.summary}</div> : null}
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
      <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">
        Denied by the read-only mode: <span className="font-mono">{event.tool}</span>{event.summary ? ` ${event.summary}` : ''}. Nothing was retried.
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
    <details className="text-xs" onToggle={event => void load((event.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer select-none text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50">Raw output, turn {turn}</summary>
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

const TURN_STATUS: Record<SessionRecord['turns'][number]['status'], string> = {
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Stopped',
};

export function Conversation({
  session,
  history,
  liveEvents,
  streaming,
  label = 'Conversation',
}: {
  /** The list's accessible name; two conversations on one page need different ones. */
  label?: string;
  session: SessionRecord;
  history: TurnHistory[];
  liveEvents: SessionEvent[];
  streaming: string;
}) {
  const byTurn = new Map(history.map(item => [item.turn, item]));
  const assistant = session.provider === 'manual' ? 'Reply' : 'Claude';
  if (session.turns.length === 0) return <p className="text-sm text-muted-foreground">No turns yet.</p>;
  return (
    <ol className="grid gap-4" aria-label={label}>
      {session.turns.map(turn => {
        const running = turn.status === 'running';
        const events = running ? liveEvents : byTurn.get(turn.index)?.events ?? [];
        const note = running ? null : byTurn.get(turn.index)?.note ?? null;
        const shown = blocks(events);
        return (
          <li key={turn.index} className="grid gap-2">
            <Prompt text={turn.prompt} kind={turn.kind} />
            <div className="grid gap-2 border-l-2 pl-3">
              <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{assistant}</span>
                <span>turn {turn.index}</span>
                <span className={cn(turn.status === 'failed' && 'text-destructive')}>{TURN_STATUS[turn.status]}</span>
                {turn.exitCode !== null ? <span>exit {turn.exitCode}</span> : null}
              </div>
              {shown.map((block, index) =>
                block.type === 'text' ? (
                  <Markdown key={index} text={block.text} />
                ) : block.type === 'tools' ? (
                  <ToolGroup key={index} uses={block.uses} results={block.results} />
                ) : (
                  <EventLine key={index} event={block.event} />
                ))}
              {running && streaming ? <Markdown text={streaming} className="text-muted-foreground" /> : null}
              {running && session.provider === 'manual' ? <p className="text-xs text-muted-foreground">Waiting for you to paste the reply.</p> : null}
              {running && session.provider !== 'manual' && shown.length === 0 && !streaming ? <p className="text-xs text-muted-foreground">Waiting for Claude Code…</p> : null}
              {!running && shown.length === 0 && session.provider !== 'manual' ? <p className="text-xs text-muted-foreground">{note ?? 'Nothing was recorded for this turn.'}</p> : null}
              {turn.error ? <p className="text-sm text-destructive">{turn.error}</p> : null}
              {!running && session.provider !== 'manual' ? <RawOutput sessionId={session.id} turn={turn.index} /> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
