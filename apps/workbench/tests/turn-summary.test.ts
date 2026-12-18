import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionEvent } from '@ax-harness/core';
import { isLongReply, turnSummary } from '../lib/turn-summary';

test('a summary lists only what the events recorded', () => {
  const events: SessionEvent[] = [
    { kind: 'assistant-text', turn: 1, text: 'I fixed everything and all tests pass.' },
    { kind: 'tool-use', turn: 1, id: 'a', name: 'Read', summary: 'src/order.ts' },
    { kind: 'tool-use', turn: 1, id: 'b', name: 'Read', summary: 'src/order.ts' },
    { kind: 'tool-use', turn: 1, id: 'c', name: 'Bash', summary: 'npm test' },
    { kind: 'tool-result', turn: 1, toolUseId: 'c', isError: true, summary: '1 failing' },
    { kind: 'tool-use', turn: 1, id: 'd', name: 'Grep', summary: 'rounding' },
    { kind: 'permission-denied', turn: 1, tool: 'Edit', summary: 'src/order.ts' },
    { kind: 'result', turn: 1, isError: false, text: '', durationMs: 1000, costUsd: null, structured: null },
  ];
  const summary = turnSummary(events)!;
  assert.equal(summary.outcome, 'answered');
  assert.deepEqual(summary.read, ['src/order.ts']);
  assert.deepEqual(summary.changed, []);
  assert.deepEqual(summary.commands, ['npm test']);
  assert.deepEqual(summary.failed, ['Bash npm test']);
  assert.deepEqual(summary.refused, ['Edit src/order.ts']);
});

test('no tools, no summary: prose is never summarized', () => {
  assert.equal(turnSummary([{ kind: 'assistant-text', turn: 1, text: 'Done. 3 files changed.' }]), null);
});

test('long replies fold by characters or lines', () => {
  assert.equal(isLongReply('short'), false);
  assert.equal(isLongReply('x'.repeat(2401)), true);
  assert.equal(isLongReply(Array.from({ length: 41 }, () => 'line').join('\n')), true);
});
