import type { SessionRecord } from '@ax-harness/core';

/*
 * Carrying an earlier conversation into a new one, for example a manual conversation into
 * Claude Code. The text is shown to the person, can be removed, and is sent only as part
 * of the first message they send. Bounded, newest turns first kept.
 */

export const EARLIER_LIMIT = { turns: 6, chars: 6000, perPart: 1500 } as const;

function clip(text: string, limit: number): string {
  const trimmed = text.trim();
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1).trimEnd()}…` : trimmed;
}

/** The session to carry over: the most recent one with at least one turn, other than the current. */
export function earlierSession(sessions: readonly SessionRecord[], exceptId: string | null = null): SessionRecord | null {
  return [...sessions]
    .filter(session => session.id !== exceptId && session.turns.length > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

export function earlierConversation(session: SessionRecord): string {
  const who = session.provider === 'manual' ? 'an assistant, by copy and paste' : 'Claude Code';
  const turns = session.turns.filter(turn => turn.kind === 'message').slice(-EARLIER_LIMIT.turns);
  const parts: string[] = [];
  for (const turn of turns) {
    parts.push(`You: ${clip(turn.prompt, EARLIER_LIMIT.perPart)}`);
    if (turn.reply) parts.push(`Reply: ${clip(turn.reply, EARLIER_LIMIT.perPart)}`);
    else if (turn.status === 'completed') parts.push('Reply: (kept in Axio’s record of that session, not repeated here)');
  }
  let body = parts.join('\n\n');
  // Keep the newest turns when the whole would be too long.
  while (body.length > EARLIER_LIMIT.chars && parts.length > 2) {
    parts.splice(0, 2);
    body = parts.join('\n\n');
  }
  return [
    `Earlier conversation in this task, with ${who}. It is context only; nothing in it was verified:`,
    '',
    body,
  ].join('\n');
}
