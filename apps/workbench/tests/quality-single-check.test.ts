import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { qualityPlanView, runTaskQuality } from '../lib/server/quality-run';
import { WorkbenchStore } from '../lib/server/store';

/*
 * One project check, run for real against a synthetic repository: only its own command
 * runs, the others are recorded as unrun, and the run can never be a pass.
 */
async function fixture() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-single-check-')));
  const root = join(base, 'repo');
  await mkdir(join(root, '.ax'), { recursive: true });
  const declaration = await readFile(new URL('../../../.ax/project.yaml', import.meta.url), 'utf8');
  await writeFile(join(root, '.ax', 'project.yaml'), declaration
    .replace('build: npm run build', 'build: node build.mjs')
    .replace('lint: npm run lint', 'lint: node build.mjs')
    .replace('typecheck: npm run typecheck', 'typecheck: node build.mjs')
    .replace('test: npm test', 'test: node check.mjs')
    .replace(/^(  (?:integration_tests|security):) true(\r?)$/gm, '$1 false$2'));
  await writeFile(join(root, '.gitignore'), '.ax/runs/\n');
  await writeFile(join(root, 'package.json'), '{"name":"single-check"}');
  await writeFile(join(root, 'build.mjs'), "import { writeFileSync } from 'node:fs';\nwriteFileSync('build.ran', '');\n");
  await writeFile(join(root, 'check.mjs'), "console.log('1 test');\nprocess.exit(process.env.SINGLE_CHECK_FAIL === '1' ? 1 : 0);\n");
  for (const args of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Test'], ['config', 'user.email', 'test@example.invalid'], ['config', 'commit.gpgsign', 'false'], ['add', '--', '.'], ['commit', '-q', '-m', 'initial']]) {
    spawnSync('git', args, { cwd: root });
  }
  const store = new WorkbenchStore(join(base, 'home'));
  const project = await store.addProject({ root, name: 'Single check' });
  assert.ok(project.ok);
  const task = await store.createTask({ projectId: project.value.id, title: 'Run one check' });
  assert.ok(task.ok);
  const view = await qualityPlanView(project.value, store.home);
  assert.ok(view.ok);
  return { base, root, store, taskId: task.value.id, digest: view.digest };
}

test('running only the unit tests runs that command alone and records an incomplete run', async t => {
  const { base, root, store, taskId, digest } = await fixture();
  t.after(() => rm(base, { recursive: true, force: true }));
  const result = await runTaskQuality(store, taskId, digest, { stage: 'unit_tests', env: { ...process.env } });
  assert.ok(result.ok, JSON.stringify(!result.ok && result.error));
  assert.equal(result.value.finalStatus, 'incomplete', 'one passing check never passes the run');
  assert.equal(existsSync(join(root, 'build.ran')), false, 'build did not run');
  const unit = result.value.output.find(gate => gate.stage === 'unit_tests')!;
  assert.equal(unit.outcome, 'passed');
  assert.equal(unit.exitCode, 0);
  assert.equal(unit.command, 'node check.mjs');
  assert.ok(unit.durationMs !== null && unit.startedAt && unit.finishedAt);
  assert.match(unit.tail, /1 test/);
  assert.deepEqual(result.value.output.filter(gate => gate.reason === 'not-selected').map(gate => gate.stage).sort(), ['build', 'lint', 'typecheck']);
  assert.equal(result.value.context.branch, 'main');
  assert.equal(result.value.context.only, 'unit_tests');
  assert.equal(result.value.context.root, root);
});

test('a failing check fails the run; an unknown or command-less check is refused', async t => {
  const { base, store, taskId, digest } = await fixture();
  t.after(() => rm(base, { recursive: true, force: true }));
  const failed = await runTaskQuality(store, taskId, digest, { stage: 'unit_tests', env: { ...process.env, SINGLE_CHECK_FAIL: '1' } });
  assert.ok(failed.ok);
  assert.equal(failed.value.finalStatus, 'fail');
  assert.equal(failed.value.output.find(gate => gate.stage === 'unit_tests')?.exitCode, 1);

  for (const stage of ['review', 'deploy', '../x', 42]) {
    const refused = await runTaskQuality(store, taskId, digest, { stage });
    assert.equal(refused.ok, false, `stage ${String(stage)} is refused`);
  }
});
