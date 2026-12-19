import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { activityLabel, needsTerminal, parseActivityLine, reduceTurn, turnSettled, type ActivityEvent, type HookEvent } from '../lib/build-activity';
import { activitySettings, forgetActivity, prepareActivity, readActivityEvents, readTurn } from '../lib/server/activity';

let seq = 0;
const at0 = 1_800_000_000_000;
function ev(event: HookEvent, extra: Partial<ActivityEvent> = {}): ActivityEvent {
  seq += 1;
  return { seq, at: at0 + seq * 1000, event, sessionId: 's1', promptId: null, tool: null, kind: null, ...extra };
}

// The matrix of the brief: the turn comes from hooks, the process from the terminal, and
// neither is derived from the other.

test('1. terminal running, AI idle: a session started and no prompt yet', () => {
  const view = reduceTurn([ev('SessionStart')]);
  assert.equal(view.turn, 'idle');
  assert.equal(activityLabel(view.turn, 'running').label, 'Ready for a request');
  assert.equal(activityLabel(view.turn, 'running').animate, false);
});

test('2. terminal running, AI working, with the tool in use', () => {
  const view = reduceTurn([ev('SessionStart'), ev('UserPromptSubmit', { promptId: 'p1' }), ev('PreToolUse', { promptId: 'p1', tool: 'Write' })]);
  assert.equal(view.turn, 'working');
  assert.equal(view.tool, 'Write');
  assert.equal(activityLabel(view.turn, 'running').animate, true);
});

test('3. terminal running, response completed: Stop ends Working although the process lives', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('PostToolUse', { promptId: 'p1' }), ev('Stop', { promptId: 'p1' })]);
  assert.equal(view.turn, 'ready');
  assert.equal(activityLabel(view.turn, 'running').label, 'Response ready');
  assert.equal(turnSettled(view.turn), true);
  assert.equal(needsTerminal(view.turn, 'running'), false);
});

test('3b. an idle_prompt notification after Stop keeps the response ready', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('Stop', { promptId: 'p1' }), ev('Notification', { kind: 'idle_prompt' })]);
  assert.equal(view.turn, 'ready');
});

test('4. terminal running, waiting for permission: the terminal is needed', () => {
  for (const events of [
    [ev('UserPromptSubmit', { promptId: 'p1' }), ev('PermissionRequest', { promptId: 'p1', tool: 'Bash' })],
    [ev('UserPromptSubmit', { promptId: 'p1' }), ev('Notification', { kind: 'permission_prompt' })],
  ]) {
    const view = reduceTurn(events);
    assert.equal(view.turn, 'waiting-approval');
    assert.equal(needsTerminal(view.turn, 'running'), true);
    assert.equal(turnSettled(view.turn), false);
  }
});

test('5. terminal running, waiting for user input', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('Notification', { kind: 'elicitation_dialog' })]);
  assert.equal(view.turn, 'waiting-input');
  assert.equal(needsTerminal(view.turn, 'running'), true);
});

test('6. a failed response (StopFailure)', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('StopFailure', { promptId: 'p1' })]);
  assert.equal(view.turn, 'failed');
  assert.equal(activityLabel(view.turn, 'running').tone, 'error');
});

test('7. an interrupted turn', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('Interrupt', { promptId: 'p1' })]);
  assert.equal(view.turn, 'interrupted');
});

test('8. terminal exited unexpectedly mid-turn: never "working"', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('PreToolUse', { promptId: 'p1', tool: 'Write' })]);
  const label = activityLabel(view.turn, 'exited');
  assert.equal(label.label, 'Claude Code exited');
  assert.equal(label.animate, false);
  assert.equal(needsTerminal(view.turn, 'exited'), false);
});

test('9/10/17. no hook at all: activity unknown, never working, and the terminal may be needed', () => {
  const view = reduceTurn([]);
  assert.equal(view.turn, 'no-signal');
  assert.equal(activityLabel(view.turn, 'running').label, 'Claude terminal open · activity unknown');
  assert.equal(activityLabel(view.turn, 'running').animate, false);
  assert.equal(needsTerminal(view.turn, 'running'), true, 'the trust question or a login may be waiting');
  assert.equal(turnSettled(view.turn), false, 'an uncertain terminal is never folded away');
});

test('11. events received twice are applied once', () => {
  const submit = ev('UserPromptSubmit', { promptId: 'p1' });
  const stop = ev('Stop', { promptId: 'p1' });
  const view = reduceTurn([submit, submit, stop, stop]);
  assert.equal(view.turn, 'ready');
  assert.equal(view.prompts, 1);
});

test('12. events are ordered by arrival, whatever order they are given in', () => {
  const a = ev('UserPromptSubmit', { promptId: 'p1' });
  const b = ev('PreToolUse', { promptId: 'p1', tool: 'Edit' });
  const c = ev('Stop', { promptId: 'p1' });
  assert.equal(reduceTurn([c, a, b]).turn, 'ready');
});

test('13. a late Stop from the previous prompt never completes the current one', () => {
  const p1 = ev('UserPromptSubmit', { promptId: 'p1' });
  const p2 = ev('UserPromptSubmit', { promptId: 'p2' });
  const lateStop = ev('Stop', { promptId: 'p1' });
  const view = reduceTurn([p1, p2, lateStop]);
  assert.equal(view.turn, 'working');
  assert.equal(view.prompts, 2);
  // Without prompt ids, an event stamped before the current prompt is stale too.
  const q1 = ev('UserPromptSubmit');
  const q2 = ev('UserPromptSubmit');
  const old = { ...ev('Stop'), at: q1.at };
  assert.equal(reduceTurn([q1, q2, old]).turn, 'working');
});

test('28. the next prompt starts a new working turn after a ready one', () => {
  const view = reduceTurn([ev('UserPromptSubmit', { promptId: 'p1' }), ev('Stop', { promptId: 'p1' }), ev('UserPromptSubmit', { promptId: 'p2' })]);
  assert.equal(view.turn, 'working');
  assert.equal(view.prompts, 2);
});

test('SessionEnd ends the session; a stopped or closed terminal reads as such', () => {
  assert.equal(reduceTurn([ev('SessionStart'), ev('SessionEnd')]).turn, 'ended');
  assert.equal(activityLabel('ready', 'stopped').label, 'Stopped');
  assert.equal(activityLabel('ready', 'closed').label, 'Terminal closed');
});

test('parseActivityLine drops malformed lines and unsafe values', () => {
  assert.equal(parseActivityLine('not json', 1), null);
  assert.equal(parseActivityLine(JSON.stringify({ event: 'Bogus', at: 1 }), 1), null);
  assert.equal(parseActivityLine(JSON.stringify({ event: 'Stop' }), 1), null);
  const parsed = parseActivityLine(JSON.stringify({ event: 'PreToolUse', at: 5, tool: 'rm -rf /', promptId: 'p1' }), 7);
  assert.deepEqual(parsed, { seq: 7, at: 5, event: 'PreToolUse', sessionId: null, promptId: 'p1', tool: null, kind: null });
});

test('the settings Claude Code receives hold hooks only, in exec form, for every event', () => {
  const settings = activitySettings('/usr/bin/node', '/home/activity/hook-relay.mjs');
  assert.deepEqual(Object.keys(settings), ['hooks']);
  for (const groups of Object.values(settings.hooks)) {
    assert.equal(groups.length, 1);
    const handler = groups[0]!.hooks[0]!;
    assert.equal(handler.type, 'command');
    assert.equal(handler.command, '/usr/bin/node');
    assert.deepEqual(handler.args, ['/home/activity/hook-relay.mjs'], 'exec form: no shell');
  }
  assert.ok('Stop' in settings.hooks && 'PermissionRequest' in settings.hooks && 'UserPromptSubmit' in settings.hooks);
});

test('the relay records an event, prints nothing, exits 0, and keeps no prompt text', async () => {
  const home = await mkdtemp(join(tmpdir(), 'ax-activity-'));
  try {
    const id = 'term-0123456789ab';
    const files = await prepareActivity(home, id);
    const settings = JSON.parse(await readFile(files.settingsPath, 'utf8')) as ReturnType<typeof activitySettings>;
    const handler = settings.hooks['UserPromptSubmit']![0]!.hooks[0]!;
    const run = (input: object) => spawnSync(handler.command, handler.args, { input: JSON.stringify(input), env: { ...process.env, AXIO_ACTIVITY_FILE: files.eventsPath }, encoding: 'utf8' });
    const first = run({ hook_event_name: 'UserPromptSubmit', session_id: 'abc', prompt_id: 'p1', prompt: 'SECRET PROMPT TEXT', cwd: '/x' });
    assert.equal(first.status, 0);
    assert.equal(first.stdout, '', 'no output: never blocks, answers or adds context');
    run({ hook_event_name: 'PreToolUse', session_id: 'abc', prompt_id: 'p1', tool_name: 'Write', tool_input: { content: 'SECRET FILE' } });
    run({ hook_event_name: 'Stop', session_id: 'abc', prompt_id: 'p1' });
    const raw = await readFile(files.eventsPath, 'utf8');
    assert.ok(!raw.includes('SECRET'), 'no prompt or tool input is recorded');
    const events = await readActivityEvents(home, id);
    assert.deepEqual(events.map(item => item.event), ['UserPromptSubmit', 'PreToolUse', 'Stop']);
    assert.equal((await readTurn(home, id)).turn, 'ready');
    // A relay pointed elsewhere writes nothing.
    const elsewhere = spawnSync(handler.command, handler.args, { input: JSON.stringify({ hook_event_name: 'Stop' }), env: { ...process.env, AXIO_ACTIVITY_FILE: join(home, 'other.txt') }, encoding: 'utf8' });
    assert.equal(elsewhere.status, 0);
    await forgetActivity(home, id);
    assert.deepEqual(await readActivityEvents(home, id), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('14/15. two terminals keep separate activity', async () => {
  const home = await mkdtemp(join(tmpdir(), 'ax-activity-'));
  try {
    const a = await prepareActivity(home, 'term-aaaaaaaaaaaa');
    await prepareActivity(home, 'term-bbbbbbbbbbbb');
    const { appendFile } = await import('node:fs/promises');
    await appendFile(a.eventsPath, `${JSON.stringify({ event: 'UserPromptSubmit', at: 1, promptId: 'p1' })}\n`);
    assert.equal((await readTurn(home, 'term-aaaaaaaaaaaa')).turn, 'working');
    assert.equal((await readTurn(home, 'term-bbbbbbbbbbbb')).turn, 'no-signal');
    assert.deepEqual(await readActivityEvents(home, '../etc/passwd'), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
