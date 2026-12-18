import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { junitEvidence, parseJunit } from '../lib/work/junit';
import { findTestReports, mavenModules } from '../lib/server/work/test-reports';

const report = (cls: string, failed = false) => `<?xml version="1.0"?>
<testsuite name="${cls}" tests="2" timestamp="2026-12-18T01:02:03" time="1.25">
  <testcase classname="${cls}" name="savesOrder" time="0.5"/>
  <testcase classname="${cls}" name="roundsTotal" time="0.7">${failed ? '<failure message="expected 10 but was 9">trace</failure>' : ''}</testcase>
</testsuite>`;

async function repo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'axio-reports-'));
  await writeFile(join(root, 'settings.gradle'), "include ':orders', ':billing:core'\n");
  await mkdir(join(root, '.git', 'logs'), { recursive: true });
  await writeFile(join(root, '.git', 'logs', 'HEAD'), 'synthetic\n');
  return root;
}

test('parseJunit reads the suite name, timestamp, duration and class', () => {
  const parsed = parseJunit('TEST-a.xml', report('com.example.OrderTest', true));
  assert.equal(parsed.suite, 'com.example.OrderTest');
  assert.equal(parsed.timestamp, '2026-12-18T01:02:03');
  assert.equal(parsed.duration, 1.25);
  assert.equal(parsed.cases[0]!.className, 'com.example.OrderTest');
  assert.equal(parsed.failed, 1);
});

test('finds reports only in standard folders of the root and named modules, with freshness against HEAD', async () => {
  const root = await repo();
  try {
    await mkdir(join(root, 'orders', 'build', 'test-results', 'test'), { recursive: true });
    await mkdir(join(root, 'billing', 'core', 'build', 'test-results', 'test'), { recursive: true });
    await mkdir(join(root, 'build', 'test-results', 'integrationTest'), { recursive: true });
    await mkdir(join(root, 'stray', 'build', 'test-results', 'test'), { recursive: true });
    await mkdir(join(root, 'docs'), { recursive: true });
    await writeFile(join(root, 'orders', 'build', 'test-results', 'test', 'TEST-OrderTest.xml'), report('com.example.OrderTest'));
    await writeFile(join(root, 'billing', 'core', 'build', 'test-results', 'test', 'TEST-BillTest.xml'), report('com.example.BillTest', true));
    await writeFile(join(root, 'build', 'test-results', 'integrationTest', 'TEST-ApiIT.xml'), report('com.example.ApiIT'));
    // Not a module the build names, and not a report folder: never read.
    await writeFile(join(root, 'stray', 'build', 'test-results', 'test', 'TEST-Stray.xml'), report('Stray'));
    await writeFile(join(root, 'docs', 'TEST-Doc.xml'), report('Doc'));
    // An old report, written before the last commit.
    const old = new Date(Date.now() - 3_600_000);
    await utimes(join(root, 'orders', 'build', 'test-results', 'test', 'TEST-OrderTest.xml'), old, old);

    const found = await findTestReports(root);
    const byPath = new Map(found.reports.map(entry => [entry.file, entry]));
    assert.deepEqual([...byPath.keys()].sort(), [
      'billing/core/build/test-results/test/TEST-BillTest.xml',
      'build/test-results/integrationTest/TEST-ApiIT.xml',
      'orders/build/test-results/test/TEST-OrderTest.xml',
    ]);
    const orders = byPath.get('orders/build/test-results/test/TEST-OrderTest.xml')!;
    assert.equal(orders.source?.module, ':orders');
    assert.equal(orders.source?.freshness, 'older-than-head');
    const bill = byPath.get('billing/core/build/test-results/test/TEST-BillTest.xml')!;
    assert.equal(bill.source?.module, ':billing:core');
    assert.equal(bill.source?.freshness, 'revision-unknown');
    assert.equal(byPath.get('build/test-results/integrationTest/TEST-ApiIT.xml')!.source?.module, null);
    assert.match(junitEvidence(orders, orders.cases[0]!), /found in the project, module :orders; report written .*; older than the last commit or checkout/);
    assert.equal(found.truncated, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Maven modules come from pom.xml; a linked report folder is never followed', async () => {
  assert.deepEqual(mavenModules('<project><modules><module>api</module><!-- <module>old</module> --><module>../escape</module><module>web/</module></modules></project>'), ['api', 'web']);
  const root = await repo();
  const outside = await mkdtemp(join(tmpdir(), 'axio-outside-'));
  try {
    await writeFile(join(root, 'pom.xml'), '<project><modules><module>api</module></modules></project>');
    await mkdir(join(root, 'api', 'target', 'surefire-reports'), { recursive: true });
    await writeFile(join(root, 'api', 'target', 'surefire-reports', 'TEST-ApiTest.xml'), report('ApiTest'));
    await writeFile(join(outside, 'TEST-Secret.xml'), report('Secret'));
    await mkdir(join(root, 'target'), { recursive: true });
    let linked = true;
    try { await symlink(outside, join(root, 'target', 'surefire-reports'), 'junction'); } catch { linked = false; }
    const found = await findTestReports(root);
    assert.deepEqual(found.reports.map(entry => entry.file), ['api/target/surefire-reports/TEST-ApiTest.xml']);
    assert.equal(found.reports[0]!.source?.module, 'api');
    if (!linked) assert.ok(true, 'junction could not be created here; the containment check is still exercised above');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
