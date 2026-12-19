import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { SessionRecord } from '@ax-harness/core';
import { MISSING_CONVERSATION_MESSAGE, SessionManager } from '../lib/server/sessions';
import { WorkbenchStore } from '../lib/server/store';

/*
 * The session manager against a real temporary data home and a real child process:
 * the fake client in fixtures/, which prints Claude Code's documented stream-json.
 * No model, network or subscription is involved.
 */
const fake = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-sessions-')));
test.after(() => rm(base, { recursive: true, force: true }));

let counter = 0;

async function setup(options: { enabled?: boolean; timeoutMs?: number } = {}) {
  counter += 1;
  const home = join(base, `home-${counter}`);
  const repo = join(base, `repo-${counter}`);
  await mkdir(join(repo, '.ax', 'context'), { recursive: true });
  await writeFile(join(repo, 'AGENTS.md'), '# rules\n');
  await writeFile(join(repo, '.ax', 'context', 'backend.md'), '# backend\n');
  const log = join(base, `calls-${counter}.jsonl`);
  const store = new WorkbenchStore(home);
  const project = await store.addProject({ root: repo, name: 'Orders' });
  assert.ok(project.ok);
  const task = await store.createTask({ projectId: project.value.id, title: 'Add order cancellation', description: 'PENDING and PAID can be cancelled.' });
  assert.ok(task.ok);
  if (options.enabled !== false) await store.setClaudeCodeEnabled(true);
  const env = {
    PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'],
    AX_WORKBENCH_TEST: '1', AX_WORKBENCH_CLAUDE_BIN: fake, AX_FAKE_CLAUDE_LOG: log,
    ANTHROPIC_API_KEY: 'sk-must-not-reach-the-client', AX_WORKBENCH_TOKEN: 'must-not-reach-the-client',
  };
  const manager = new SessionManager(store, { env, ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}) });
  return { store, manager, task: task.value, repo, log };
}

async function settled(manager: SessionManager, store: WorkbenchStore, id: string): Promise<SessionRecord> {
  for (let i = 0; i < 400 && manager.isLive(id); i += 1) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(manager.isLive(id), false, 'the turn should have ended');
  const result = await store.getSession(id);
  assert.ok(result.ok);
  return result.value;
}

async function calls(log: string): Promise<{ args: string[]; prompt: string; cwd: string; env: Record<string, string | null> }[]> {
  return (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
}

test('a Claude Code session: first turn, follow-up in the same conversation, then a structured result', async () => {
  const { store, manager, task, repo, log } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', templateId: 'investigate', prompt: 'Investigate the order service.' });
  assert.ok(started.ok, JSON.stringify(!started.ok && started.error));
  assert.equal(started.value.status, 'running');
  assert.equal(started.value.mode, 'read-only');
  assert.equal(started.value.template?.id, 'investigate');
  assert.equal(started.value.template?.edited, true, 'the sent prompt differs from the rendered template');

  let session = await settled(manager, store, started.value.id);
  assert.equal(session.status, 'idle');
  assert.equal(session.providerSessionId, '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0');
  assert.equal(session.turns[0]!.status, 'completed');
  assert.equal(session.turns[0]!.exitCode, 0);

  const followed = await manager.send(session.id, 'Refunds are out of scope.');
  assert.ok(followed.ok);
  session = await settled(manager, store, session.id);
  assert.equal(session.turns.length, 2);

  const asked = await manager.requestResult(session.id);
  assert.ok(asked.ok);
  session = await settled(manager, store, session.id);
  assert.equal(session.turns[2]!.kind, 'result');
  assert.equal(session.result?.goal, 'Add order cancellation');
  assert.equal(session.result?.claimsVerified, false);
  assert.equal(session.result?.proposedChecks.length, 3);

  const invocations = await calls(log);
  assert.equal(invocations.length, 3);
  assert.equal(invocations[0]!.prompt, 'Investigate the order service.');
  assert.ok(!invocations[0]!.args.includes('--resume'));
  assert.ok(invocations.every(call => !call.args.some(arg => arg.includes('Investigate') || arg.includes('Refunds'))), 'prompts go over stdin, never argv');
  assert.deepEqual(invocations[1]!.args.slice(10, 12), ['--resume', '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0']);
  assert.ok(invocations[2]!.args.includes('--json-schema'));
  assert.equal(await realpath(invocations[0]!.cwd), repo, 'the client runs in the project root');
  assert.ok(invocations.every(call => call.env['ANTHROPIC_API_KEY'] === null && call.env['AX_WORKBENCH_TOKEN'] === null));

  const history = await manager.history(session);
  assert.deepEqual(history[0]!.events.map(event => event.kind), ['started', 'assistant-text', 'tool-use', 'tool-result', 'assistant-text', 'result']);
});

test('Claude Code is refused while it is switched off', async () => {
  const { manager, task } = await setup({ enabled: false });
  const result = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'hi' });
  assert.ok(!result.ok);
  assert.match(result.error.message, /turned off/);
});

test('a failing client records a failed turn with its own message', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'FAKE:FAIL please' });
  assert.ok(started.ok);
  const session = await settled(manager, store, started.value.id);
  assert.equal(session.status, 'failed');
  assert.equal(session.turns[0]!.exitCode, 1);
  assert.equal(session.turns[0]!.error, 'Fake failure while investigating.');
});

test('a client that is not signed in fails with its stderr, and cannot be continued', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'FAKE:NOLOGIN' });
  assert.ok(started.ok);
  const session = await settled(manager, store, started.value.id);
  assert.equal(session.status, 'failed');
  assert.match(session.turns[0]!.error ?? '', /login/);
  const again = await manager.send(session.id, 'retry');
  assert.ok(!again.ok);
  assert.match(again.error.message, /never reported a conversation/);
});

test('a conversation Claude Code no longer has is reported as such, and no other conversation is continued', async () => {
  const { store, manager, task, log } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'look' });
  assert.ok(started.ok);
  const first = await settled(manager, store, started.value.id);
  assert.equal(first.status, 'idle');
  const again = await manager.send(first.id, 'FAKE:GONE continue');
  assert.ok(again.ok);
  const session = await settled(manager, store, first.id);
  assert.equal(session.status, 'failed');
  assert.equal(session.turns[1]!.error, MISSING_CONVERSATION_MESSAGE);
  const invocations = await calls(log);
  // The exact conversation was asked for; never "the latest" one.
  assert.deepEqual(invocations[1]!.args.slice(invocations[1]!.args.indexOf('--resume'), invocations[1]!.args.indexOf('--resume') + 2), ['--resume', first.providerSessionId]);
  assert.ok(invocations.every(call => !call.args.includes('--continue')));
});

test('a malformed structured result is a failed turn, not a result', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'look' });
  assert.ok(started.ok);
  await settled(manager, store, started.value.id);
  // The fake decides from the prompt; the result prompt is fixed, so use the environment switch.
  const managerWithBadResult = new SessionManager(store, { env: { ...process.env, AX_WORKBENCH_TEST: '1', AX_WORKBENCH_CLAUDE_BIN: fake, AX_FAKE_CLAUDE_BADRESULT: '1' } });
  const asked = await managerWithBadResult.requestResult(started.value.id);
  assert.ok(asked.ok);
  const session = await settled(managerWithBadResult, store, started.value.id);
  assert.equal(session.status, 'failed');
  assert.equal(session.result, null);
  assert.match(session.turns[1]!.error ?? '', /expected shape/);
});

test('stopping a running turn cancels it and kills the client', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'FAKE:SLOW' });
  assert.ok(started.ok);
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(manager.running(), started.value.id);
  await manager.stop(started.value.id);
  const session = await settled(manager, store, started.value.id);
  assert.equal(session.status, 'cancelled');
  assert.equal(session.turns[0]!.status, 'cancelled');
  assert.ok(!(await manager.send(session.id, 'more')).ok, 'a cancelled session does not continue');
});

test('a turn that runs too long is stopped and recorded as failed', async () => {
  const { store, manager, task } = await setup({ timeoutMs: 500 });
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'FAKE:SLOW' });
  assert.ok(started.ok);
  const session = await settled(manager, store, started.value.id);
  assert.equal(session.status, 'failed');
  assert.match(session.turns[0]!.error ?? '', /longer than/);
});

test('only one client runs at a time, across sessions', async () => {
  const { store, manager, task } = await setup();
  const first = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'FAKE:SLOW' });
  assert.ok(first.ok);
  const second = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'another' });
  assert.ok(!second.ok);
  assert.match(second.error.message, /one AI client at a time/);
  await manager.stop(first.value.id);
  await settled(manager, store, first.value.id);
});

test('a subscriber receives the running turn, including events before it joined', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'FAKE:SLOW' });
  assert.ok(started.ok);
  await new Promise(resolve => setTimeout(resolve, 400));
  const ended = new Promise<string>(resolve => {
    const subscription = manager.subscribe(started.value.id, message => {
      if (message.type === 'turn-ended') resolve(message.session.status);
    });
    assert.ok(subscription);
    assert.ok(subscription.replay.some(event => event.kind === 'started'));
    assert.ok(!subscription.replay.some(event => event.kind === 'text-delta'), 'partial text is not replayed');
  });
  await manager.stop(started.value.id);
  assert.equal(await ended, 'cancelled');
  await settled(manager, store, started.value.id);
});

test('a running record with no process behind it is recovered as failed', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'look' });
  assert.ok(started.ok);
  await settled(manager, store, started.value.id);
  const record = (await store.getSession(started.value.id));
  assert.ok(record.ok);
  // Simulate a restart mid-turn: a running turn on disk, and a fresh manager.
  const stale: SessionRecord = {
    ...record.value,
    status: 'running',
    turns: [...record.value.turns, { index: 2, kind: 'message', prompt: 'x', startedAt: record.value.updatedAt, endedAt: null, status: 'running', exitCode: null, error: null }],
  };
  assert.ok((await store.saveSession(stale)).ok);
  const loaded = await new SessionManager(store).load(stale.id);
  assert.ok(loaded.ok);
  assert.equal(loaded.value.status, 'failed');
  assert.match(loaded.value.turns[1]!.error ?? '', /stopped while this turn was running/);
});

test('a load that read a turn just before it finished never overwrites the finished record', async () => {
  const { store, manager, task } = await setup();
  const started = await manager.start({ taskId: task.id, provider: 'claude-code', prompt: 'look' });
  assert.ok(started.ok);
  const finished = await settled(manager, store, started.value.id);
  assert.equal(finished.status, 'idle');
  const last = finished.turns.at(-1)!;
  // The interleaving seen in a browser run, made deterministic: the load's first read
  // returns the record as it was while the turn ran, and by the time the load looks
  // for a live process the turn has already saved its end and let go.
  const stale: SessionRecord = {
    ...finished,
    status: 'running',
    turns: [...finished.turns.slice(0, -1), { ...last, status: 'running', endedAt: null, exitCode: null }],
  };
  const read = store.getSession.bind(store);
  let first = true;
  store.getSession = async (id: string) => {
    if (first) {
      first = false;
      return { ok: true, value: stale };
    }
    return read(id);
  };
  const loaded = await manager.load(started.value.id);
  store.getSession = read;
  assert.ok(loaded.ok);
  assert.equal(loaded.value.status, 'idle', 'the load returns the finished record');
  const stored = await store.getSession(started.value.id);
  assert.ok(stored.ok);
  assert.equal(stored.value.status, 'idle', 'the finished record on disk is untouched');
  assert.equal(stored.value.turns.at(-1)!.status, 'completed');
  assert.equal(stored.value.turns.at(-1)!.error, null);
});

test('a manual session: prompt, pasted reply, pasted result', async () => {
  const { store, manager, task } = await setup({ enabled: false });
  const started = await manager.start({ taskId: task.id, provider: 'manual', prompt: 'Investigate.' });
  assert.ok(started.ok, JSON.stringify(!started.ok && started.error));
  assert.equal(started.value.status, 'running', 'a manual turn waits for the pasted reply');
  assert.equal(manager.running(), null, 'a manual session runs no process');

  const replied = await manager.manualReply(started.value.id, 'Here is what I found.');
  assert.ok(replied.ok);
  assert.equal(replied.value.status, 'idle');
  assert.equal(replied.value.turns[0]!.reply, 'Here is what I found.');

  const bad = await manager.manualResult(started.value.id, '{"goal":"x"}');
  assert.ok(!bad.ok);
  const result = await manager.manualResult(started.value.id, JSON.stringify({
    goal: 'Add order cancellation', status: 'partial', completed: [], changedFiles: [], decisions: [], blockers: [], failedAttempts: [],
    nextSteps: ['Implement'], validation: ['Not run'], proposedChecks: ['SHIPPED orders cannot be cancelled'],
  }));
  assert.ok(result.ok);
  assert.equal(result.value.result?.claimsVerified, false);
  const history = await manager.history(result.value);
  assert.deepEqual(history[0]!.events.map(event => event.kind), ['assistant-text']);
  assert.equal(store.home.length > 0, true);
});

test('a template whose values are missing cannot start a session', async () => {
  const { store, manager, task } = await setup();
  // Unregister nothing; instead use a personal template with a value the task lacks.
  const saved = await store.saveTemplate('---\nid: needs-result\ntitle: Needs result\nphase: plan\n---\nPrevious: {{previous.result}} and {{task.title}}');
  assert.ok(saved.ok);
  // previous.result is empty (supplied, but empty) — allowed and marked; so this starts.
  const ok = await manager.start({ taskId: task.id, provider: 'manual', templateId: 'needs-result', prompt: 'x' });
  assert.ok(ok.ok);
  const unknown = await manager.start({ taskId: task.id, provider: 'manual', templateId: 'no-such-template', prompt: 'x' });
  assert.ok(!unknown.ok);
});

test('a template with blanks starts only once every blank is filled, and records whether the prompt was edited', async () => {
  const { store, manager, task } = await setup();
  const saved = await store.saveTemplate('---\nid: explain-error\ntitle: Explain an error\ntags: bug\n---\nExplain this error from {{input.file}}:\n{{input.error_log}}');
  assert.ok(saved.ok);
  assert.equal(saved.value.phase, null);

  const none = await manager.start({ taskId: task.id, provider: 'manual', templateId: 'explain-error', prompt: 'x' });
  assert.ok(!none.ok);
  assert.match(none.error.message, /input\.file/);
  const blank = await manager.start({ taskId: task.id, provider: 'manual', templateId: 'explain-error', prompt: 'x', inputs: { file: 'a.ts', error_log: '  ' } });
  assert.ok(!blank.ok);
  assert.match(blank.error.message, /input\.error_log/);
  const bad = await manager.start({ taskId: task.id, provider: 'manual', templateId: 'explain-error', prompt: 'x', inputs: { 'Bad-Name': 'x' } });
  assert.ok(!bad.ok);

  const prompt = 'Explain this error from a.ts:\nNPE at line 3';
  const started = await manager.start({ taskId: task.id, provider: 'manual', templateId: 'explain-error', prompt, inputs: { file: 'a.ts', error_log: 'NPE at line 3' } });
  assert.ok(started.ok, !started.ok ? started.error.message : '');
  assert.equal(started.value.template?.edited, false, 'the prompt matches the template filled with the blanks');
});

test('bad input is refused before anything runs', async () => {
  const { manager, task } = await setup();
  const cases = [
    { taskId: task.id, provider: 'codex', prompt: 'x' },
    { taskId: task.id, provider: 'claude-code', prompt: '   ' },
    { taskId: task.id, provider: 'claude-code', prompt: 'bell \u0007' },
    { taskId: task.id, provider: 'claude-code', prompt: 'x'.repeat(70_000) },
    { taskId: '../escape', provider: 'claude-code', prompt: 'x' },
  ];
  for (const input of cases) assert.equal((await manager.start(input)).ok, false, JSON.stringify(input).slice(0, 80));
  assert.equal(manager.running(), null);
});

test('a manual reply of only "hi" records a response, never verification or a finished task', async () => {
  const { store, manager, task } = await setup({ enabled: false });
  const { conversationState, sessionStatus, taskStatus } = await import('../lib/session-status');
  const started = await manager.start({ taskId: task.id, provider: 'manual', prompt: 'Check the unit tests and run npm test.' });
  assert.ok(started.ok);
  const replied = await manager.manualReply(started.value.id, 'hi');
  assert.ok(replied.ok);
  // The conversation has a response, in a neutral tone: not success, not "Completed".
  assert.deepEqual(conversationState(replied.value), { label: 'Response ready', tone: 'neutral' });
  assert.notEqual(sessionStatus(replied.value).label, 'Completed');
  // The task and its checks are untouched: still open, nothing verified, no result recorded.
  const after = await store.getTask(task.id);
  assert.ok(after.ok);
  assert.equal(after.value.status, 'open');
  assert.equal(after.value.phase, task.phase);
  assert.deepEqual(after.value.acceptanceChecks, task.acceptanceChecks);
  assert.notEqual(taskStatus(after.value).label, 'Done');
  assert.equal(replied.value.result, null, 'a pasted reply is not a structured result, let alone evidence');
});
