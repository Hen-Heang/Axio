import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isTransientRenameError, replaceFile } from '../lib/server/replace-file';

const failure = (code: string) => Object.assign(new Error(code), { code });

test('a transient Windows rename failure is retried with a growing delay', async () => {
  const waits: number[] = [];
  let calls = 0;
  await replaceFile('from', 'to', {
    stepMs: 10,
    wait: async ms => { waits.push(ms); },
    rename: async () => {
      calls += 1;
      if (calls === 1) throw failure('EPERM');
      if (calls === 2) throw failure('EBUSY');
      if (calls === 3) throw failure('EACCES');
    },
  });
  assert.equal(calls, 4);
  assert.deepEqual(waits, [10, 20, 30]);
});

test('other errors are not retried, and the last transient one is thrown', async () => {
  let calls = 0;
  await assert.rejects(replaceFile('from', 'to', { wait: async () => {}, rename: async () => { calls += 1; throw failure('ENOENT'); } }), { code: 'ENOENT' });
  assert.equal(calls, 1);

  calls = 0;
  await assert.rejects(replaceFile('from', 'to', { attempts: 3, wait: async () => {}, rename: async () => { calls += 1; throw failure('EPERM'); } }), { code: 'EPERM' });
  assert.equal(calls, 3);

  assert.equal(isTransientRenameError(failure('EBUSY')), true);
  assert.equal(isTransientRenameError(new Error('plain')), false);
  assert.equal(isTransientRenameError(null), false);
});

test('on a real file it replaces the target and leaves nothing behind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'replace-file-'));
  try {
    await writeFile(join(dir, 'record.json'), 'old');
    await writeFile(join(dir, 'record.json.tmp'), 'new');
    await replaceFile(join(dir, 'record.json.tmp'), join(dir, 'record.json'));
    assert.equal(await readFile(join(dir, 'record.json'), 'utf8'), 'new');
    assert.deepEqual(await readdir(dir), ['record.json']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
