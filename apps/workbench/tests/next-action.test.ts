import assert from 'node:assert/strict';
import test from 'node:test';
import { nextAction, viewFromParam } from '../lib/work/next-action';
import { matchesFilter, repositoryState, sortRows, type TrdRow } from '../lib/work/view';

/* The TRD page's primary action and My TRDs ordering. Pure rules, synthetic rows. */

const base = { loading: false, detailed: true, match: 'confirmed' as const, criteria: 3, taskExists: false, reviewFailed: false, recorded: 0, ready: false };

test('the primary action follows SELECT → UNDERSTAND → DEVELOP → VERIFY → REPORT', () => {
  assert.equal(nextAction({ ...base, loading: true }).id, 'loading');
  assert.equal(nextAction({ ...base, match: 'not-connected' }).label, 'Connect repository');
  assert.equal(nextAction({ ...base, match: 'ambiguous' }).label, 'Connect repository');
  assert.equal(nextAction({ ...base, match: 'missing' }).label, 'Connect repository');
  assert.equal(nextAction({ ...base, match: 'suggested' }).label, 'Confirm repository');
  assert.equal(nextAction({ ...base, criteria: 0 }).label, 'Review requirements');
  assert.equal(nextAction({ ...base, detailed: false }).label, 'Review requirements');
  assert.equal(nextAction(base).label, 'Open workspace');
  assert.equal(nextAction({ ...base, taskExists: true }).label, 'Resume workspace');
  assert.equal(nextAction({ ...base, taskExists: true, reviewFailed: true, recorded: 2 }).label, 'Review feedback');
  assert.equal(nextAction({ ...base, taskExists: true, recorded: 1 }).label, 'Verify changes');
  assert.equal(nextAction({ ...base, taskExists: true, recorded: 3, ready: true }).label, 'Generate review summary');
});

test('old tab names in a link still open the matching view', () => {
  assert.equal(viewFromParam('requirements'), 'overview');
  assert.equal(viewFromParam('review'), 'overview');
  assert.equal(viewFromParam('ai'), 'workspace');
  assert.equal(viewFromParam('summary'), 'report');
  assert.equal(viewFromParam('verify'), 'verify');
  assert.equal(viewFromParam('nonsense'), 'overview');
  assert.equal(viewFromParam(undefined), 'overview');
});

function row(id: string, status: string, updatedAt: string, repository?: TrdRow['repository']): TrdRow {
  return {
    key: id, externalId: id, title: id, provider: 'demo', externalProject: null, localProject: null, status, revisionRound: null, dueDate: null, updatedAt,
    lastSyncedAt: null, missing: false, requirementsChanged: false, taskId: null, verified: 0, total: 0, failed: 0, blocked: 0, reviewOpen: 0,
    review: 'none', reviewReason: '', local: 'not-started', ...(repository ? { repository } : {}),
  };
}

test('completed TRDs never sort above unfinished ones; Needs repository lists open TRDs without a confirmed repository', () => {
  const rows = [row('A', 'DONE', '2026-12-17'), row('B', 'RUNNING', '2026-12-01'), row('C', 'WAIT', '2026-12-10')];
  assert.deepEqual(sortRows(rows, 'updated').map(entry => entry.key), ['C', 'B', 'A']);
  assert.deepEqual(sortRows(rows, 'id').map(entry => entry.key), ['C', 'B', 'A']);
  const connected = row('D', 'RUNNING', '2026-12-01', { state: 'connected', name: 'acme-root', module: null, root: null });
  const suggested = row('E', 'RUNNING', '2026-12-01', { state: 'suggested', name: 'acme-root', module: null, root: null });
  const finished = row('F', 'DONE', '2026-12-01', { state: 'needs-selection', name: null, module: null, root: null });
  assert.equal(matchesFilter(connected, 'repository'), false);
  assert.equal(matchesFilter(suggested, 'repository'), true);
  assert.equal(matchesFilter(finished, 'repository'), false, 'completed work does not need a repository now');
  assert.equal(repositoryState('conflict'), 'missing');
  assert.equal(repositoryState('ambiguous'), 'needs-selection');
});

test('a TRD completed in WE-ADP (or archived) is never offered as work to implement', () => {
  for (const state of [{}, { taskExists: true }, { taskExists: true, recorded: 2 }, { match: 'not-connected' as const }]) {
    assert.equal(nextAction({ ...base, ...state, closed: true }).id, 'evidence');
  }
  assert.equal(nextAction({ ...base, closed: true }).label, 'Review evidence');
  // Still loading comes first: nothing is decided before the details are read.
  assert.equal(nextAction({ ...base, loading: true, closed: true }).id, 'loading');
});
