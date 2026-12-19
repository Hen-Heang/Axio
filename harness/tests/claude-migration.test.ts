import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  applyClaudeMigration, claudePack, CLAUDE_SKILL_RENAMES, legacyCommands, migrationSettled,
  planClaudeMigration,
} from '../index.js';

/**
 * Migrating a workspace the previous version generated.
 *
 * The property under test throughout is that a filename proves nothing. AX may move
 * a file only when its bytes are a version AX generated; everything else belongs to
 * whoever wrote it and survives untouched. The fixtures are a real 0.1.0 workspace
 * rather than an approximation, because an approximation would hash differently and
 * the tests would agree with themselves while saying nothing about anybody's project.
 */

const FIXTURE = fileURLToPath(new URL('./fixtures/legacy-claude/', import.meta.url));

const NAME = 'legacy-demo';
const PROFILE = 'java-spring';

async function project(t: { after(fn: () => unknown): void }): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'ax-migrate-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

/** A project as 0.1.0 left it: the old entrypoint and the old command directories. */
async function legacyWorkspace(root: string): Promise<void> {
  await cp(FIXTURE, join(root, '.claude'), { recursive: true });
  await rm(join(root, '.claude', 'README.md'));
}

async function read(root: string, path: string): Promise<string | null> {
  try {
    return await readFile(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

const skills = (root: string) => readdir(join(root, '.claude', 'skills'));

test('the fixtures really are the version the digests describe', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  const plan = await planClaudeMigration(root);
  const recognised = plan.items.filter(item => item.status === 'rename' || item.status === 'rewrite');
  assert.equal(
    recognised.length,
    CLAUDE_SKILL_RENAMES.length + 2,
    'every legacy skill, /ax-task, and the entrypoint should be recognised',
  );
});

test('a legacy workspace is planned as a rename, and the preview writes nothing', async t => {
  const root = await project(t);
  await legacyWorkspace(root);
  const before = (await skills(root)).sort();

  const plan = await planClaudeMigration(root);
  assert.equal(plan.adopted, true);
  assert.equal(migrationSettled(plan), false);

  for (const { from, to } of CLAUDE_SKILL_RENAMES) {
    const item = plan.items.find(entry => entry.label === `/${from}`);
    assert.ok(item, `/${from} was not planned`);
    assert.equal(item.status, 'rename');
    assert.equal(item.target, `.claude/skills/${to}/SKILL.md`);
    assert.equal(item.source, `.claude/skills/${from}/SKILL.md`);
  }

  assert.deepEqual((await skills(root)).sort(), before, 'planning changed the workspace');
});

test('applying the migration produces exactly the commands this version generates', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  const results = await applyClaudeMigration(await planClaudeMigration(root));
  assert.equal(results.every(result => result.outcome !== 'failed'), true, JSON.stringify(results));

  assert.deepEqual(
    (await skills(root)).sort(),
    ['ax-debug', 'ax-deploy', 'ax-dev', 'ax-doc', 'ax-finish', 'ax-git', 'ax-plan', 'ax-pr', 'ax-review', 'ax-task', 'ax-ui-review', 'ax-verify'],
  );

  // Byte-for-byte what a new adoption would have written.
  const generated = new Map(claudePack(NAME, PROFILE).map(file => [file.path, file.contents]));
  for (const [path, contents] of generated) {
    if (!path.endsWith('SKILL.md') && path !== '.claude/CLAUDE.md') continue;
    assert.equal(await read(root, path), contents, path);
  }

  // Running it again is a no-op, not a second migration.
  const settled = await planClaudeMigration(root);
  assert.deepEqual(settled.items, [], 'a migrated workspace still has something to migrate');
});

test('the full cycle stops pointing at commands the migration removed', async t => {
  const root = await project(t);
  await legacyWorkspace(root);
  await applyClaudeMigration(await planClaudeMigration(root));

  const task = await read(root, '.claude/skills/ax-task/SKILL.md') ?? '';
  for (const command of ['/ax-plan', '/ax-dev', '/ax-verify', '/ax-review', '/ax-ui-review']) {
    assert.ok(task.includes(command), `/ax-task does not reference ${command}`);
  }
  for (const stale of ['/dev-plan', '/develop', '/code-review', '/ui-review']) {
    assert.ok(!task.includes(stale), `/ax-task still references ${stale}`);
  }

  const entry = await read(root, '.claude/CLAUDE.md') ?? '';
  assert.ok(entry.includes('/ax-dev'), 'the entrypoint was not rewritten');
  assert.ok(!entry.includes('`/develop`'), 'the entrypoint still lists /develop');
});

test('a customized legacy skill is preserved byte for byte and reported', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  const mine = '---\nname: debug\ndescription: ours\n---\n\n# Our own procedure\n\nAsk Dana first.\n';
  await writeFile(join(root, '.claude', 'skills', 'debug', 'SKILL.md'), mine);

  const plan = await planClaudeMigration(root);
  const item = plan.items.find(entry => entry.label === '/debug');
  assert.ok(item);
  assert.equal(item.status, 'customized');
  assert.match(item.detail, /customized; manual migration required/);

  await applyClaudeMigration(plan);

  assert.equal(await read(root, '.claude/skills/debug/SKILL.md'), mine, 'their work was touched');
  assert.equal(await read(root, '.claude/skills/ax-debug/SKILL.md'), null, 'a stock ax-debug was invented');
  // The rest of the workspace still migrated; one held file does not stop the others.
  assert.equal(await read(root, '.claude/skills/develop/SKILL.md'), null);
  assert.ok(await read(root, '.claude/skills/ax-dev/SKILL.md'));
});

test('a customized /ax-task and entrypoint are left for a person', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  const task = '---\nname: ax-task\ndescription: ours\n---\n\nFollow /develop then /verify.\n';
  await writeFile(join(root, '.claude', 'skills', 'ax-task', 'SKILL.md'), task);
  await writeFile(join(root, '.claude', 'CLAUDE.md'), '# our workspace\n');

  const plan = await planClaudeMigration(root);
  assert.equal(plan.items.find(item => item.label === '/ax-task')?.status, 'customized');
  assert.equal(plan.items.find(item => item.label === '.claude/CLAUDE.md')?.status, 'customized');

  await applyClaudeMigration(plan);
  assert.equal(await read(root, '.claude/skills/ax-task/SKILL.md'), task);
  assert.equal(await read(root, '.claude/CLAUDE.md'), '# our workspace\n');
});

test('a destination that already holds something else blocks that one rename', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  const theirs = '---\nname: ax-dev\ndescription: theirs\n---\n\n# Theirs\n';
  await mkdir(join(root, '.claude', 'skills', 'ax-dev'), { recursive: true });
  await writeFile(join(root, '.claude', 'skills', 'ax-dev', 'SKILL.md'), theirs);

  const plan = await planClaudeMigration(root);
  const item = plan.items.find(entry => entry.label === '/develop');
  assert.equal(item?.status, 'blocked');

  await applyClaudeMigration(plan);
  assert.equal(await read(root, '.claude/skills/ax-dev/SKILL.md'), theirs, 'their file was replaced');
  assert.ok(await read(root, '.claude/skills/develop/SKILL.md'), 'the legacy copy was removed anyway');
});

test('a half-migrated workspace loses only the legacy copy', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  // The new command is already in place and current; the old directory is the leftover.
  const current = claudePack(NAME, PROFILE)
    .find(file => file.path === '.claude/skills/ax-dev/SKILL.md')?.contents ?? '';
  await mkdir(join(root, '.claude', 'skills', 'ax-dev'), { recursive: true });
  await writeFile(join(root, '.claude', 'skills', 'ax-dev', 'SKILL.md'), current);

  const plan = await planClaudeMigration(root);
  const item = plan.items.find(entry => entry.label === '/develop');
  assert.equal(item?.status, 'rename');
  assert.equal(item?.contents, undefined, 'nothing needs writing');

  const results = await applyClaudeMigration(plan);
  assert.equal(results.find(result => result.label === '/develop')?.outcome, 'removed-legacy');
  assert.equal(await read(root, '.claude/skills/ax-dev/SKILL.md'), current);
  assert.equal(await read(root, '.claude/skills/develop/SKILL.md'), null);
});

test('a legacy directory holding anything else keeps that directory', async t => {
  const root = await project(t);
  await legacyWorkspace(root);
  await writeFile(join(root, '.claude', 'skills', 'verify', 'notes.md'), '# mine\n');

  await applyClaudeMigration(await planClaudeMigration(root));

  assert.equal(await read(root, '.claude/skills/verify/SKILL.md'), null, 'our file should be gone');
  assert.equal(await read(root, '.claude/skills/verify/notes.md'), '# mine\n', 'their file survived');
});

test('a workspace checked out with Windows line endings is still recognised', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  // What a commit and a fresh clone do on a machine with core.autocrlf=true.
  for (const command of ['develop', 'verify', 'ax-task']) {
    const path = join(root, '.claude', 'skills', command, 'SKILL.md');
    await writeFile(path, (await readFile(path, 'utf8')).replace(/\n/g, '\r\n'));
  }
  const entry = join(root, '.claude', 'CLAUDE.md');
  await writeFile(entry, (await readFile(entry, 'utf8')).replace(/\n/g, '\r\n'));

  const plan = await planClaudeMigration(root);
  assert.equal(plan.items.find(item => item.label === '/develop')?.status, 'rename');
  assert.equal(plan.items.find(item => item.label === '/verify')?.status, 'rename');
  assert.equal(plan.items.find(item => item.label === '/ax-task')?.status, 'rewrite');
  assert.equal(plan.items.find(item => item.label === '.claude/CLAUDE.md')?.status, 'rewrite');

  await applyClaudeMigration(plan);
  assert.deepEqual(
    (await skills(root)).sort(),
    ['ax-debug', 'ax-deploy', 'ax-dev', 'ax-doc', 'ax-finish', 'ax-git', 'ax-plan', 'ax-pr', 'ax-review', 'ax-task', 'ax-ui-review', 'ax-verify'],
  );
});

test('a command directory counts as a workspace even without an entrypoint', async t => {
  const root = await project(t);
  await legacyWorkspace(root);
  await rm(join(root, '.claude', 'CLAUDE.md'));

  const plan = await planClaudeMigration(root);
  assert.equal(plan.adopted, true, 'legacy commands on disk are a workspace');
  assert.equal(plan.items.some(item => item.label === '/develop'), true);
});

test('the plan counts the namespaced commands it actually found', async t => {
  const root = await project(t);
  await legacyWorkspace(root);

  // Only /ax-task carries the prefix before migrating.
  assert.deepEqual((await planClaudeMigration(root)).present, ['ax-task']);

  await applyClaudeMigration(await planClaudeMigration(root));
  assert.deepEqual((await planClaudeMigration(root)).present, [
    'ax-debug', 'ax-deploy', 'ax-dev', 'ax-doc', 'ax-finish', 'ax-git', 'ax-plan', 'ax-pr', 'ax-review', 'ax-task', 'ax-ui-review', 'ax-verify',
  ]);

  // A directory with no SKILL.md is not a command, whatever it is called.
  await mkdir(join(root, '.claude', 'skills', 'ax-nothing'), { recursive: true });
  assert.equal((await planClaudeMigration(root)).present.includes('ax-nothing'), false);
});

test('a project with no Claude workspace has nothing to migrate', async t => {
  const root = await project(t);
  const plan = await planClaudeMigration(root);

  assert.equal(plan.adopted, false);
  assert.deepEqual(plan.items, []);
  assert.deepEqual(legacyCommands(plan), []);
  assert.deepEqual(await applyClaudeMigration(plan), []);
});

test('a freshly adopted project is never reported as legacy', async t => {
  const root = await project(t);
  await mkdir(join(root, '.claude'), { recursive: true });
  for (const file of claudePack(NAME, PROFILE)) {
    const target = join(root, file.path);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, file.contents);
  }

  const plan = await planClaudeMigration(root);
  assert.equal(plan.adopted, true);
  assert.deepEqual(plan.items, []);
  assert.deepEqual(legacyCommands(plan), []);
});

test('the legacy commands a diagnostic would report are the ones actually present', async t => {
  const root = await project(t);
  await legacyWorkspace(root);
  await rm(join(root, '.claude', 'skills', 'dev-plan'), { recursive: true });
  await rm(join(root, '.claude', 'skills', 'ui-review'), { recursive: true });

  const reported = legacyCommands(await planClaudeMigration(root)).map(rename => rename.from);
  assert.deepEqual(reported, ['develop', 'debug', 'code-review', 'verify']);
});

/** A project as 0.2.0 left it: namespaced commands, no delivery commands. */
const FIXTURE_0_2_0 = fileURLToPath(new URL('./fixtures/claude-0.2.0/', import.meta.url));

test('a 0.2.0 workspace gains the delivery commands without anything else being replaced', async t => {
  const root = await project(t);
  await cp(FIXTURE_0_2_0, join(root, '.claude'), { recursive: true });
  // Somebody's own command at one of the new paths must survive untouched.
  const theirs = '---\nname: ax-pr\ndescription: ours\n---\n\nOur own pull request procedure.\n';
  await mkdir(join(root, '.claude', 'skills', 'ax-pr'), { recursive: true });
  await writeFile(join(root, '.claude', 'skills', 'ax-pr', 'SKILL.md'), theirs);

  const plan = await planClaudeMigration(root);
  const status = (label: string) => plan.items.find(item => item.label === label)?.status;
  assert.equal(status('/ax-git'), 'add');
  assert.equal(status('/ax-deploy'), 'add');
  assert.equal(status('/ax-pr'), 'customized');
  assert.equal(status('/ax-task'), 'rewrite', 'the 0.2.0 /ax-task is recognised by its digest');
  assert.equal(status('.claude/CLAUDE.md'), 'rewrite', 'the 0.2.0 entrypoint is recognised');
  assert.equal(await read(root, '.claude/skills/ax-git/SKILL.md'), null, 'the preview writes nothing');

  const results = await applyClaudeMigration(plan);
  assert.ok(results.every(result => result.outcome !== 'failed'));
  assert.equal(await read(root, '.claude/skills/ax-pr/SKILL.md'), theirs);
  assert.match(await read(root, '.claude/skills/ax-git/SKILL.md') ?? '', /^---\nname: ax-git\n/);
  assert.match(await read(root, '.claude/skills/ax-deploy/SKILL.md') ?? '', /Production is denied/);
  assert.match(await read(root, '.claude/CLAUDE.md') ?? '', /\/ax-git/);
  assert.match(await read(root, '.claude/skills/ax-task/SKILL.md') ?? '', /run \/ax-git when you want to branch/);

  // Running it again finds nothing left to do except the file a person owns.
  const again = await planClaudeMigration(root);
  assert.ok(migrationSettled(again));
  assert.deepEqual(again.items.filter(item => item.status !== 'current').map(item => item.label), ['/ax-pr']);
});

test('an edited 0.2.0 entrypoint is left for a person, and a missing command is still added', async t => {
  const root = await project(t);
  await cp(FIXTURE_0_2_0, join(root, '.claude'), { recursive: true });
  const entry = join(root, '.claude', 'CLAUDE.md');
  const edited = `${await readFile(entry, 'utf8')}\nOur own note.\n`;
  await writeFile(entry, edited);

  const plan = await planClaudeMigration(root);
  assert.equal(plan.items.find(item => item.label === '.claude/CLAUDE.md')?.status, 'customized');
  await applyClaudeMigration(plan);
  assert.equal(await readFile(entry, 'utf8'), edited);
  assert.notEqual(await read(root, '.claude/skills/ax-git/SKILL.md'), null);
});
