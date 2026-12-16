import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { homeFeed } from '../lib/home-feed';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

function task(id: string, minute: number, extra: Partial<TaskRecord> = {}): TaskRecord {
  return {
    schemaVersion: 1, id, projectId: 'p', title: `Task ${id}`, description: '', phase: 'requirement', status: 'open',
    acceptanceChecks: [], createdAt: at(0), updatedAt: at(minute), ...extra,
  };
}

function session(id: string, taskId: string, minute: number, extra: Partial<SessionRecord> = {}): SessionRecord {
  return {
    schemaVersion: 1, id, taskId, projectId: 'p', provider: 'claude-code', phase: 'requirement', mode: 'read-only',
    template: { id: 'investigate', hash: 'h', edited: false }, providerSessionId: 'c', status: 'idle', turns: [], result: null,
    createdAt: at(minute), updatedAt: at(minute), ...extra,
  };
}

const projects = [{ id: 'p', name: 'Orders' }];

test('what waits for the person comes from statuses and phases only', () => {
  const feed = homeFeed(projects, [
    task('waiting', 1),
    task('failing', 2),
    task('recovered', 3),
    task('blocked', 4, { status: 'blocked' }),
    task('review', 5, { phase: 'human-approval' }),
    task('closed', 6, { status: 'done' }),
    task('quiet', 7),
  ], [
    session('s-wait', 'waiting', 10, { provider: 'manual', mode: 'manual', status: 'running' }),
    session('s-fail', 'failing', 11, { status: 'failed' }),
    // A failure followed by a newer session on the same task is history.
    session('s-old-fail', 'recovered', 8, { status: 'failed' }),
    session('s-new', 'recovered', 12),
    // A closed task's sessions never ask for attention.
    session('s-closed', 'closed', 13, { provider: 'manual', mode: 'manual', status: 'running' }),
    session('s-quiet', 'quiet', 14),
  ], new Map([['investigate', 'Investigate']]));

  // Approval first, then an unanswered question, then failures, then blocked work.
  assert.deepEqual(feed.attention.map(entry => [entry.kind, entry.taskId, entry.sessionId, entry.status.kind]), [
    ['review', 'review', null, 'approval'],
    ['awaiting-reply', 'waiting', 's-wait', 'waiting'],
    ['turn-failed', 'failing', 's-fail', 'failed'],
    ['blocked', 'blocked', null, 'waiting'],
  ]);
  assert.equal(feed.attention[1]!.note, 'Awaiting your pasted reply');
  // Nothing in Needs attention is listed again under Continue working.
  assert.deepEqual(feed.continue.map(entry => [entry.kind, entry.taskId, entry.sessionId]), [
    ['conversation', 'quiet', 's-quiet'],
    ['conversation', 'recovered', 's-new'],
  ]);
});

test('continue working is one entry per open task: its latest conversation, or the task itself', () => {
  const feed = homeFeed(projects, [task('a', 1), task('b', 2), task('c', 6), task('d', 0), task('e', 0), task('f', 0), task('done', 9, { status: 'done' })], [
    session('s1', 'a', 3),
    session('s1b', 'a', 4, { turns: [{} as never] }),
    session('s2', 'b', 5, { status: 'running' }),
    session('closed', 'done', 9),
    session('orphan', 'gone', 9),
  ], new Map([['investigate', 'Investigate']]));
  assert.deepEqual(feed.continue.map(entry => [entry.kind, entry.taskId, entry.sessionId, entry.status.kind]), [
    ['task', 'c', null, 'idle'],
    ['conversation', 'b', 's2', 'running'],
    ['conversation', 'a', 's1b', 'finished'],
    ['task', 'd', null, 'idle'],
    ['task', 'e', null, 'idle'],
  ]);
  assert.equal(feed.continue[1]!.note, 'Running');
  assert.equal(feed.continue[1]!.label, 'Investigate');
  assert.equal(feed.openCount, 6, 'View all can say there is more than five');
});
