import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { FileGate } from '../lib/server/file-gate';
import { SessionManager } from '../lib/server/sessions';
import { WorkbenchStore } from '../lib/server/store';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test('turns on one file run one at a time, in order', async () => {
  const gate = new FileGate('linux');
  const order: string[] = [];
  let inside = 0;
  const turn = (name: string) => gate.run('/home/a.json', async () => {
    inside += 1;
    assert.equal(inside, 1, 'two turns overlapped');
    order.push(`start ${name}`);
    await tick();
    order.push(`end ${name}`);
    inside -= 1;
    return name;
  });
  assert.deepEqual(await Promise.all([turn('read'), turn('rename'), turn('read again')]), ['read', 'rename', 'read again']);
  assert.deepEqual(order, ['start read', 'end read', 'start rename', 'end rename', 'start read again', 'end read again']);
  assert.equal(gate.size, 0, 'a finished file is forgotten');
});

test('different files do not wait for each other', async () => {
  const gate = new FileGate('linux');
  let releaseA!: () => void;
  const a = gate.run('/home/a.json', () => new Promise<void>(done => { releaseA = done; }));
  await tick();
  assert.equal(await gate.run('/home/b.json', async () => 'b'), 'b');
  releaseA();
  await a;
});

test('a failed turn passes its error on and does not block the next one', async () => {
  const gate = new FileGate('linux');
  const failed = gate.run('/home/a.json', async () => { throw new Error('EPERM'); });
  const next = gate.run('/home/a.json', async () => 'next');
  await assert.rejects(failed, /EPERM/);
  assert.equal(await next, 'next');
});

test('on Windows the same file in a different case is the same file', async () => {
  const gate = new FileGate('win32');
  let inside = 0;
  const turn = (file: string) => gate.run(file, async () => {
    inside += 1;
    assert.equal(inside, 1, 'two turns on one Windows file overlapped');
    await tick();
    inside -= 1;
  });
  await Promise.all([turn('C:\\Home\\Sessions\\A.json'), turn('c:\\home\\sessions\\a.json')]);
});

test('a session keeps saving while the same record is read continuously', async () => {
  // The intermittent "could not be saved" failure: on Windows a rename onto a record
  // failed while the process itself had that record open for a read.
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-gate-')));
  try {
    const repo = join(base, 'repo');
    await mkdir(repo, { recursive: true });
    await writeFile(join(repo, 'AGENTS.md'), '# rules\n');
    const store = new WorkbenchStore(join(base, 'home'));
    const project = await store.addProject({ root: repo, name: 'Orders' });
    assert.ok(project.ok);
    const task = await store.createTask({ projectId: project.value.id, title: 'Cancel orders' });
    assert.ok(task.ok);
    const started = await new SessionManager(store).start({ taskId: task.value.id, provider: 'manual', prompt: 'Investigate.' });
    assert.ok(started.ok);
    const id = started.value.id;

    let writing = true;
    let last = '';
    const readFailures: string[] = [];
    const reader = async () => {
      while (writing) {
        const read = await store.getSession(id);
        if (!read.ok) readFailures.push(read.error.message);
      }
    };
    const writer = async () => {
      try {
        for (let index = 0; index < 150; index += 1) {
          last = new Date(Date.UTC(2030, 0, 1, 0, 0, index)).toISOString();
          const saved = await store.updateSession(id, current => ({ ...current, updatedAt: last }));
          assert.ok(saved.ok, `write ${index}: ${!saved.ok && saved.error.message}`);
        }
      } finally {
        writing = false;
      }
    };
    await Promise.all([writer(), reader(), reader(), reader()]);
    assert.deepEqual(readFailures, []);
    const final = await store.getSession(id);
    assert.ok(final.ok);
    assert.equal(final.value.updatedAt, last);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
