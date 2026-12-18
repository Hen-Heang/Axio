import type { SessionEvent } from '@ax-harness/core';

/*
 * A turn's compact summary, built only from the events Claude Code reported: the
 * outcome the client gave, the files its tools read or changed, the commands it ran,
 * the steps that failed and the actions read-only mode refused. Nothing is inferred
 * from the reply's prose, and no AI is asked. When a turn used no tools there is
 * nothing structured to summarize, and no summary is shown.
 */

export interface TurnSummary {
  /** 'answered' when the client reported success; never shown as "completed" (lib: a turn is a response). */
  outcome: 'answered' | 'failed' | null;
  read: string[];
  changed: string[];
  commands: string[];
  failed: string[];
  refused: string[];
}

const READS = new Set(['Read', 'NotebookRead']);
const CHANGES = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const COMMANDS = new Set(['Bash', 'PowerShell']);

const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

export function turnSummary(events: readonly SessionEvent[]): TurnSummary | null {
  const uses = events.filter((event): event is Extract<SessionEvent, { kind: 'tool-use' }> => event.kind === 'tool-use');
  const refusedEvents = events.filter((event): event is Extract<SessionEvent, { kind: 'permission-denied' }> => event.kind === 'permission-denied');
  if (!uses.length && !refusedEvents.length) return null;
  const failedIds = new Set(events.filter((event): event is Extract<SessionEvent, { kind: 'tool-result' }> => event.kind === 'tool-result' && event.isError).map(event => event.toolUseId));
  const result = events.findLast((event): event is Extract<SessionEvent, { kind: 'result' }> => event.kind === 'result');
  return {
    outcome: result ? (result.isError ? 'failed' : 'answered') : null,
    read: unique(uses.filter(use => READS.has(use.name)).map(use => use.summary)),
    changed: unique(uses.filter(use => CHANGES.has(use.name)).map(use => use.summary)),
    commands: unique(uses.filter(use => COMMANDS.has(use.name)).map(use => use.summary)),
    failed: unique(uses.filter(use => failedIds.has(use.id)).map(use => `${use.name}${use.summary ? ` ${use.summary}` : ''}`)),
    refused: unique(refusedEvents.map(event => `${event.tool}${event.summary ? ` ${event.summary}` : ''}`)),
  };
}

/** A reply long enough to fold: by characters or by lines. */
export function isLongReply(text: string): boolean {
  return text.length > 2400 || text.split('\n').length > 40;
}
