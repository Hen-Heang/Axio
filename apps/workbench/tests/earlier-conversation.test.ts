import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionRecord } from '@ax-harness/core';
import { EARLIER_LIMIT, earlierConversation, earlierSession } from '../lib/earlier-conversation';

function session(id: string, updatedAt: string, turns: Array<{ prompt: string; reply: string | null; status?: 'completed' | 'running' }>, provider: 'manual' | 'claude-code' = 'manual'): SessionRecord {
  return {
    schemaVersion: 1, id, taskId: 'task-0123456789', projectId: 'p', provider, phase: 'investigate', mode: provider === 'manual' ? 'manual' : 'read-only',
    template: null, providerSessionId: null, status: 'idle', result: null, createdAt: updatedAt, updatedAt,
    turns: turns.map((turn, index) => ({ index: index + 1, kind: 'message', prompt: turn.prompt, startedAt: updatedAt, endedAt: updatedAt, status: turn.status ?? 'completed', exitCode: null, error: null, reply: turn.reply })),
  } as unknown as SessionRecord;
}

test('the earlier conversation is the latest one with turns, never the current one', () => {
  const a = session('session-aaaaaaaaaa', '2026-12-01T00:00:00.000Z', [{ prompt: 'old', reply: 'x' }]);
  const b = session('session-bbbbbbbbbb', '2026-12-02T00:00:00.000Z', [{ prompt: 'newer', reply: 'y' }]);
  const empty = session('session-cccccccccc', '2026-12-03T00:00:00.000Z', []);
  assert.equal(earlierSession([a, b, empty])?.id, b.id);
  assert.equal(earlierSession([a, b], b.id)?.id, a.id);
  assert.equal(earlierSession([empty]), null);
});

test('a manual conversation is carried as plain turns, labelled as unverified context', () => {
  const text = earlierConversation(session('session-aaaaaaaaaa', '2026-12-01T00:00:00.000Z', [
    { prompt: 'Which tests exist?', reply: 'hi' },
    { prompt: 'Run them.', reply: null, status: 'running' },
  ]));
  assert.match(text, /^Earlier conversation in this task, with an assistant, by copy and paste\. It is context only; nothing in it was verified:/);
  assert.match(text, /You: Which tests exist\?\n\nReply: hi\n\nYou: Run them\./);
  assert.doesNotMatch(text, /Run them\.\n\nReply/, 'an unanswered turn has no reply');
});

test('it is bounded: the newest turns are kept', () => {
  const turns = Array.from({ length: 20 }, (_, index) => ({ prompt: `question ${index} ${'q'.repeat(2000)}`, reply: `answer ${index} ${'a'.repeat(2000)}` }));
  const text = earlierConversation(session('session-aaaaaaaaaa', '2026-12-01T00:00:00.000Z', turns));
  assert.ok(text.length <= EARLIER_LIMIT.chars + 200);
  assert.match(text, /question 19/);
  assert.doesNotMatch(text, /question 10 /);
});
