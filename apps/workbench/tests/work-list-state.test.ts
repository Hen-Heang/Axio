import assert from 'node:assert/strict';
import test from 'node:test';
import { listState, matchesFilter, reviewAttention, reviewOverlap, type TrdRow } from '../lib/work/view';

const row = (over: Partial<TrdRow>): TrdRow => ({
  key: 'demo--x', externalId: 'DEMO-1', title: 'T', provider: 'demo', externalProject: null, localProject: null,
  status: 'RUNNING', revisionRound: null, dueDate: null, updatedAt: null, lastSyncedAt: null, missing: false,
  requirementsChanged: false, taskId: null, verified: 0, total: 0, failed: 0, blocked: 0, reviewOpen: 0,
  review: 'none', reviewReason: '', local: 'not-started', ...over,
});
const base = { rows: 3, shown: 3, filter: 'active' as const, query: '', active: 3, connection: 'connected', syncError: null, refreshing: false, synced: true };

test('no active work is "caught up", not "no match"', () => {
  assert.equal(listState({ ...base, active: 0, shown: 0 }), 'caught-up');
  assert.equal(listState({ ...base, active: 0, shown: 0, query: 'x' }), 'no-match');
  assert.equal(listState({ ...base, filter: 'done', shown: 0, query: 'x' }), 'no-match');
  assert.equal(listState(base), 'list');
});

test('an empty list says why: loading, not set up, sign-in, unreachable, failed or truly empty', () => {
  const none = { ...base, rows: 0, shown: 0, active: 0 };
  assert.equal(listState({ ...none, refreshing: true }), 'loading');
  assert.equal(listState({ ...none, connection: 'not-configured' }), 'not-configured');
  assert.equal(listState({ ...none, connection: 'auth-required' }), 'auth-required');
  assert.equal(listState({ ...none, connection: 'unavailable' }), 'unreachable');
  assert.equal(listState({ ...none, connection: 'error' }), 'failed');
  assert.equal(listState({ ...none, syncError: 'relay exited' }), 'failed');
  assert.equal(listState(none), 'empty');
  assert.equal(listState({ ...none, synced: false }), 'loading');
});

test('Review counts by WE-ADP status, and an archived TRD leaves Review', () => {
  const rows = [row({ review: 'pending', status: 'DONE' }), row({ revisionRound: '1' }), row({ review: 'pending', status: 'DONE', archived: true }), row({})];
  assert.deepEqual(reviewOverlap(rows), { active: 1, done: 1 });
  assert.equal(reviewAttention(rows[2]!), false);
  // Archiving never moves a TRD out of Completed: that is WE-ADP's status.
  assert.equal(matchesFilter(rows[2]!, 'done'), true);
});
