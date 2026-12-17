import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFixRequest, checkState, type CheckOutput } from '../lib/project-checks';

const output = (outcome: string, extra: Partial<CheckOutput> = {}): CheckOutput => ({
  stage: 'unit_tests', title: 'Unit tests', outcome, tail: 'FAIL expected ok.txt', reason: null, command: 'node check.mjs',
  exitCode: outcome === 'passed' ? 0 : 1, durationMs: 1200, startedAt: '2026-12-17T10:00:00.000Z', finishedAt: '2026-12-17T10:00:01.200Z', ...extra,
});

test('a check is Not run until a run says otherwise', () => {
  assert.deepEqual(checkState('build', { running: null, output: null, latest: null }), { label: 'Not run', tone: 'neutral', facts: null, ran: false });
});

test('a run on this page reports its outcome, exit code and duration', () => {
  const failed = checkState('unit_tests', { running: null, output: output('failed'), latest: null });
  assert.equal(failed.label, 'Failed');
  assert.equal(failed.tone, 'danger');
  assert.match(failed.facts!, /^exit 1 · /);
  assert.equal(failed.ran, true);
  assert.equal(checkState('unit_tests', { running: null, output: output('passed'), latest: null }).label, 'Passed');
  assert.equal(checkState('unit_tests', { running: 'unit_tests', output: null, latest: null }).label, 'Running');
});

test('a recorded result counts only for the tree it ran on, and a check not selected is not a result', () => {
  const gates = [
    { stage: 'unit_tests', outcome: 'passed', reason: null, exitCode: 0, durationMs: 900 },
    { stage: 'build', outcome: 'unrun', reason: 'not-selected', exitCode: null, durationMs: null },
  ];
  assert.equal(checkState('unit_tests', { running: null, output: null, latest: { current: true, finishedAt: null, gates } }).label, 'Passed');
  assert.equal(checkState('build', { running: null, output: null, latest: { current: true, finishedAt: null, gates } }).label, 'Not run');
  const stale = checkState('unit_tests', { running: null, output: null, latest: { current: false, finishedAt: null, gates } });
  assert.equal(stale.label, 'Passed earlier · needs recheck');
  assert.equal(stale.tone, 'warning');
});

test('Ask AI to fix drafts the observed failure and asks for approval before any change', () => {
  const text = checkFixRequest(output('failed'), { root: '/work/demo', branch: 'main' });
  assert.match(text, /^The "Unit tests" check failed \(exit code 1\) running `node check\.mjs` in \/work\/demo on branch main\./);
  assert.match(text, /```\nFAIL expected ok\.txt\n```/);
  assert.match(text, /Do not change any file until I approve it\.$/);
});
