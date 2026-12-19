import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * `ax migrate` at the command level.
 *
 * It is the one AX command that removes a file, so what is checked here is the
 * shape of the contract a person relies on: a preview that changes nothing, an
 * explicit `--write`, and an edited skill that survives both.
 *
 * The starting point is the frozen 0.1.0 workspace under the harness fixtures,
 * so these tests migrate a real artifact of the previous version.
 */

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const fixture = join(repositoryRoot, 'harness', 'tests', 'fixtures', 'legacy-claude');
const tsx = import.meta.resolve('tsx');

function run(...args: string[]) {
  return spawnSync(process.execPath, ['--import', tsx, entry, ...args], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: { ...process.env, npm_lifecycle_event: '' },
  });
}

/** A project as AX 0.1.0 left it. */
function legacyProject(t: { after(fn: () => unknown): void }): string {
  const base = mkdtempSync(join(tmpdir(), 'ax-migrate-cli-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'legacy-demo');
  mkdirSync(root);
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));
  cpSync(fixture, join(root, '.claude'), { recursive: true });
  rmSync(join(root, '.claude', 'README.md'));
  return root;
}

const skills = (root: string) => readdirSync(join(root, '.claude', 'skills')).sort();

const LEGACY = ['ax-task', 'code-review', 'debug', 'dev-plan', 'develop', 'ui-review', 'verify'];
const CURRENT = ['ax-debug', 'ax-deploy', 'ax-dev', 'ax-doc', 'ax-finish', 'ax-git', 'ax-plan', 'ax-pr', 'ax-review', 'ax-task', 'ax-ui-review', 'ax-verify'];

test('previewing a migration lists the renames and writes nothing', t => {
  const root = legacyProject(t);
  const result = run('migrate', root);

  assert.equal(result.status, 0, result.stderr);
  for (const line of ['/dev-plan', '/ax-plan', '/develop', '/ax-dev', '/verify', '/ax-verify']) {
    assert.ok(result.stdout.includes(line), `the preview omits ${line}`);
  }
  assert.match(result.stdout, /Nothing was written/);
  assert.deepEqual(skills(root), LEGACY, 'the preview changed the workspace');
});

test('--write applies the rename and is idempotent afterwards', t => {
  const root = legacyProject(t);

  const applied = run('migrate', '--write', root);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(skills(root), CURRENT);

  const again = run('migrate', root);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /Nothing to migrate/);
  assert.deepEqual(skills(root), CURRENT);
});

test('a skill somebody edited survives the migration and is reported', t => {
  const root = legacyProject(t);
  const mine = '---\nname: verify\ndescription: ours\n---\n\n# Ours\n\nRun the staging smoke test.\n';
  writeFileSync(join(root, '.claude', 'skills', 'verify', 'SKILL.md'), mine);

  const result = run('migrate', '--write', root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /legacy skill customized; manual migration required/);

  assert.equal(readFileSync(join(root, '.claude', 'skills', 'verify', 'SKILL.md'), 'utf8'), mine);
  assert.equal(skills(root).includes('ax-verify'), false, 'a stock ax-verify was invented');
  assert.ok(skills(root).includes('ax-dev'), 'the rest of the workspace still migrated');
});

test('a project with no Claude workspace is told so rather than failing', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-migrate-bare-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const result = run('migrate', base);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /nothing to migrate/i);
});

test('migrate takes one directory and rejects an unknown flag', () => {
  assert.equal(run('migrate', 'one', 'two').status, 2);
  assert.equal(run('migrate', '--force').status, 2);
});

test('migrate --help describes the rename without performing one', () => {
  const result = run('migrate', '--help');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: ax migrate/);
  assert.match(result.stdout, /\/ax-plan/);
  assert.match(result.stdout, /preserved|edited/i);
});

test('doctor reports legacy commands without failing the project', t => {
  const root = legacyProject(t);
  assert.equal(run('init', '--write', root).status, 0, 'adoption should succeed');

  // Adoption preserved the legacy workspace, so the diagnostic should now say so.
  const report = run('doctor', join(root, '.ax', 'project.yaml'));
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /Legacy commands detected/);
  // A count of what is on disk, never a claim that the commands are "available".
  assert.match(report.stdout, /ax- commands\s+12 present/);
  assert.match(report.stdout, /\/develop\s+→\s+\/ax-dev/);
  assert.match(report.stdout, /not a fault in the declaration/);
});

test('doctor says nothing about legacy commands for a fresh adoption', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-migrate-fresh-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'fresh-demo');
  mkdirSync(root);
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));

  assert.equal(run('init', '--write', root).status, 0);
  const report = run('doctor', join(root, '.ax', 'project.yaml'));
  assert.equal(report.status, 0, report.stderr);
  assert.equal(report.stdout.includes('Legacy commands detected'), false);
});
