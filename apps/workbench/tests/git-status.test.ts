import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gitArgv } from '@ax-harness/core';
import { parseBranchStatus, statusCounts } from '../lib/git-status';

test('porcelain v2 parses branch, upstream, ahead/behind and each kind of file', () => {
  const output = [
    '# branch.oid 0123456789abcdef0123456789abcdef01234567',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +2 -1',
    '1 M. N... 100644 100644 100644 aaaa bbbb src/staged file.ts',
    '1 .M N... 100644 100644 100644 aaaa bbbb src/changed.ts',
    '1 MM N... 100644 100644 100644 aaaa bbbb both.ts',
    'u UU N... 100644 100644 100644 100644 aaaa bbbb cccc conflict.ts',
    '? notes/new.md',
    '',
  ].join('\0');
  const status = parseBranchStatus(output);
  assert.equal(status.branch, 'main');
  assert.equal(status.upstream, 'origin/main');
  assert.equal(status.ahead, 2);
  assert.equal(status.behind, 1);
  assert.deepEqual(status.files.map(file => file.path), ['src/staged file.ts', 'src/changed.ts', 'both.ts', 'conflict.ts', 'notes/new.md']);
  assert.deepEqual(statusCounts(status.files), { staged: 2, unstaged: 2, untracked: 1, conflicts: 1 });
});

test('a detached HEAD and a repository without commits or upstream', () => {
  assert.deepEqual(parseBranchStatus('# branch.oid (initial)\0# branch.head main\0'), { branch: 'main', detached: false, head: null, upstream: null, ahead: null, behind: null, files: [] });
  const detached = parseBranchStatus('# branch.oid 0123456789abcdef0123456789abcdef01234567\0# branch.head (detached)\0');
  assert.equal(detached.detached, true);
  assert.equal(detached.branch, null);
});

test('the real git output for status-branch parses (scratch repository)', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ax-status-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test'); git('config', 'commit.gpgsign', 'false');
  await writeFile(join(root, 'a.txt'), 'a\n');
  git('add', 'a.txt'); git('commit', '-qm', 'one');
  await writeFile(join(root, 'a.txt'), 'changed\n');
  await writeFile(join(root, 'b.txt'), 'staged\n');
  git('add', 'b.txt');
  await writeFile(join(root, 'c d.txt'), 'new\n');
  const argv = gitArgv({ op: 'status-branch' });
  const status = parseBranchStatus(spawnSync('git', argv, { cwd: root, encoding: 'utf8' }).stdout);
  assert.equal(status.branch, 'main');
  assert.match(status.head ?? '', /^[0-9a-f]{40}$/);
  assert.deepEqual(statusCounts(status.files), { staged: 1, unstaged: 1, untracked: 1, conflicts: 0 });
  assert.ok(status.files.some(file => file.path === 'c d.txt' && file.kind === 'untracked'));
});
