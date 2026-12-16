import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { ensureSpawnHelperExecutable, findPtyRoot } from '../scripts/pty-permissions.mjs';

const posix = process.platform !== 'win32';

async function fakePty(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'pty-perm-'));
  for (const dir of ['prebuilds/darwin-arm64', 'prebuilds/darwin-x64', 'build/Release']) {
    await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, dir, 'spawn-helper'), 'binary');
    await chmod(join(root, dir, 'spawn-helper'), 0o644);
  }
  await writeFile(join(root, 'prebuilds/darwin-arm64/pty.node'), 'binary');
  await chmod(join(root, 'prebuilds/darwin-arm64/pty.node'), 0o644);
  return root;
}

test('a spawn-helper installed without execute permission is made executable', { skip: !posix }, async () => {
  const root = await fakePty();
  try {
    const changed: string[] = ensureSpawnHelperExecutable(root, 'darwin');
    assert.equal(changed.length, 3);
    for (const dir of ['prebuilds/darwin-arm64', 'prebuilds/darwin-x64', 'build/Release']) {
      assert.equal((await stat(join(root, dir, 'spawn-helper'))).mode & 0o777, 0o755);
    }
    // Only spawn-helper is touched.
    assert.equal((await stat(join(root, 'prebuilds/darwin-arm64/pty.node'))).mode & 0o777, 0o644);
    // A second run changes nothing.
    assert.deepEqual(ensureSpawnHelperExecutable(root, 'darwin'), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('execute permission follows the existing read permission', { skip: !posix }, async () => {
  const root = await fakePty();
  try {
    await chmod(join(root, 'build/Release/spawn-helper'), 0o600);
    ensureSpawnHelperExecutable(root, 'linux');
    assert.equal((await stat(join(root, 'build/Release/spawn-helper'))).mode & 0o777, 0o700);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('nothing changes on Windows, or where node-pty has no spawn-helper', { skip: !posix }, async () => {
  const root = await fakePty();
  const empty = await mkdtemp(join(tmpdir(), 'pty-perm-'));
  try {
    assert.deepEqual(ensureSpawnHelperExecutable(root, 'win32'), []);
    assert.equal((await stat(join(root, 'build/Release/spawn-helper'))).mode & 0o777, 0o644);
    assert.deepEqual(ensureSpawnHelperExecutable(empty, 'darwin'), []);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(empty, { recursive: true, force: true });
  }
});

test('the workbench resolves its installed node-pty', () => {
  const root: string | undefined = findPtyRoot();
  assert.ok(root, 'node-pty is a workbench dependency');
});

test('the root install runs the permission script', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.scripts.postinstall, 'node apps/workbench/scripts/pty-permissions.mjs');
});
