import assert from 'node:assert/strict';
import test from 'node:test';
import { checkOutcome, evidenceCategory, evidenceText, failureLines, investigateRequest, latestRuns, tail } from '../lib/verify-checks';
import type { ServiceView } from '../lib/services-view';

const run = (over: Partial<ServiceView>): ServiceView => ({
  id: 'svc-1', projectId: 'p1', actionId: 'gradle:test', kind: 'test', label: 'Test', display: 'gradlew.bat test', service: false,
  state: 'finished', port: null, portConfirmed: false, url: null, startedAt: '2026-12-18T01:00:00Z', endedAt: '2026-12-18T01:01:00Z', exitCode: 0, message: null, ...over,
});

test('the outcome comes from the exit code Axio recorded, never from the output text', () => {
  assert.equal(checkOutcome(null), 'not-run');
  assert.equal(checkOutcome(run({})), 'passed');
  assert.equal(checkOutcome(run({ exitCode: 1, state: 'failed' })), 'failed');
  assert.equal(checkOutcome(run({ exitCode: 1 })), 'failed');
  assert.equal(checkOutcome(run({ state: 'running', exitCode: null })), 'running');
  assert.equal(checkOutcome(run({ state: 'stopped', exitCode: null })), 'stopped');
});

test('the latest run of each check is used, services and other projects are left out', () => {
  const runs = latestRuns([
    run({ id: 'a', startedAt: '2026-12-18T01:00:00Z' }), run({ id: 'b', startedAt: '2026-12-18T02:00:00Z' }),
    run({ id: 'c', projectId: 'p2' }), run({ id: 'd', actionId: 'gradle:bootRun', service: true }),
  ], 'p1');
  assert.deepEqual([...runs.keys()], ['gradle:test']);
  assert.equal(runs.get('gradle:test')!.id, 'b');
});

test('failures are found by line, and the tail keeps the end of the output', () => {
  const log = 'Task :test\nOrderTest > rounds() FAILED\n    java.lang.AssertionError: expected 10\n3 tests completed, 1 failed\nBUILD FAILED in 4s\n';
  assert.deepEqual(failureLines(log), [1, 2, 4]);
  assert.equal(tail(log, 2), '3 tests completed, 1 failed\nBUILD FAILED in 4s');
});

test('evidence names the exact command and exit code, filed as a test or build result only', () => {
  assert.equal(evidenceCategory({ kind: 'test', id: 'gradle:orders:test' }), 'junit');
  assert.equal(evidenceCategory({ kind: 'build', id: 'gradle:build' }), 'gradle-build');
  assert.equal(evidenceCategory({ kind: 'build', id: 'maven:package' }), 'maven-build');
  assert.equal(evidenceCategory({ kind: 'test', id: 'node:test' }), undefined);
  const text = evidenceText({ display: 'gradlew.bat :orders:test' }, run({}), 'BUILD SUCCESSFUL in 3s\n');
  assert.match(text, /^gradlew\.bat :orders:test — exit code 0, finished 2026-12-18T01:01:00Z \(run from Axio Verify\)/);
  assert.match(text, /BUILD SUCCESSFUL/);
});

test('the investigation request is a draft that asks before any change', () => {
  const draft = investigateRequest({ display: 'gradlew.bat test' }, run({ exitCode: 1 }), 'FAILED\n', 'C:\\work\\demo');
  assert.match(draft, /failed \(exit code 1\) in C:\\work\\demo/);
  assert.match(draft, /Do not change any file until I approve it\./);
});
