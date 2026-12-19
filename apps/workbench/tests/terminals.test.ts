import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { WorkbenchStore } from '../lib/server/store';
import {
  chooseShell, cleanTitle, MAX_INPUT_BYTES, MAX_PER_TASK, MAX_TITLE, MAX_TOTAL, SCROLLBACK_BYTES, TerminalManager,
  type PtyProcess, type PtySpawn, type TaskTerminalEvent, type TerminalMessage,
} from '../lib/server/terminals';
import { inputChunk } from '../lib/terminal-input';

/*
 * Task terminals. Most tests use an in-memory stand-in for node-pty; one starts the
 * fake shell in tests/fixtures through the real pseudoterminal. No real shell runs.
 */

const FAKE_SHELL = fileURLToPath(new URL('./fixtures/fake-shell.mjs', import.meta.url));
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-terminals-')));
// The real terminal's process ends a moment after it is closed, and holds its folder until then.
test.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
let counter = 0;

async function setup() {
  counter += 1;
  const repo = join(base, `repo-${counter}`);
  await mkdir(repo, { recursive: true });
  await writeFile(join(repo, 'AGENTS.md'), '# rules\n');
  const store = new WorkbenchStore(join(base, `home-${counter}`));
  const project = await store.addProject({ root: repo, name: 'Orders' });
  assert.ok(project.ok);
  const task = await store.createTask({ projectId: project.value.id, title: 'Cancel orders' });
  assert.ok(task.ok);
  return { store, repo, taskId: task.value.id, projectId: project.value.id };
}

class FakePty implements PtyProcess {
  static next = 1000;
  readonly pid = FakePty.next++;
  written: string[] = [];
  size: [number, number] | null = null;
  killed = false;
  private data = new Set<(data: string) => void>();
  private exit = new Set<(event: { exitCode: number }) => void>();
  onData(listener: (data: string) => void) { this.data.add(listener); }
  onExit(listener: (event: { exitCode: number }) => void) { this.exit.add(listener); }
  write(data: string) { this.written.push(data); }
  resize(cols: number, rows: number) { this.size = [cols, rows]; }
  kill() { this.killed = true; }
  print(data: string) { for (const listener of this.data) listener(data); }
  end(exitCode: number) { for (const listener of this.exit) listener({ exitCode }); }
}

function fakeSpawner() {
  const started: { file: string; args: string[]; cwd: string; cols: number; rows: number; env: Record<string, string>; pty: FakePty }[] = [];
  const spawn: PtySpawn = (file, args, options) => {
    const pty = new FakePty();
    started.push({ file, args, ...options, pty });
    return pty;
  };
  return { spawn, started };
}

const WIN = { SystemRoot: 'C:\\Windows', PATH: 'C:\\Program Files\\PowerShell\\7;relative' };
const present = (...paths: string[]) => async (path: string) => paths.includes(path);

test('the shell is the person\'s own: PowerShell 7, else Windows PowerShell; $SHELL as a login shell elsewhere', async () => {
  assert.deepEqual(await chooseShell('win32', WIN, present('C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')),
    { file: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', args: ['-NoLogo'], name: 'PowerShell 7' });
  assert.deepEqual(await chooseShell('win32', WIN, present('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')),
    { file: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', args: ['-NoLogo'], name: 'PowerShell' });
  assert.equal(await chooseShell('win32', WIN, present()), null);
  assert.deepEqual(await chooseShell('darwin', { SHELL: '/opt/homebrew/bin/fish' }, present('/opt/homebrew/bin/fish')), { file: '/opt/homebrew/bin/fish', args: ['-l'], name: 'fish' });
  assert.deepEqual(await chooseShell('darwin', { SHELL: 'zsh' }, present('/bin/zsh')), { file: '/bin/zsh', args: ['-l'], name: 'zsh' }, 'a relative SHELL is ignored');
  assert.deepEqual(await chooseShell('linux', {}, present('/bin/bash')), { file: '/bin/bash', args: ['-l'], name: 'bash' });
  // The test shell is honoured only in a test run.
  assert.equal((await chooseShell('win32', { ...WIN, AX_WORKBENCH_TERMINAL_SHELL: FAKE_SHELL }, present()))?.name, undefined);
  assert.equal((await chooseShell('win32', { ...WIN, AX_WORKBENCH_TEST: '1', AX_WORKBENCH_TERMINAL_SHELL: FAKE_SHELL }, present(FAKE_SHELL)))?.name, 'Test shell');
});

test('a terminal starts in the checked project root, without the token or API keys, and only for a real task', async () => {
  const { store, repo, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  const env = { ...WIN, AX_WORKBENCH_TOKEN: 'secret', ANTHROPIC_API_KEY: 'sk-x', OPENAI_API_KEY: 'sk-y', KEEP: 'yes' };
  const manager = new TerminalManager(store, { env, platform: 'win32', spawn, check: present('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), killTree: () => undefined });

  const made = await manager.create(taskId, { cols: 9999, rows: -5 });
  assert.ok(made.ok, JSON.stringify(made));
  assert.equal(made.value.cwd, repo);
  assert.equal(made.value.title, 'PowerShell 1');
  assert.match(made.value.id, /^term-[0-9a-f]{12}$/);
  const [first] = started;
  assert.equal(first!.cwd, repo);
  assert.deepEqual(first!.args, ['-NoLogo']);
  assert.deepEqual([first!.cols, first!.rows], [500, 3], 'the size is clamped');
  assert.equal(first!.env['AX_WORKBENCH_TOKEN'], undefined);
  assert.equal(first!.env['ANTHROPIC_API_KEY'], undefined);
  assert.equal(first!.env['OPENAI_API_KEY'], undefined);
  assert.equal(first!.env['KEEP'], 'yes');
  assert.equal(first!.env['AXIO_TERMINAL'], '1');

  for (const bad of ['task-missing', '../etc', 42, null]) {
    const refused = await manager.create(bad);
    assert.equal(refused.ok, false);
    assert.equal(!refused.ok && refused.status, 404);
  }
  assert.equal(started.length, 1);
});

test('at most four terminals per task and twelve in all; titles stay distinct', async () => {
  const { store, taskId } = await setup();
  const { spawn } = fakeSpawner();
  const manager = new TerminalManager(store, { env: WIN, platform: 'win32', spawn, check: present('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), killTree: () => undefined });
  const ids: string[] = [];
  for (let index = 0; index < MAX_PER_TASK; index += 1) {
    const made = await manager.create(taskId);
    assert.ok(made.ok);
    ids.push(made.value.id);
  }
  const fifth = await manager.create(taskId);
  assert.equal(!fifth.ok && fifth.status, 429);
  manager.close(ids[1]);
  const again = await manager.create(taskId);
  assert.ok(again.ok);
  assert.equal(again.value.title, 'PowerShell 2', 'the freed number is reused');

  // The total limit across tasks, in one manager.
  const total = await setup();
  const big = new TerminalManager(total.store, { env: WIN, platform: 'win32', spawn, check: present('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), killTree: () => undefined });
  const tasks = [total.taskId];
  for (let index = 0; index < 3; index += 1) {
    const made = await total.store.createTask({ projectId: total.projectId, title: `Task ${index}` });
    assert.ok(made.ok);
    tasks.push(made.value.id);
  }
  let opened = 0;
  for (const task of tasks) for (let index = 0; index < MAX_PER_TASK; index += 1) if ((await big.create(task)).ok) opened += 1;
  assert.equal(opened, MAX_TOTAL);
  assert.equal(big.size, MAX_TOTAL);
});

test('input, resize, output replay, exit and close behave, and close ends the process tree', async () => {
  const { store, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  const killed: number[] = [];
  const manager = new TerminalManager(store, { env: WIN, platform: 'win32', spawn, check: present('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), killTree: pid => killed.push(pid) });
  const made = await manager.create(taskId);
  assert.ok(made.ok);
  const pty = started[0]!.pty;

  assert.deepEqual(manager.write(made.value.id, 'dir\r'), { ok: true, value: null });
  assert.deepEqual(pty.written, ['dir\r']);
  assert.equal((manager.write(made.value.id, '') as { status: number }).status, 400);
  assert.equal((manager.write(made.value.id, 'x'.repeat(MAX_INPUT_BYTES + 1)) as { status: number }).status, 413);
  assert.equal((manager.write('term-000000000000', 'x') as { status: number }).status, 404);
  manager.resize(made.value.id, 120, 40);
  assert.deepEqual(pty.size, [120, 40]);

  pty.print('first ');
  const seen: TerminalMessage[] = [];
  const watch = manager.subscribe(made.value.id, message => seen.push(message));
  assert.equal(watch?.replay, 'first ');
  pty.print('second');
  assert.deepEqual(seen, [{ type: 'data', data: 'second' }]);

  // Output kept for redrawing is bounded.
  pty.print('y'.repeat(SCROLLBACK_BYTES));
  pty.print('tail');
  const replay = manager.subscribe(made.value.id, () => undefined)!.replay;
  assert.ok(replay.length <= SCROLLBACK_BYTES + 4);
  assert.ok(replay.endsWith('tail'));
  assert.ok(!replay.startsWith('first'));

  pty.end(7);
  assert.deepEqual(seen.at(-1), { type: 'exit', exitCode: 7 });
  assert.equal(manager.list(taskId)[0]?.status, 'exited');
  assert.equal((manager.write(made.value.id, 'x') as { status: number }).status, 409);

  const second = await manager.create(taskId);
  assert.ok(second.ok);
  assert.deepEqual(manager.close(second.value.id), { ok: true, value: null });
  assert.equal(started[1]!.pty.killed, true);
  assert.deepEqual(killed, [started[1]!.pty.pid], 'a running terminal\'s tree is ended; an exited one is not killed again');
  assert.equal((manager.close(second.value.id) as { status: number }).status, 404);

  const third = await manager.create(taskId);
  assert.ok(third.ok);
  manager.closeAll();
  assert.equal(manager.size, 0);
  assert.equal(started[2]!.pty.killed, true);
});

test('a real pseudoterminal runs the test shell in the root, echoes typed input, and ends on close', async () => {
  const { store, repo, taskId } = await setup();
  const manager = new TerminalManager(store, { env: { ...process.env, AX_WORKBENCH_TEST: '1', AX_WORKBENCH_TERMINAL_SHELL: FAKE_SHELL, AX_WORKBENCH_TOKEN: 'secret', ANTHROPIC_API_KEY: 'sk-x' } });
  const made = await manager.create(taskId, { cols: 120, rows: 30 });
  assert.ok(made.ok, JSON.stringify(made));
  let output = '';
  manager.subscribe(made.value.id, message => { if (message.type === 'data') output += message.data; });
  const until = async (pattern: RegExp) => {
    for (let index = 0; index < 200 && !pattern.test(output + (manager.subscribe(made.value.id, () => undefined)?.replay ?? '')); index += 1) await new Promise(resolve => setTimeout(resolve, 25));
    return output + (manager.subscribe(made.value.id, () => undefined)?.replay ?? '');
  };
  const banner = await until(/FAKE-SHELL/);
  assert.match(banner, /token=absent key=absent term=1/);
  assert.ok(banner.replace(/\s+/g, '').includes(`cwd=${repo}`.replace(/\s+/g, '')), banner);
  assert.ok(manager.write(made.value.id, 'hello axio\r').ok);
  assert.match(await until(/fake-shell echo: hello axio/), /fake-shell echo: hello axio/);
  assert.ok(manager.close(made.value.id).ok);
  assert.equal(manager.list(taskId).length, 0);
});

test('terminals started together cannot pass the limits, and still get distinct titles', async () => {
  const { store, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  // Choosing a shell waits, as it does on a real disk: every request is in flight at once.
  const slow = async (path: string) => {
    await new Promise(resolve => setTimeout(resolve, 20));
    return path === 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  };
  const manager = new TerminalManager(store, { env: WIN, platform: 'win32', spawn, check: slow, killTree: () => undefined });
  const results = await Promise.all(Array.from({ length: 10 }, () => manager.create(taskId)));
  const opened = results.filter(result => result.ok);
  assert.equal(opened.length, MAX_PER_TASK);
  assert.equal(started.length, MAX_PER_TASK);
  assert.deepEqual(results.filter(result => !result.ok).map(result => !result.ok && result.status), Array(10 - MAX_PER_TASK).fill(429));
  assert.deepEqual(opened.map(result => result.ok && result.value.title).sort(), ['PowerShell 1', 'PowerShell 2', 'PowerShell 3', 'PowerShell 4']);

  // A failed start gives its place back.
  manager.closeAll();
  const failing = new TerminalManager(store, { env: WIN, platform: 'win32', spawn: () => { throw new Error('no pty'); }, check: slow, killTree: () => undefined });
  for (let index = 0; index < MAX_PER_TASK + 2; index += 1) assert.equal((await failing.create(taskId) as { status: number }).status, 503);
});

test('a shell that cannot be spawned explains how to restore node-pty\'s spawn-helper', async () => {
  const { store, taskId } = await setup();
  const env = { SHELL: '/bin/zsh' };
  const check = present('/bin/zsh');
  const blocked = new TerminalManager(store, { env, platform: 'darwin', spawn: () => { throw new Error('posix_spawnp failed.'); }, check, killTree: () => undefined });
  const refused = await blocked.create(taskId);
  assert.ok(!refused.ok);
  assert.equal(refused.status, 503);
  assert.match(refused.error, /^The shell could not be started: posix_spawnp failed\. Run npm install in the Axio folder/);

  // Another failure keeps its own message, with nothing added.
  const other = new TerminalManager(store, { env, platform: 'darwin', spawn: () => { throw new Error('no pty'); }, check, killTree: () => undefined });
  const failed = await other.create(taskId);
  assert.ok(!failed.ok);
  assert.equal(failed.error, 'The shell could not be started: no pty');
});

test('a task feed carries every terminal of the task: snapshot, output, exit, open and close', async () => {
  const { store, taskId } = await setup();
  const other = await setup();
  const { spawn, started } = fakeSpawner();
  const manager = new TerminalManager(store, { env: WIN, platform: 'linux', spawn, check: present('/bin/bash'), killTree: () => undefined });
  const first = await manager.create(taskId);
  assert.ok(first.ok);
  started[0]!.pty.print('before ');

  const seen: TaskTerminalEvent[] = [];
  const feed = manager.subscribeTask(taskId, event => seen.push(event));
  assert.deepEqual(feed.terminals.map(item => [item.info.id, item.replay]), [[first.value.id, 'before ']]);

  started[0]!.pty.print('after');
  const second = await manager.create(taskId);
  assert.ok(second.ok);
  started[1]!.pty.end(2);
  manager.close(first.value.id);
  // Another task's terminal is not in this feed.
  const elsewhere = new TerminalManager(other.store, { env: WIN, platform: 'linux', spawn, check: present('/bin/bash'), killTree: () => undefined });
  assert.ok((await elsewhere.create(other.taskId)).ok);

  assert.deepEqual(seen.map(event => event.type), ['data', 'opened', 'exit', 'closed']);
  assert.deepEqual(seen[0], { type: 'data', id: first.value.id, data: 'after' });
  assert.deepEqual(seen[2], { type: 'exit', id: second.value.id, exitCode: 2, stopped: false });
  assert.deepEqual(seen[3], { type: 'closed', id: first.value.id });

  feed.unsubscribe();
  started[1]!.pty.print('unheard');
  assert.equal(seen.length, 4);
});

test('the process tree is ended for running shells only, at once when Axio stops', async () => {
  const { store, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  const calls: [number, boolean][] = [];
  const manager = new TerminalManager(store, { env: WIN, platform: 'linux', spawn, check: present('/bin/bash'), killTree: (pid, now) => calls.push([pid, now]) });
  const a = await manager.create(taskId);
  const b = await manager.create(taskId);
  const c = await manager.create(taskId);
  assert.ok(a.ok && b.ok && c.ok);
  manager.close(a.value.id);
  started[1]!.pty.end(0);
  manager.close(b.value.id);
  manager.closeAll();
  assert.deepEqual(calls, [[started[0]!.pty.pid, false], [started[2]!.pty.pid, true]]);
});

test('input is chunked without cutting a surrogate pair', () => {
  assert.equal(inputChunk('abc', 5), 'abc');
  assert.equal(inputChunk('abcdef', 4), 'abcd');
  const emoji = '😀';
  const text = `${'x'.repeat(3)}${emoji}tail`;
  assert.equal(inputChunk(text, 4), 'xxx');
  assert.equal(inputChunk(text, 5), `xxx${emoji}`);
  // Chunk after chunk, the text comes back whole.
  const long = `${'y'.repeat(3999)}${emoji}${'z'.repeat(10)}`;
  let rest = long;
  const parts: string[] = [];
  while (rest) {
    const part = inputChunk(rest);
    parts.push(part);
    rest = rest.slice(part.length);
  }
  assert.equal(parts.join(''), long);
  assert.ok(parts.every(part => !/[\ud800-\udbff]$/.test(part)));
});

test('stop ends the process tree but keeps the terminal and its output until it is closed', async () => {
  const { store, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  const calls: number[] = [];
  const manager = new TerminalManager(store, { env: WIN, platform: 'linux', spawn, check: present('/bin/bash'), killTree: pid => calls.push(pid) });
  const created = await manager.create(taskId);
  assert.ok(created.ok);
  started[0]!.pty.print('kept output');
  const seen: TaskTerminalEvent[] = [];
  const feed = manager.subscribeTask(taskId, event => seen.push(event));

  const stopped = manager.stop(created.value.id);
  assert.ok(stopped.ok);
  assert.equal(stopped.value.status, 'exited');
  assert.equal(stopped.value.stopped, true);
  assert.deepEqual(calls, [started[0]!.pty.pid]);
  assert.equal(started[0]!.pty.killed, true);
  assert.deepEqual(seen, [{ type: 'exit', id: created.value.id, exitCode: null, stopped: true }]);
  // The shell's own exit, arriving after the stop, is not announced twice.
  started[0]!.pty.end(1);
  assert.equal(seen.length, 1);
  // It is still listed, with what it printed, and cannot be typed into.
  assert.equal(manager.list(taskId).length, 1);
  assert.equal(manager.subscribeTask(taskId, () => undefined).terminals[0]!.replay, 'kept output');
  assert.equal(manager.write(created.value.id, 'ls\r').ok, false);
  // Stopping again changes nothing and signals nothing.
  assert.ok(manager.stop(created.value.id).ok);
  assert.deepEqual(calls, [started[0]!.pty.pid]);
  assert.ok(manager.close(created.value.id).ok);
  assert.equal(manager.list(taskId).length, 0);
  assert.equal(manager.stop(created.value.id).ok, false);
  feed.unsubscribe();
});

test('rename changes the label only, cleaned and bounded, and tells the task feed', async () => {
  const { store, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  const manager = new TerminalManager(store, { env: WIN, platform: 'linux', spawn, check: present('/bin/bash'), killTree: () => undefined });
  const created = await manager.create(taskId);
  assert.ok(created.ok);
  const seen: TaskTerminalEvent[] = [];
  manager.subscribeTask(taskId, event => seen.push(event));

  const renamed = manager.rename(created.value.id, '  dev\u001b[31m   server\n');
  assert.ok(renamed.ok);
  assert.equal(renamed.value.title, 'dev [31m server');
  assert.deepEqual(seen, [{ type: 'renamed', id: created.value.id, title: 'dev [31m server' }]);
  assert.deepEqual(started[0]!.pty.written, [], 'nothing is typed into the shell');
  for (const bad of ['', '   ', '\u0007', 42, null]) assert.equal(manager.rename(created.value.id, bad).ok, false);
  assert.equal(manager.rename('term-000000000000', 'x').ok, false);
  assert.equal(cleanTitle('x'.repeat(200))!.length, MAX_TITLE);
  assert.equal(manager.list(taskId)[0]!.title, 'dev [31m server');
});

test('listAll returns every task\'s terminals, names and states only', async () => {
  const one = await setup();
  const { spawn } = fakeSpawner();
  const manager = new TerminalManager(one.store, { env: WIN, platform: 'linux', spawn, check: present('/bin/bash'), killTree: () => undefined });
  const second = await one.store.createTask({ projectId: one.projectId, title: 'Second task' });
  assert.ok(second.ok);
  assert.ok((await manager.create(one.taskId)).ok);
  assert.ok((await manager.create(second.value.id)).ok);
  const all = manager.listAll();
  assert.deepEqual(all.map(item => item.taskId), [one.taskId, second.value.id]);
  for (const item of all) assert.deepEqual(Object.keys(item).sort(), ['createdAt', 'cwd', 'endedAt', 'exitCode', 'id', 'kind', 'status', 'stopped', 'taskId', 'title']);
  assert.ok(all.every(item => item.kind === 'shell'), 'a terminal opened with New terminal is a shell');
});
