import assert from 'node:assert/strict';
import test from 'node:test';
import { isOfficiallyDone, reconcile } from '../lib/work/reconcile';

const base = { official: 'DONE', verified: 0, total: 17, review: 'pending' as const, archived: false };

test('DONE in WE-ADP with no local evidence says both, and never calls it verified', () => {
  const state = reconcile(base)!;
  assert.equal(state.id, 'done-incomplete');
  assert.equal(state.headline, 'Completed in WE-ADP');
  assert.match(state.detail, /Local verification evidence incomplete: 0 of 17 criteria verified locally\./);
  assert.match(state.detail, /review is still pending/);
  assert.match(state.detail, /clean working tree is not evidence/);
  assert.deepEqual(state.actions, ['review-evidence', 'continue-verification', 'archive']);
});

test('local evidence is complete only when every criterion is verified', () => {
  assert.equal(reconcile({ ...base, verified: 16 })!.id, 'done-incomplete');
  const complete = reconcile({ ...base, verified: 17, review: 'passed' })!;
  assert.equal(complete.id, 'done-complete');
  assert.deepEqual(complete.actions, ['review-evidence', 'archive']);
  // No criteria loaded is not "complete".
  assert.equal(reconcile({ ...base, total: 0 })!.id, 'done-incomplete');
});

test('open TRDs keep their everyday next step; archiving is local and reversible', () => {
  for (const official of ['WAIT', 'RUNNING', null]) assert.equal(reconcile({ ...base, official }), null);
  const archived = reconcile({ ...base, official: 'RUNNING', archived: true })!;
  assert.equal(archived.id, 'archived');
  assert.match(archived.detail, /WE-ADP is unchanged/);
  assert.equal(archived.actions[0], 'restore');
});

test('official status is compared exactly, ignoring case and spaces only', () => {
  assert.equal(isOfficiallyDone(' done '), true);
  assert.equal(isOfficiallyDone('DONE_PENDING'), false);
  assert.equal(isOfficiallyDone(undefined), false);
});

test('a unit or build result never satisfies a criterion that asks for the browser', async () => {
  const { satisfiesEnvironment, requiresBrowser } = await import('../lib/work/verification');
  const browser = { text: 'The size limit message is shown in the browser' };
  const korean = { text: '화면에 오류 메시지가 표시된다' };
  assert.equal(requiresBrowser(browser), true);
  assert.equal(requiresBrowser(korean), true);
  assert.equal(requiresBrowser({ text: 'The batch logs the failed record ID' }), false);
  for (const category of ['junit', 'api-test', 'gradle-build', 'maven-build'] as const) {
    assert.equal(satisfiesEnvironment({ kind: 'tool', category, text: 'BUILD SUCCESSFUL', at: '2026-12-18T00:00:00Z' }, browser), false, category);
  }
  assert.equal(satisfiesEnvironment({ kind: 'human', category: 'browser', text: 'Saw the message in Chrome', at: '2026-12-18T00:00:00Z' }, browser), true);
  assert.equal(satisfiesEnvironment({ kind: 'human', text: 'Checked it by hand', at: '2026-12-18T00:00:00Z' }, browser), true);
  // Unit results still count where the browser is not asked for.
  assert.equal(satisfiesEnvironment({ kind: 'tool', category: 'junit', text: 'ok', at: '2026-12-18T00:00:00Z' }, { text: 'The batch logs the failed record ID' }), true);
});
