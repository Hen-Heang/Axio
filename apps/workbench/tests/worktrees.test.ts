import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { otherWorktrees } from '../lib/server/worktrees';

test('another worktree of the repository is listed with its branch and changed-file count', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-worktrees-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repo = join(base, 'app');
  const home = join(base, 'home');
  await mkdir(repo);
  const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
  git('init', '--quiet', '-b', 'main');
  const project = { schemaVersion: 1 as const, id: 'app', name: 'App', root: repo, addedAt: '2026-12-19T00:00:00.000Z' };

  // Only the registered folder: nothing to say.
  const alone = await otherWorktrees(project, home, [project]);
  assert.deepEqual(alone, { ok: true, worktrees: [] });

  git('worktree', 'add', '--quiet', '-b', 'feat/m1-scaffold', join(base, 'app-m1'));
  await writeFile(join(base, 'app-m1', 'package.json'), '{}\n');
  await writeFile(join(base, 'app-m1', 'index.html'), '<!doctype html>\n');
  const found = await otherWorktrees(project, home, [project]);
  assert.ok(found.ok);
  if (!found.ok) return;
  assert.deepEqual(found.worktrees, [{ path: join(base, 'app-m1'), branch: 'feat/m1-scaffold', changed: 2, projectId: null }]);

  // Once added as a project, it is linked rather than offered again.
  const added = { ...project, id: 'app-m1', root: join(base, 'app-m1') };
  const linked = await otherWorktrees(project, home, [project, added]);
  assert.ok(linked.ok && linked.worktrees[0]!.projectId === 'app-m1');
});
