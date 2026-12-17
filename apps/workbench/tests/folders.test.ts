import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { listFolders, startingPlaces } from '../lib/server/folders';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-folders-')));
test.after(() => rm(base, { recursive: true, force: true }));

test('a folder lists its folders by name, never files, hidden folders or links', async () => {
  const root = join(base, 'list');
  await mkdir(join(root, 'olv-root', '.git'), { recursive: true });
  await mkdir(join(root, 'saas-ucm'));
  await mkdir(join(root, 'project10'));
  await mkdir(join(root, 'project9'));
  await mkdir(join(root, '.ssh'));
  await mkdir(join(root, 'node_modules'));
  await writeFile(join(root, 'notes.txt'), 'secret');
  try {
    await symlink(join(root, 'saas-ucm'), join(root, 'linked'), 'junction');
  } catch {
    // Links may be unavailable; the rest of the test still applies.
  }
  const result = await listFolders(root);
  assert.ok(result.ok);
  assert.deepEqual(result.value.folders.map(folder => folder.name), ['olv-root', 'project9', 'project10', 'saas-ucm']);
  assert.equal(result.value.folders.find(folder => folder.name === 'olv-root')!.repository, true);
  assert.equal(result.value.folders.find(folder => folder.name === 'saas-ucm')!.repository, false);
  assert.equal(result.value.path, root);
  assert.equal(result.value.parent, base);
  assert.equal(result.value.truncated, false);
});

test('relative, missing, file, network and empty paths are refused', async () => {
  const file = join(base, 'file.txt');
  await writeFile(file, 'x');
  for (const [input, message] of [
    ['relative\\folder', /full path/],
    [join(base, 'missing'), /No folder exists/],
    [file, /file, not a folder/],
    ['', /Choose a folder/],
    [42, /Choose a folder/],
  ] as const) {
    const result = await listFolders(input);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, message);
  }
  const share = await listFolders('\\\\server\\share', 'win32');
  assert.equal(share.ok, false);
});

test('starting places are home and the drives or the root', async () => {
  const posix = await startingPlaces('linux', '/home/me');
  assert.deepEqual(posix.folders.map(folder => folder.path), ['/home/me', '/']);
  assert.equal(posix.path, null);
});

test('the folder browser only reads names: no file contents, no writes, no process, and its route checks access', async () => {
  const code = await readFile(join(appRoot, 'lib/server/folders.ts'), 'utf8');
  assert.doesNotMatch(code, /\b(readFile|createReadStream|open|writeFile|appendFile|rename|unlink|rm|rmdir|mkdir|copyFile|truncate|chmod)\s*\(/, 'folders.ts reads or writes a file');
  assert.doesNotMatch(code, /node:child_process/, 'folders.ts starts a process');
  const route = await readFile(join(appRoot, 'app/api/folders/route.ts'), 'utf8');
  assert.match(route, /refused\(request\)/, 'the folders route skips the access check');
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/, 'the folders route accepts a write');
});
