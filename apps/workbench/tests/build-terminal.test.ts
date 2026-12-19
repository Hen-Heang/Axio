import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildArgs, BUILD_TITLE, MAX_BUILD_PROMPT_BYTES, MAX_BUILD_PROMPT_CHARS_WINDOWS, WORK_HERE } from '../lib/server/build-terminal';
import { FORBIDDEN_FLAGS } from '../lib/server/providers/claude-code';
import { SessionManager } from '../lib/server/sessions';
import { WorkbenchStore } from '../lib/server/store';
import { MAX_PER_TASK, TerminalManager, type PtyProcess, type PtySpawn } from '../lib/server/terminals';

/*
 * Build in a terminal: after an approved implementation session, one task terminal runs
 * the person's own interactive Claude Code with exactly one argument, the prompt the
 * server renders. The program is the fake in fixtures/ (test override); node-pty is an
 * in-memory stand-in except in the last test, which runs the fake through a real
 * pseudoterminal. No real Claude Code runs.
 */

const FAKE_CLAUDE = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-build-')));
test.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
let counter = 0;

/** Every option Claude Code must never receive from Axio's build terminal. */
const NEVER = [...FORBIDDEN_FLAGS, '--permission-mode', '--allowedTools', '--allowed-tools', '--tools', '-p', '--print', '--resume'];

class FakePty implements PtyProcess {
  static next = 5000;
  readonly pid = FakePty.next++;
  written: string[] = [];
  onData() { /* nothing printed */ }
  onExit() { /* never exits */ }
  write(data: string) { this.written.push(data); }
  resize() { /* fixed */ }
  kill() { /* gone */ }
}

function fakeSpawner() {
  const started: { file: string; args: string[]; cwd: string; env: Record<string, string>; pty: FakePty }[] = [];
  const spawn: PtySpawn = (file, args, options) => {
    const pty = new FakePty();
    started.push({ file, args, cwd: options.cwd, env: options.env, pty });
    return pty;
  };
  return { spawn, started };
}

const ENV = { AX_WORKBENCH_TEST: '1', AX_WORKBENCH_CLAUDE_BIN: FAKE_CLAUDE, AX_WORKBENCH_TERMINAL_SHELL: fileURLToPath(new URL('./fixtures/fake-shell.mjs', import.meta.url)), AX_WORKBENCH_TOKEN: 'secret', ANTHROPIC_API_KEY: 'sk-x', PATH: process.env['PATH'] ?? '' };

async function setup() {
  counter += 1;
  const repo = join(base, `repo-${counter}`);
  await mkdir(repo, { recursive: true });
  await writeFile(join(repo, 'AGENTS.md'), '# rules\n');
  const store = new WorkbenchStore(join(base, `home-${counter}`));
  const project = await store.addProject({ root: repo, name: 'Orders' });
  assert.ok(project.ok);
  const task = await store.createTask({ projectId: project.value.id, title: 'Cancel orders', description: 'Customers can cancel an unpaid order.' });
  assert.ok(task.ok);
  return { store, repo, taskId: task.value.id };
}

async function approve(store: WorkbenchStore, taskId: string) {
  for (const phase of ['load-context', 'investigate', 'plan', 'implement'] as const) {
    const moved = await store.updateTask(taskId, { phase });
    assert.ok(moved.ok, JSON.stringify(moved));
  }
  const manager = new SessionManager(store, { env: {} });
  const started = await manager.start({ taskId, provider: 'manual', prompt: 'REQUEST TEXT the server must not pass on', templateId: null, intent: 'implement', approved: true });
  assert.ok(started.ok, JSON.stringify(started));
  return started.value;
}

test('the argument vector is exactly [prompt], with no option and no forbidden flag', () => {
  const prompt = 'You are working on one task.\nTask: Cancel orders';
  const args = buildArgs(prompt, 'darwin');
  assert.ok(args.ok);
  assert.deepEqual(args.value, [prompt]);
  for (const flag of NEVER) assert.equal(args.value.includes(flag), false, `${flag} is passed`);
  assert.equal(args.value.some(arg => arg.startsWith('-')), false);

  // Refused: empty, an option in disguise, control characters, too large.
  assert.equal(buildArgs('   ', 'darwin').ok, false);
  assert.equal(buildArgs('--dangerously-skip-permissions', 'darwin').ok, false);
  assert.equal(buildArgs('- [ ] a list item first', 'darwin').ok, false);
  assert.equal(buildArgs('hello\u0000world', 'darwin').ok, false);
  assert.equal(buildArgs('hello\u001b[2Jworld', 'darwin').ok, false);
  const big = buildArgs('x'.repeat(MAX_BUILD_PROMPT_BYTES + 1), 'darwin');
  assert.ok(!big.ok);
  assert.equal(big.status, 413);
  assert.equal(buildArgs('x'.repeat(MAX_BUILD_PROMPT_CHARS_WINDOWS + 1), 'win32').ok, false, 'Windows has a shorter command line');
  assert.ok(buildArgs('x'.repeat(MAX_BUILD_PROMPT_CHARS_WINDOWS), 'win32').ok);
});

test('a build terminal needs Claude Code on, the Implement phase and an approved implementation session', async () => {
  const { store, taskId } = await setup();
  const { spawn, started } = fakeSpawner();
  const manager = new TerminalManager(store, { env: ENV, platform: 'darwin', spawn, killTree: () => undefined });

  const off = await manager.createBuild(taskId);
  assert.ok(!off.ok);
  assert.equal(off.status, 409);
  assert.match(off.error, /turned off/);
  assert.ok((await store.setClaudeCodeEnabled(true)).ok);

  const early = await manager.createBuild(taskId);
  assert.ok(!early.ok);
  assert.equal(early.status, 409);
  assert.match(early.error, /Implement phase/);

  for (const phase of ['load-context', 'investigate', 'plan', 'implement'] as const) assert.ok((await store.updateTask(taskId, { phase })).ok);
  const unapproved = await manager.createBuild(taskId);
  assert.ok(!unapproved.ok);
  assert.equal(unapproved.status, 409);
  assert.match(unapproved.error, /Approve an implementation session/);

  // A read-only manual session is not an approval.
  const sessions = new SessionManager(store, { env: {} });
  assert.ok((await sessions.start({ taskId, provider: 'manual', prompt: 'Just a question', templateId: null })).ok);
  assert.equal((await manager.createBuild(taskId)).ok, false);
  assert.equal(started.length, 0, 'nothing started before every check passed');
  assert.equal((await manager.createBuild('no-such-task')).ok, false);
});

test('the build terminal runs the resolved claude in the checked root with one server-rendered argument, token and keys withheld', async () => {
  const { store, repo, taskId } = await setup();
  await store.setClaudeCodeEnabled(true);
  await approve(store, taskId);
  const { spawn, started } = fakeSpawner();
  const manager = new TerminalManager(store, { env: ENV, platform: 'darwin', spawn, killTree: () => undefined });

  const made = await manager.createBuild(taskId, { cols: 120, rows: 30 });
  assert.ok(made.ok, JSON.stringify(made));
  assert.equal(made.value.kind, 'build');
  assert.equal(made.value.title, BUILD_TITLE);
  assert.equal(made.value.cwd, repo);

  assert.equal(started.length, 1);
  const launch = started[0]!;
  // The fake is a script, so it runs under this Node; the real program gets [prompt] alone.
  assert.equal(launch.file, process.execPath);
  assert.equal(launch.args[0], FAKE_CLAUDE);
  const args = launch.args.slice(1);
  // Build activity: `--settings <Axio's hooks-only file>`, then the prompt as the one last argument.
  assert.equal(args.length, 3, 'the settings file and the prompt');
  assert.equal(args[0], '--settings');
  const settings = JSON.parse(await readFile(args[1]!, 'utf8')) as Record<string, unknown>;
  assert.deepEqual(Object.keys(settings), ['hooks'], 'hooks only: no permission setting');
  assert.match(launch.env['AXIO_ACTIVITY_FILE'] ?? '', /[\\/]activity[\\/]term-[0-9a-f]{12}\.jsonl$/);
  for (const flag of NEVER) assert.equal(args.includes(flag), false, `${flag} is passed`);
  const prompt = args[2]!;
  assert.match(prompt, /^You are working on one task in the repository at /);
  assert.match(prompt, /Task: Cancel orders/);
  assert.match(prompt, /Customers can cancel an unpaid order\./);
  assert.match(prompt, /Implement/);
  assert.doesNotMatch(prompt, /REQUEST TEXT/, 'the text sent with the session request is not passed on');
  assert.ok(prompt.endsWith(WORK_HERE), 'the prompt asks to work in this folder and branch');
  assert.equal(launch.cwd, repo);
  assert.equal(launch.env['AX_WORKBENCH_TOKEN'], undefined);
  assert.equal(launch.env['ANTHROPIC_API_KEY'], undefined);
  assert.equal(launch.env['AXIO_TERMINAL'], '1');
  assert.deepEqual(launch.pty.written, [], 'Axio types nothing into it');

  // One Claude Code per task; shells still open beside it, within the same limits.
  const second = await manager.createBuild(taskId);
  assert.ok(!second.ok);
  assert.equal(second.status, 409);
  for (let index = 1; index < MAX_PER_TASK; index += 1) assert.ok((await manager.create(taskId)).ok);
  const over = await manager.create(taskId);
  assert.ok(!over.ok);
  assert.equal(over.status, 429, 'the build terminal counts against the four per task');
  assert.deepEqual(manager.list(taskId).map(item => item.kind).sort(), ['build', 'shell', 'shell', 'shell']);
  manager.closeAll();
});

test('two build requests at once start one Claude Code', async () => {
  const { store, taskId } = await setup();
  await store.setClaudeCodeEnabled(true);
  await approve(store, taskId);
  const { spawn, started } = fakeSpawner();
  const manager = new TerminalManager(store, { env: ENV, platform: 'darwin', spawn, killTree: () => undefined });
  const results = await Promise.all([manager.createBuild(taskId), manager.createBuild(taskId)]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(started.length, 1);
  manager.closeAll();
});

test('without the test marker the override is ignored, and a missing claude is explained', async () => {
  const { store, taskId } = await setup();
  await store.setClaudeCodeEnabled(true);
  await approve(store, taskId);
  const { spawn, started } = fakeSpawner();
  const manager = new TerminalManager(store, { env: { AX_WORKBENCH_CLAUDE_BIN: FAKE_CLAUDE, PATH: join(base, 'empty-bin') }, platform: 'darwin', spawn, killTree: () => undefined });
  const made = await manager.createBuild(taskId);
  assert.ok(!made.ok);
  assert.equal(made.status, 503);
  assert.match(made.error, /not found on PATH/);
  assert.equal(started.length, 0);
});

test('a real pseudoterminal runs the fake claude interactively with one argument, and Axio types nothing', async () => {
  const { store, repo, taskId } = await setup();
  await store.setClaudeCodeEnabled(true);
  await approve(store, taskId);
  const log = join(base, `claude-${counter}.log`);
  const manager = new TerminalManager(store, { env: { ...ENV, AX_FAKE_CLAUDE_LOG: log } });
  const made = await manager.createBuild(taskId);
  assert.ok(made.ok, JSON.stringify(made));
  let output = '';
  const subscribed = manager.subscribe(made.value.id, message => { if (message.type === 'data') output += message.data; });
  assert.ok(subscribed);
  output += subscribed.replay;
  const deadline = Date.now() + 10_000;
  while (!/asks before each edit/.test(output) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  assert.match(output, /FAKE-CLAUDE interactive args=1/);
  assert.match(output, new RegExp(`cwd=${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(output, /token=absent key=absent/);
  assert.match(output, /task line: Task: Cancel orders/);
  const logged = JSON.parse((await readFile(log, 'utf8')).trim().split('\n')[0]!) as { args: string[]; interactive: boolean };
  assert.equal(logged.interactive, true);
  // Build activity: Axio's hooks-only settings file, then the prompt as the one last argument.
  assert.equal(logged.args.length, 3);
  assert.equal(logged.args[0], '--settings');
  assert.match(logged.args[1]!, /[\\/]activity[\\/]term-[0-9a-f]{12}\.settings\.json$/);
  assert.ok(!logged.args.some(arg => /permission|dangerously|bypass/i.test(arg)));
  // The person types; the fake answers.
  assert.ok(manager.write(made.value.id, 'yes\r').ok);
  const typed = Date.now() + 5000;
  while (!/fake-claude heard: yes/.test(output) && Date.now() < typed) await new Promise(resolve => setTimeout(resolve, 50));
  assert.match(output, /fake-claude heard: yes/);
  subscribed.unsubscribe();
  manager.closeAll();
});
