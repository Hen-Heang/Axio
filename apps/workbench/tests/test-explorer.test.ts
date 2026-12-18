import assert from 'node:assert/strict';
import test from 'node:test';
import { explore, totalsLabel } from '../lib/test-explorer';
import type { JunitReport } from '../lib/work/junit';

const report = (suite: string, module: string | null, cases: JunitReport['cases'], freshness: 'older-than-head' | 'revision-unknown' = 'revision-unknown'): JunitReport => ({
  file: `TEST-${suite}.xml`, suite, cases,
  passed: cases.filter(entry => entry.outcome === 'passed').length,
  failed: cases.filter(entry => entry.outcome === 'failed').length,
  skipped: cases.filter(entry => entry.outcome === 'skipped').length,
  source: { path: `${module ? `${module}/` : ''}build/test-results/test/TEST-${suite}.xml`, module, modifiedAt: '2026-12-18T01:00:00.000Z', freshness },
});

const api = {
  projectId: 'api', name: 'Demo API', truncated: false, error: null,
  reports: [
    report('OrderTest', 'orders', [{ name: 'OrderTest.saves', outcome: 'passed' }, { name: 'OrderTest.rounds', outcome: 'failed', message: 'expected 10 but was 9' }]),
    report('AppTest', null, [{ name: 'AppTest.boots', outcome: 'passed' }], 'older-than-head'),
    report('UserTest', 'users', [{ name: 'UserTest.skips', outcome: 'skipped' }, { name: 'UserTest.finds', outcome: 'passed' }]),
  ],
};
const web = { projectId: 'web', name: 'Demo web', truncated: false, error: 'The project folder is missing or has moved.', reports: [] };

test('reports group by repository, module and suite, failures first, freshness kept', () => {
  const [first, second] = explore([api, web]);
  assert.equal(first!.name, 'Demo API');
  assert.deepEqual(first!.totals, { passed: 3, failed: 1, skipped: 1 });
  assert.deepEqual(first!.modules.map(part => part.name), ['orders', 'Root build', 'users'], 'a module with failures first, then the root build');
  const orders = first!.modules[0]!.suites[0]!;
  assert.deepEqual(orders.cases.map(entry => entry.outcome), ['failed', 'passed']);
  assert.equal(orders.freshness, 'revision-unknown');
  assert.equal(first!.modules[1]!.suites[0]!.freshness, 'older-than-head');
  assert.equal(second!.error, 'The project folder is missing or has moved.');
  assert.deepEqual(second!.modules, []);
  assert.equal(totalsLabel(first!.totals), '1 failed · 3 passed · 1 skipped');
});

test('filters by outcome and name drop empty suites and modules', () => {
  const [failed] = explore([api], 'failed');
  assert.deepEqual(failed!.modules.map(part => part.name), ['orders']);
  assert.deepEqual(failed!.totals, { passed: 0, failed: 1, skipped: 0 });
  const [named] = explore([api], 'all', 'usertest');
  assert.deepEqual(named!.modules.map(part => part.name), ['users']);
  const [none] = explore([api], 'all', 'nothing-matches');
  assert.deepEqual(none!.modules, []);
});
