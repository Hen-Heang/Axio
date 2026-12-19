import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * `ax claude-skill` writes outside any repository, so these tests are careful to
 * point it at a temporary directory every time. Nothing here may touch the
 * developer's own `~/.claude`, which is why `--config-dir` exists at all.
 */

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const tsx = import.meta.resolve('tsx');

function run(...args: string[]) {
  return spawnSync(process.execPath, ['--import', tsx, entry, ...args], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: { ...process.env, npm_lifecycle_event: '' },
  });
}

function config(t: { after(fn: () => unknown): void }): string {
  const base = mkdtempSync(join(tmpdir(), 'ax-skill-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
}

const skillFile = (directory: string) => join(directory, 'skills', 'ax-init', 'SKILL.md');

test('previewing the skill install writes nothing', t => {
  const directory = config(t);
  const result = run('claude-skill', '--config-dir', directory);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /State: not installed/);
  assert.match(result.stdout, /Nothing was written/);
  assert.deepEqual(readdirSync(directory), [], 'a preview creates no directory either');
});

test('installing writes the skill where the client will find it', t => {
  const directory = config(t);
  const result = run('claude-skill', '--write', '--config-dir', directory);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Installed:/);
  assert.match(result.stdout, /\/ax-init/);

  const contents = readFileSync(skillFile(directory), 'utf8');
  assert.match(contents, /^---\nname: ax-init\n/);
  assert.match(contents, /ax init --write/);

  // Installing twice is not an error and does not rewrite the file.
  const again = run('claude-skill', '--write', '--config-dir', directory);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /Already up to date/);
});

test('a skill file that differs is kept until --force is given', t => {
  const directory = config(t);
  mkdirSync(join(directory, 'skills', 'ax-init'), { recursive: true });
  writeFileSync(skillFile(directory), '# my own version\n');

  const kept = run('claude-skill', '--write', '--config-dir', directory);
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(kept.stdout, /Kept the existing file/);
  assert.equal(readFileSync(skillFile(directory), 'utf8'), '# my own version\n');

  const forced = run('claude-skill', '--write', '--force', '--config-dir', directory);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(forced.stdout, /Replaced:/);
  assert.match(readFileSync(skillFile(directory), 'utf8'), /name: ax-init/);
});

test('the skill command takes no positional arguments', () => {
  assert.equal(run('claude-skill', 'somewhere').status, 2);
});

test('adoption writes the full Claude workspace, and re-adoption replaces none of it', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-pack-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'pack-service');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));

  assert.equal(run('init', '--write', projectRoot).status, 0);

  const claude = join(projectRoot, '.claude');
  assert.deepEqual(
    readdirSync(claude).sort(),
    ['.gitignore', 'CLAUDE.md', 'agents', 'config', 'docs', 'rules', 'settings.json', 'skills'],
  );
  assert.deepEqual(
    readdirSync(join(claude, 'skills')).sort(),
    ['ax-debug', 'ax-deploy', 'ax-dev', 'ax-doc', 'ax-finish', 'ax-git', 'ax-plan', 'ax-pr', 'ax-review', 'ax-task', 'ax-ui-review', 'ax-verify'],
  );

  // A new adoption generates the namespaced commands and none of the old names.
  for (const legacy of ['dev-plan', 'develop', 'debug', 'code-review', 'ui-review', 'verify']) {
    assert.equal(
      existsSync(join(claude, 'skills', legacy)),
      false,
      `a new adoption should not generate ${legacy}`,
    );
  }
  for (const command of readdirSync(join(claude, 'skills'))) {
    const contents = readFileSync(join(claude, 'skills', command, 'SKILL.md'), 'utf8');
    assert.match(contents, new RegExp(`^---\\nname: ${command}\\n`), `${command} frontmatter`);
    assert.match(contents, /^description: \S.*$/m, `${command} description`);
  }

  // Byte-for-byte preservation of whatever the person put there afterwards.
  const mine = '# my notes\n';
  writeFileSync(join(claude, 'CLAUDE.md'), mine);
  assert.equal(run('init', '--write', projectRoot).status, 0);
  assert.equal(readFileSync(join(claude, 'CLAUDE.md'), 'utf8'), mine);
});
