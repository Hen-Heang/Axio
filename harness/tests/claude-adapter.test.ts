import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import {
  claudeConfigDirectory, claudePack, CLAUDE_SKILL_RENAMES, getAdapter, globalSkillFile, GLOBAL_SKILL,
  GLOBAL_SKILL_PATH, installGlobalSkill, planGlobalSkill,
} from '../index.js';

/**
 * The Claude adapter writes in two places, and they carry different risks.
 *
 * The project pack goes into a repository, where adoption already refuses to replace
 * anything. The global skill goes into somebody's own configuration directory, which
 * they may have arranged themselves and which no version control protects. These
 * tests never touch a real home directory; every path is built from a temporary one.
 */

async function directory(t: { after(fn: () => unknown): void }): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'ax-claude-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

test('the project pack stays inside .claude and names the project', () => {
  const files = claudePack('demo-service', 'nextjs-react');

  assert.ok(files.every(file => file.path.startsWith('.claude/')));
  assert.ok(files.every(file => !file.path.includes('..')));
  assert.ok(files.every(file => file.contents.length > 0 && file.note.length > 0));

  const entry = files.find(file => file.path === '.claude/CLAUDE.md')?.contents ?? '';
  assert.match(entry, /# demo-service — Claude Code workspace/);
  assert.match(entry, /nextjs-react/);
  // The adapter defers to the neutral contract rather than restating it.
  assert.match(entry, /AGENTS\.md/);
  assert.match(entry, /remain authoritative/);
});

test('every generated skill can actually be invoked as one', () => {
  const skills = claudePack('demo', 'nextjs-react').filter(file => file.path.endsWith('SKILL.md'));
  assert.deepEqual(
    skills.map(file => file.path),
    [
      '.claude/skills/ax-plan/SKILL.md', '.claude/skills/ax-dev/SKILL.md',
      '.claude/skills/ax-debug/SKILL.md', '.claude/skills/ax-review/SKILL.md',
      '.claude/skills/ax-ui-review/SKILL.md', '.claude/skills/ax-verify/SKILL.md',
      '.claude/skills/ax-task/SKILL.md', '.claude/skills/ax-git/SKILL.md',
      '.claude/skills/ax-pr/SKILL.md', '.claude/skills/ax-deploy/SKILL.md',
      '.claude/skills/ax-doc/SKILL.md', '.claude/skills/ax-finish/SKILL.md',
    ],
  );

  for (const file of skills) {
    // Frontmatter is what makes the file a command instead of documentation that
    // merely looks like one, and the name must match the directory it lives in.
    const directoryName = file.path.split('/').at(-2);
    assert.match(file.contents, /^---\nname: /, `${file.path} has no frontmatter`);
    assert.match(file.contents, new RegExp(`^name: ${directoryName}$`, 'm'), file.path);
    assert.match(file.contents, /^description: \S.*$/m, `${file.path} has no description`);
  }
});

test('every AX command carries the ax- namespace, and none of the old names survives', () => {
  const files = claudePack('demo', 'nextjs-react');
  const skills = files.filter(file => file.path.endsWith('SKILL.md'));

  for (const file of skills) {
    const directoryName = file.path.split('/').at(-2) ?? '';
    assert.ok(
      directoryName.startsWith('ax-'),
      `${file.path} is a generated command outside the ax- namespace`,
    );
  }

  /*
   * A generic name is a name AX does not own. It can collide with the client's own
   * command or a third party's, and where it does not, a developer still cannot tell
   * which of them answered.
   */
  const stale = ['dev-plan', 'develop', 'debug', 'code-review', 'ui-review', 'verify'];
  for (const file of files) {
    for (const command of stale) {
      // Bounded on both sides: `agents/developer.md` is a link, not a command, and
      // `/ax-debug` must not read as `/debug`.
      const reference = new RegExp(String.raw`(^|[^\w/-])/${command}(?![\w-])`, 'm');
      assert.doesNotMatch(file.contents, reference, `${file.path} still refers to /${command}`);
    }
  }
});

test('the full cycle points at the stages that exist', () => {
  const task = claudePack('demo', 'nextjs-react')
    .find(file => file.path === '.claude/skills/ax-task/SKILL.md')?.contents ?? '';

  for (const command of ['/ax-plan', '/ax-dev', '/ax-verify', '/ax-review', '/ax-ui-review']) {
    assert.ok(task.includes(command), `/ax-task does not reference ${command}`);
  }
  // It stays a staged procedure; namespacing the stages must not turn it into a loop.
  assert.match(task, /not an autonomous loop/);
});

test('the catalog lists exactly the commands the generator writes', () => {
  const definition = getAdapter('claude');
  assert.ok(definition, 'the claude adapter should be registered');

  /*
   * The definition is catalog data the console reads; the generator owns the text.
   * Two lists of the same names is exactly the duplication worth guarding, so this
   * asserts they agree rather than trusting that whoever adds a command updates both.
   */
  const declared = (definition.commands ?? []).filter(command => command.scope === 'project');
  const generated = claudePack('demo', 'nextjs-react')
    .filter(file => file.path.endsWith('SKILL.md'))
    .map(file => file.path.split('/')[2]);

  assert.deepEqual([...declared.map(command => command.name)].sort(), [...generated].sort());
  assert.ok(
    (definition.commands ?? []).every(command => command.name.startsWith(definition.commandPrefix ?? '')),
    'a declared command falls outside the adapter\'s own namespace',
  );

  // The global skill is declared too, and it is not something adoption writes.
  const global = (definition.commands ?? []).filter(command => command.scope === 'global');
  assert.deepEqual(global.map(command => command.name), ['ax-init']);
  assert.equal(generated.includes('ax-init'), false, 'ax-init is installed, not generated');
});

test('every rename the migration performs is recorded in the catalog', () => {
  const definition = getAdapter('claude');
  const declared = new Map(
    (definition?.commands ?? []).flatMap(command => (command.replaces ?? []).map(old => [old, command.name])),
  );
  for (const { from, to } of CLAUDE_SKILL_RENAMES) {
    assert.equal(declared.get(from), to, `the catalog does not record /${from} → /${to}`);
  }
  assert.equal(declared.size, CLAUDE_SKILL_RENAMES.length, 'the catalog records a rename migration does not');
});

test('the generated entrypoint documents the namespaced commands', () => {
  const entry = claudePack('demo', 'nextjs-react')
    .find(file => file.path === '.claude/CLAUDE.md')?.contents ?? '';

  for (const command of [
    '/ax-task', '/ax-plan', '/ax-dev', '/ax-debug', '/ax-review', '/ax-ui-review', '/ax-verify',
  ]) {
    assert.ok(entry.includes(`\`${command}\``), `the entrypoint does not list ${command}`);
  }
  assert.match(entry, /\/ax-task\` is the default/);
});

test('the generated workspace says its rules are not a sandbox', () => {
  const files = claudePack('demo', 'nextjs-react');
  const security = files.find(file => file.path === '.claude/rules/security.md')?.contents ?? '';
  assert.match(security, /not isolation|not a sandbox/);

  const verify = files.find(file => file.path === '.claude/skills/ax-verify/SKILL.md')?.contents ?? '';
  assert.match(verify, /unrun/i);
  assert.match(verify, /Never report unrun or unavailable as passed/);
});

test('generated permissions deny the obvious secret files and destructive git', () => {
  const settings = claudePack('demo', 'nextjs-react')
    .find(file => file.path === '.claude/settings.json')?.contents ?? '';
  const parsed = JSON.parse(settings) as { permissions: { deny: string[] } };

  for (const pattern of ['Read(**/.env)', 'Read(**/*.pem)', 'Read(**/.ssh/**)', 'Bash(git push --force*)']) {
    assert.ok(parsed.permissions.deny.includes(pattern), `${pattern} should be denied`);
  }
});

test('no generated file carries a credential or a personal path', () => {
  const suspicious = /(ghp_|github_pat_|npm_[A-Za-z0-9]{20}|BEGIN [A-Z ]*PRIVATE KEY|C:\\\\Users\\\\)/;
  for (const file of [...claudePack('demo', 'nextjs-react'), { path: GLOBAL_SKILL_PATH, contents: GLOBAL_SKILL }]) {
    assert.doesNotMatch(file.contents, suspicious, `${file.path} looks like it contains a secret`);
  }
});

test('the global skill is a valid skill that describes the AX workflow', () => {
  assert.match(GLOBAL_SKILL, /^---\nname: ax-init\n/);
  assert.match(GLOBAL_SKILL, /^description: \S/m);
  for (const command of ['ax --version', 'ax init', 'ax init --write', 'ax doctor', 'ax validate']) {
    assert.ok(GLOBAL_SKILL.includes(command), `${command} is missing from the skill`);
  }
  // It hands the person the commands adoption just gave them, in the namespace they
  // are actually generated under.
  for (const command of [
    '/ax-task', '/ax-plan', '/ax-dev', '/ax-debug', '/ax-review', '/ax-ui-review', '/ax-verify',
  ]) {
    assert.ok(GLOBAL_SKILL.includes(command), `the global skill does not mention ${command}`);
  }
  // The steps that keep it safe in a repository it has never seen.
  assert.match(GLOBAL_SKILL, /Never overwrite/);
  assert.match(GLOBAL_SKILL, /Do not invent/);
  assert.match(GLOBAL_SKILL, /unknown/);
});

test('the configuration directory comes from the environment before the home directory', () => {
  assert.equal(
    claudeConfigDirectory({ CLAUDE_CONFIG_DIR: join(sep, 'elsewhere', 'config') }, join(sep, 'home', 'someone')),
    join(sep, 'elsewhere', 'config'),
  );
  assert.equal(
    claudeConfigDirectory({}, join(sep, 'home', 'someone')),
    join(sep, 'home', 'someone', '.claude'),
  );
  // An empty value is not a choice, so it does not win.
  assert.equal(
    claudeConfigDirectory({ CLAUDE_CONFIG_DIR: '  ' }, join(sep, 'home', 'someone')),
    join(sep, 'home', 'someone', '.claude'),
  );
  assert.equal(
    globalSkillFile(join(sep, 'c', '.claude')),
    join(sep, 'c', '.claude', 'skills', 'ax-init', 'SKILL.md'),
  );
});

test('installing is idempotent and never silently replaces someone else\'s file', async t => {
  const config = await directory(t);

  const absent = await planGlobalSkill(config);
  assert.equal(absent.state, 'absent');
  assert.equal((await installGlobalSkill(absent)).outcome, 'written');
  assert.equal(await readFile(absent.file, 'utf8'), GLOBAL_SKILL);

  const current = await planGlobalSkill(config);
  assert.equal(current.state, 'current');
  assert.equal((await installGlobalSkill(current)).outcome, 'unchanged');

  // Something else is there now. It might be theirs.
  await writeFile(absent.file, '# mine\n');
  const differs = await planGlobalSkill(config);
  assert.equal(differs.state, 'differs');
  assert.equal((await installGlobalSkill(differs)).outcome, 'kept');
  assert.equal(await readFile(absent.file, 'utf8'), '# mine\n', 'their file survives');

  // Replacing it takes an explicit instruction.
  assert.equal((await installGlobalSkill(differs, { force: true })).outcome, 'replaced');
  assert.equal(await readFile(absent.file, 'utf8'), GLOBAL_SKILL);
});

test('a file appearing between planning and installing is kept, not overwritten', async t => {
  const config = await directory(t);
  const plan = await planGlobalSkill(config);
  assert.equal(plan.state, 'absent');

  await mkdir(join(config, 'skills', 'ax-init'), { recursive: true });
  await writeFile(plan.file, '# written in the gap\n');

  assert.equal((await installGlobalSkill(plan)).outcome, 'kept');
  assert.equal(await readFile(plan.file, 'utf8'), '# written in the gap\n');
});
