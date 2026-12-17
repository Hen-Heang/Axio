import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionStatus, taskStatus, terminalStatus } from '../lib/session-status';

test('an AI session is running only while a program executes for it', () => {
  assert.equal(sessionStatus({ provider: 'claude-code', status: 'running', turns: 0 }).kind, 'running');
  // A manual session's record says running while it waits for a pasted reply.
  assert.deepEqual(sessionStatus({ provider: 'manual', status: 'running', turns: 0 }), { kind: 'waiting', label: 'Awaiting your reply' });
  assert.equal(sessionStatus({ provider: 'claude-code', status: 'idle', turns: 2 }).kind, 'finished');
  assert.equal(sessionStatus({ provider: 'claude-code', status: 'idle', turns: 0 }).kind, 'idle');
  assert.equal(sessionStatus({ provider: 'claude-code', status: 'failed', turns: 1 }).kind, 'failed');
  assert.equal(sessionStatus({ provider: 'claude-code', status: 'cancelled', turns: 1 }).kind, 'stopped');
});

test('a finished response never claims the task is complete', () => {
  assert.equal(sessionStatus({ provider: 'claude-code', status: 'idle', turns: 1 }).label, 'Response ready');
  assert.notEqual(taskStatus({ status: 'open', phase: 'verify' }).kind, 'finished');
});

test('a task asks for approval only in the human-approval phase', () => {
  assert.equal(taskStatus({ status: 'open', phase: 'human-approval' }).kind, 'approval');
  assert.equal(taskStatus({ status: 'blocked', phase: 'implement' }).label, 'Blocked');
  assert.equal(taskStatus({ status: 'open', phase: 'implement' }).kind, 'idle');
});

test('a running shell is a live process, not an agent at work', () => {
  const running = terminalStatus('running', { exitCode: null, stopped: false });
  assert.equal(running.kind, 'process');
  assert.equal(running.label, 'Shell running');
  assert.equal(terminalStatus('exited', { exitCode: 0, stopped: false }).label, 'Exited · code 0');
  assert.equal(terminalStatus('exited', { exitCode: null, stopped: true }).label, 'Stopped');
  assert.equal(terminalStatus('disconnected').kind, 'disconnected');
});

test('the conversation state is about the conversation only, and never green for a reply', async () => {
  const { conversationState } = await import('../lib/session-status');
  assert.deepEqual(conversationState({ provider: 'claude-code', status: 'idle', turns: 0 }), { label: 'Ready', tone: 'neutral' });
  assert.deepEqual(conversationState({ provider: 'claude-code', status: 'running', turns: 1 }), { label: 'Running', tone: 'running' });
  assert.deepEqual(conversationState({ provider: 'claude-code', status: 'running', turns: 1 }, 'lost'), { label: 'Reconnecting…', tone: 'warning' });
  assert.deepEqual(conversationState({ provider: 'manual', status: 'running', turns: 1 }), { label: 'Waiting for your reply', tone: 'warning' });
  assert.deepEqual(conversationState({ provider: 'manual', status: 'idle', turns: 1 }), { label: 'Response ready', tone: 'neutral' });
  assert.deepEqual(conversationState({ provider: 'claude-code', status: 'failed', turns: 1 }), { label: 'Last turn failed', tone: 'danger' });
  assert.deepEqual(conversationState({ provider: 'claude-code', status: 'cancelled', turns: 1 }), { label: 'Stopped', tone: 'neutral' });
  for (const status of ['idle', 'running', 'failed', 'cancelled'] as const) {
    assert.notEqual(conversationState({ provider: 'manual', status, turns: 1 }).tone, 'success');
  }
});
