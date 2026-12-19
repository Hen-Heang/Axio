import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { WorkbenchProject } from '@ax-harness/core';
import { commit, readChanges, readFileDiff, stage, unstage } from '../lib/server/git-commit';

/*
 * Stage, unstage and commit in real scratch repositories: exact files only, the index
 * kept as found, a commit only of what the person confirmed, hooks running without
 * Axio's token, and nothing that discards work.
 */

const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-git-commit-')));
const home = join(base, 'home');
await mkdir(home);
test.after(() => rm(base, { recursive: true, force: true }));
let counter = 0;

const git = (root: string, ...args: string[]) => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

async function repo(): Promise<{ root: string; project: WorkbenchProject }> {
  counter += 1;
  const root = join(base, `repo ${counter}`);
  await mkdir(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio Test');
  git(root, 'config', 'user.email', 'axio@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(root, 'app.ts'), 'export const a = 1;\n');
  await writeFile(join(root, 'notes.md'), 'notes\n');
  git(root, 'add', '--', 'app.ts', 'notes.md');
  git(root, 'commit', '-q', '-m', 'initial');
  return { root, project: { id: `p${counter}`, name: 'Repo', root, createdAt: '', updatedAt: '' } as unknown as WorkbenchProject };
}

test('stage and unstage exactly the chosen files; the working tree never changes', async () => {
  const { root, project } = await repo();
  await writeFile(join(root, 'app.ts'), 'export const a = 2;\n');
  await writeFile(join(root, 'notes.md'), 'more notes\n');
  await writeFile(join(root, 'new file.ts'), 'new\n');
  await writeFile(join(root, '.env'), 'SECRET=synthetic\n');

  const read = await readChanges(project, home);
  assert.ok(read.ok);
  assert.deepEqual(read.value.files.map(file => file.path).sort(), ['.env', 'app.ts', 'new file.ts', 'notes.md']);
  assert.equal(read.value.files.find(file => file.path === '.env')!.secret, true);

  const staged = await stage(project, home, ['app.ts', 'new file.ts']);
  assert.ok(staged.ok, JSON.stringify(staged));
  assert.deepEqual(staged.value.staged, ['app.ts', 'new file.ts']);
  assert.equal(git(root, 'diff', '--cached', '--name-only'), 'app.ts\nnew file.ts');

  for (const [paths, pattern] of [
    [['.env'], /credential/],
    [['unchanged.ts'], /no changes/],
    [['*'], /no changes/],
    [['../outside.ts'], /no changes/],
    [[], /Choose/],
  ] as const) {
    const refused = await stage(project, home, paths);
    assert.equal(refused.ok, false, JSON.stringify(paths));
    assert.match(!refused.ok ? refused.error : '', pattern);
  }
  assert.equal(git(root, 'diff', '--cached', '--name-only'), 'app.ts\nnew file.ts', 'a refused stage changes nothing');

  const back = await unstage(project, home, ['app.ts']);
  assert.ok(back.ok);
  assert.deepEqual(back.value.staged, ['new file.ts']);
  assert.equal(await readFile(join(root, 'app.ts'), 'utf8'), 'export const a = 2;\n', 'unstaging never touches the file');
  assert.equal((await unstage(project, home, ['notes.md'])).ok, false, 'only staged files can be unstaged');
});

test('a commit records only what the person confirmed; anything staged since is refused', async () => {
  const { root, project } = await repo();
  await writeFile(join(root, 'app.ts'), 'export const a = 3;\n');
  await writeFile(join(root, 'notes.md'), 'changed\n');
  const staged = await stage(project, home, ['app.ts']);
  assert.ok(staged.ok);
  const head = staged.value.head;

  // Someone stages another file outside Axio: the confirmed list no longer matches.
  git(root, 'add', '--', 'notes.md');
  const refused = await commit(project, home, { message: 'Bump a', staged: ['app.ts'], head });
  assert.equal(refused.ok, false);
  assert.match(!refused.ok ? refused.error : '', /changed since you reviewed/);
  assert.equal(git(root, 'rev-parse', 'HEAD'), head, 'nothing was committed');
  assert.equal(git(root, 'diff', '--cached', '--name-only'), 'app.ts\nnotes.md', 'the index stays as found');

  // Confirming both, as staged, commits both and leaves unstaged work alone.
  await writeFile(join(root, 'extra.ts'), 'not staged\n');
  const done = await commit(project, home, { message: 'Bump a\n\nAnd notes.', staged: ['notes.md', 'app.ts'], head });
  assert.ok(done.ok, JSON.stringify(done));
  assert.notEqual(done.value.head, head);
  assert.deepEqual(done.value.files, ['app.ts', 'notes.md']);
  assert.equal(git(root, 'log', '-1', '--format=%B'), 'Bump a\n\nAnd notes.');
  assert.equal(git(root, 'show', '--name-only', '--format=', 'HEAD'), 'app.ts\nnotes.md');
  assert.equal(git(root, 'status', '--porcelain'), '?? extra.ts');

  // A stale HEAD, an empty message and nothing staged are refused.
  await writeFile(join(root, 'app.ts'), 'export const a = 4;\n');
  assert.ok((await stage(project, home, ['app.ts'])).ok);
  assert.match(((await commit(project, home, { message: 'x', staged: ['app.ts'], head })) as { error: string }).error, /HEAD moved/);
  assert.match(((await commit(project, home, { message: '  ', staged: ['app.ts'], head: done.value.head })) as { error: string }).error, /message/);
  assert.equal((await commit(project, home, { message: 'x', staged: [], head: done.value.head })).ok, false);
});

test('hooks run without Axio\'s token or API keys, and a refusing hook stops the commit with its output', async () => {
  const { root, project } = await repo();
  const hook = join(root, '.git', 'hooks', 'pre-commit');
  await writeFile(hook, '#!/bin/sh\nif [ -n "$AX_WORKBENCH_TOKEN" ] || [ -n "$ANTHROPIC_API_KEY" ]; then echo "leaked"; exit 1; fi\nif [ -f block ]; then echo "blocked by hook"; exit 1; fi\nexit 0\n');
  await chmod(hook, 0o755);
  const saved = { token: process.env['AX_WORKBENCH_TOKEN'], key: process.env['ANTHROPIC_API_KEY'] };
  process.env['AX_WORKBENCH_TOKEN'] = 'synthetic-token';
  process.env['ANTHROPIC_API_KEY'] = 'synthetic-key';
  try {
    await writeFile(join(root, 'app.ts'), 'export const a = 5;\n');
    const first = await stage(project, home, ['app.ts']);
    assert.ok(first.ok);
    const passed = await commit(project, home, { message: 'With hook', staged: ['app.ts'], head: first.value.head });
    assert.ok(passed.ok, JSON.stringify(passed));

    await writeFile(join(root, 'block'), '');
    await writeFile(join(root, 'app.ts'), 'export const a = 6;\n');
    const second = await stage(project, home, ['app.ts']);
    assert.ok(second.ok);
    const blocked = await commit(project, home, { message: 'Blocked', staged: ['app.ts'], head: second.value.head });
    assert.equal(blocked.ok, false);
    assert.match(!blocked.ok ? blocked.error : '', /blocked by hook/);
    assert.equal(git(root, 'diff', '--cached', '--name-only'), 'app.ts', 'a refused commit keeps the index');
  } finally {
    if (saved.token === undefined) delete process.env['AX_WORKBENCH_TOKEN']; else process.env['AX_WORKBENCH_TOKEN'] = saved.token;
    if (saved.key === undefined) delete process.env['ANTHROPIC_API_KEY']; else process.env['ANTHROPIC_API_KEY'] = saved.key;
  }
});

test('a credential file staged elsewhere blocks the commit; a detached HEAD is refused', async () => {
  const { root, project } = await repo();
  await writeFile(join(root, 'id_rsa'), 'synthetic\n');
  git(root, 'add', '--', 'id_rsa');
  const read = await readChanges(project, home);
  assert.ok(read.ok);
  const refused = await commit(project, home, { message: 'oops', staged: ['id_rsa'], head: read.value.head });
  assert.match(!refused.ok ? refused.error : '', /credential/);
  // Axio never hands a credential-like path to Git, so the person unstages it themselves.
  const unstaged = await unstage(project, home, ['id_rsa']);
  assert.match(!unstaged.ok ? unstaged.error : '', /your own Git/);
  git(root, 'restore', '--staged', '--', 'id_rsa');

  git(root, 'checkout', '-q', '--detach');
  await writeFile(join(root, 'app.ts'), 'detached\n');
  const staged = await stage(project, home, ['app.ts']);
  assert.ok(staged.ok);
  const detached = await commit(project, home, { message: 'x', staged: ['app.ts'], head: staged.value.head });
  assert.match(!detached.ok ? detached.error : '', /detached/);
});

test('a changed file’s diff is read for viewing only; secrets, unchanged and unchecked paths are refused', async () => {
  const { root, project } = await repo();
  await writeFile(join(root, 'app.ts'), 'export const a = 2;\n');
  git(root, 'add', '--', 'app.ts');
  await writeFile(join(root, 'app.ts'), 'export const a = 3;\n');
  await writeFile(join(root, 'new.ts'), 'export const n = 1;\n');
  await writeFile(join(root, '.env'), 'SECRET=synthetic\n');
  const indexBefore = git(root, 'diff', '--cached', '--name-only');

  const both = await readFileDiff(project, home, 'app.ts');
  assert.ok(both.ok, JSON.stringify(both));
  assert.match(both.value.staged!.text, /\+export const a = 2;/);
  assert.match(both.value.unstaged!.text, /\+export const a = 3;/);
  const untracked = await readFileDiff(project, home, 'new.ts');
  assert.ok(untracked.ok);
  assert.match(untracked.value.untracked!.text, /\+export const n = 1;/);

  for (const [path, status] of [['.env', 404], ['notes.md', 404], ['../outside', 404], ['', 400], [42, 400]] as const) {
    const refused = await readFileDiff(project, home, path);
    assert.ok(!refused.ok);
    assert.equal(refused.status, status, String(path));
  }
  // Reading never touches the index or the working tree.
  assert.equal(git(root, 'diff', '--cached', '--name-only'), indexBefore);
  assert.equal(await readFile(join(root, 'app.ts'), 'utf8'), 'export const a = 3;\n');
});
