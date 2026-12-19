import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareActivity, RELAY_SOURCE } from '../lib/server/activity';
import { applyRestore, buildTurns, checkpointDir, listTurns, planRestore, storageUsage, turnDiff } from '../lib/server/checkpoints';

/*
 * Checkpoints through the real relay: a temporary Git repository whose index.html is
 * untracked (as in the observed QA Toggle project), hook events fed to the relay as Claude
 * Code feeds them, then the turn's own diff, Undo, Redo and every refusal.
 */

const BLUE = '<style>\nbutton { background: #2563eb; }\n</style>\n<button id="toggle" aria-pressed="false">OFF</button>\n<script>\nlocalStorage.setItem("theme", "dark");\n</script>\n';
const GREEN = '<style>\nbutton { background: #16a34a; }\n</style>\n<button id="toggle" aria-pressed="false">OFF</button>\n<button id="reset">Reset</button>\n<script>\nlocalStorage.setItem("theme", "dark");\n</script>\n';

const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

async function fixture() {
  const home = await mkdtemp(join(tmpdir(), 'ax-cp-home-'));
  const root = await mkdtemp(join(tmpdir(), 'ax-cp-repo-'));
  git(root, 'init', '-q', '-b', 'main');
  await writeFile(join(root, 'index.html'), BLUE);
  await writeFile(join(root, 'notes.txt'), 'unrelated\n');
  const terminalId = 'term-0123456789ab';
  const files = await prepareActivity(home, terminalId);
  const relay = join(home, 'activity', 'hook-relay.mjs');
  const projectId = 'qa-toggle-1';
  const env = { ...process.env, AXIO_ACTIVITY_FILE: files.eventsPath, AXIO_CHECKPOINT_DIR: checkpointDir(home, projectId), AXIO_PROJECT_ROOT: root, AXIO_TERMINAL_ID: terminalId };
  const hook = (event: string, extra: Record<string, unknown> = {}) => {
    const result = spawnSync(process.execPath, [relay], { input: JSON.stringify({ hook_event_name: event, session_id: 's1', cwd: root, ...extra }), env, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  };
  const cleanup = async () => { await rm(home, { recursive: true, force: true }); await rm(root, { recursive: true, force: true }); };
  return { home, root, projectId, hook, cleanup };
}

/** One AI turn that edits index.html from blue to green, as Claude Code's hooks report it. */
async function greenTurn(f: Awaited<ReturnType<typeof fixture>>, prompt = 'p1', extra: () => Promise<void> = async () => {}) {
  f.hook('UserPromptSubmit', { prompt_id: prompt, prompt: 'Change the toggle button to green and add a reset button.' });
  f.hook('PreToolUse', { prompt_id: prompt, tool_name: 'Edit', tool_input: { file_path: join(f.root, 'index.html'), old_string: 'x', new_string: 'y' } });
  await writeFile(join(f.root, 'index.html'), GREEN);
  f.hook('PostToolUse', { prompt_id: prompt, tool_name: 'Edit', tool_input: { file_path: join(f.root, 'index.html') } });
  await extra();
  f.hook('Stop', { prompt_id: prompt });
}

test('the relay matches its readable source', async () => {
  assert.equal(RELAY_SOURCE, await readFile(new URL('../lib/server/hook-relay.mjs', import.meta.url), 'utf8'));
});

test('B/C: an untracked index.html: the latest AI change is only what the turn changed', async () => {
  const f = await fixture();
  try {
    await greenTurn(f);
    const turns = await listTurns(f.home, f.projectId);
    assert.equal(turns.length, 1);
    const [turn] = turns;
    assert.equal(turn!.ended, 'Stop');
    assert.equal(turn!.branch, 'main');
    const diff = await turnDiff(f.home, f.projectId, turn!);
    assert.equal(diff.length, 1);
    assert.equal(diff[0]!.status, 'modified', 'not "added": the file existed before the turn');
    assert.equal(diff[0]!.additions, 2);
    assert.equal(diff[0]!.deletions, 1);
    assert.doesNotMatch(diff[0]!.text, /^\+<button id="toggle"/m);
    // Git, by contrast, still sees the whole untracked file.
    assert.match(git(f.root, 'status', '--porcelain'), /\?\? index\.html/);
    const usage = await storageUsage(f.home, f.projectId);
    assert.equal(usage.blobs, 2);
  } finally { await f.cleanup(); }
});

test('D/E: undo restores blue, redo restores green, unrelated files untouched; Git index never changed', async () => {
  const f = await fixture();
  try {
    await greenTurn(f);
    let turns = await listTurns(f.home, f.projectId);
    const plan = await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'undo');
    assert.deepEqual(plan!.blocked, []);
    assert.deepEqual(plan!.files.map(item => [item.path, item.action, item.ok]), [['index.html', 'write', true]]);
    assert.ok(plan!.warnings.some(item => /Code only/.test(item)));
    const undone = await applyRestore(f.home, f.projectId, f.root, turns[0]!.id, 'undo', plan!.digest);
    assert.equal(undone.ok, true);
    assert.equal(await readFile(join(f.root, 'index.html'), 'utf8'), BLUE);
    assert.equal(await readFile(join(f.root, 'notes.txt'), 'utf8'), 'unrelated\n');
    turns = await listTurns(f.home, f.projectId);
    assert.equal(turns[0]!.state, 'undone');
    // Undo again is refused; redo brings green back.
    assert.ok((await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'undo'))!.blocked.length > 0);
    const redo = await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'redo');
    assert.equal((await applyRestore(f.home, f.projectId, f.root, turns[0]!.id, 'redo', redo!.digest)).ok, true);
    assert.equal(await readFile(join(f.root, 'index.html'), 'utf8'), GREEN);
    assert.equal(git(f.root, 'diff', '--cached', '--name-only'), '', 'the index is never touched');
    assert.equal(git(f.root, 'stash', 'list'), '', 'nothing is stashed');
  } finally { await f.cleanup(); }
});

test('E: a user edit after the AI turn blocks undo and is never overwritten', async () => {
  const f = await fixture();
  try {
    await greenTurn(f);
    const edited = GREEN.replace('Reset', 'Start over');
    await writeFile(join(f.root, 'index.html'), edited);
    const turns = await listTurns(f.home, f.projectId);
    const plan = await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'undo');
    assert.ok(plan!.blocked.length > 0);
    assert.match(plan!.files[0]!.reason!, /changed after the AI turn/);
    const result = await applyRestore(f.home, f.projectId, f.root, turns[0]!.id, 'undo', plan!.digest);
    assert.equal(result.ok, false);
    assert.equal(await readFile(join(f.root, 'index.html'), 'utf8'), edited);
  } finally { await f.cleanup(); }
});

test('F: a stale preview digest, a staged file and a changed branch are refused', async () => {
  const f = await fixture();
  try {
    await greenTurn(f);
    const turns = await listTurns(f.home, f.projectId);
    const id = turns[0]!.id;
    const plan = await planRestore(f.home, f.projectId, f.root, turns, id, 'undo');
    // Something changed between preview and confirm.
    await writeFile(join(f.root, 'index.html'), `${GREEN}<!-- -->\n`);
    const stale = await applyRestore(f.home, f.projectId, f.root, id, 'undo', plan!.digest);
    assert.equal(stale.ok, false);
    await writeFile(join(f.root, 'index.html'), GREEN);
    git(f.root, 'add', 'index.html');
    const staged = await planRestore(f.home, f.projectId, f.root, turns, id, 'undo');
    assert.match(staged!.files[0]!.reason!, /staged/);
    git(f.root, 'rm', '-q', '--cached', 'index.html');
    git(f.root, 'checkout', '-q', '-b', 'other');
    const moved = await planRestore(f.home, f.projectId, f.root, turns, id, 'undo');
    assert.ok(moved!.blocked.some(item => /branch changed/.test(item)));
  } finally { await f.cleanup(); }
});

test('a file the turn created is removed by undo and returns with redo; shell use is a warning', async () => {
  const f = await fixture();
  try {
    f.hook('UserPromptSubmit', { prompt_id: 'p1' });
    f.hook('PreToolUse', { prompt_id: 'p1', tool_name: 'Bash' });
    f.hook('PreToolUse', { prompt_id: 'p1', tool_name: 'Write', tool_input: { file_path: 'reset.js' } });
    await writeFile(join(f.root, 'reset.js'), 'export {};\n');
    f.hook('PostToolUse', { prompt_id: 'p1', tool_name: 'Write', tool_input: { file_path: 'reset.js' } });
    f.hook('Stop', { prompt_id: 'p1' });
    const turns = await listTurns(f.home, f.projectId);
    const diff = await turnDiff(f.home, f.projectId, turns[0]!);
    assert.equal(diff[0]!.status, 'added');
    const plan = await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'undo');
    assert.equal(plan!.files[0]!.action, 'delete');
    assert.ok(plan!.warnings.some(item => /Shell commands ran/.test(item)));
    assert.equal((await applyRestore(f.home, f.projectId, f.root, turns[0]!.id, 'undo', plan!.digest)).ok, true);
    await assert.rejects(readFile(join(f.root, 'reset.js')));
    const again = await listTurns(f.home, f.projectId);
    const redo = await planRestore(f.home, f.projectId, f.root, again, again[0]!.id, 'redo');
    assert.equal((await applyRestore(f.home, f.projectId, f.root, again[0]!.id, 'redo', redo!.digest)).ok, true);
    assert.equal(await readFile(join(f.root, 'reset.js'), 'utf8'), 'export {};\n');
  } finally { await f.cleanup(); }
});

test('secrets, .git and paths outside the root are never captured; an unfinished turn cannot be undone', async () => {
  const f = await fixture();
  try {
    f.hook('UserPromptSubmit', { prompt_id: 'p1' });
    for (const target of ['.env', '.git/config', '../outside.txt', '/etc/hosts']) {
      f.hook('PreToolUse', { prompt_id: 'p1', tool_name: 'Write', tool_input: { file_path: target } });
    }
    const turns = await listTurns(f.home, f.projectId);
    assert.ok(turns[0]!.files.every(item => item.before === undefined));
    assert.equal((await storageUsage(f.home, f.projectId)).blobs, 0);
    const plan = await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'undo');
    assert.ok(plan!.blocked.some(item => /not finished/.test(item)));
  } finally { await f.cleanup(); }
});

test('a later AI turn on the same file must be undone first; a late event of turn 1 stays in turn 1', async () => {
  const f = await fixture();
  try {
    await greenTurn(f, 'p1');
    f.hook('UserPromptSubmit', { prompt_id: 'p2' });
    f.hook('PreToolUse', { prompt_id: 'p2', tool_name: 'Edit', tool_input: { file_path: 'index.html' } });
    await writeFile(join(f.root, 'index.html'), GREEN.replace('Reset', 'Clear'));
    f.hook('PostToolUse', { prompt_id: 'p2', tool_name: 'Edit', tool_input: { file_path: 'index.html' } });
    f.hook('Stop', { prompt_id: 'p1' });
    let turns = await listTurns(f.home, f.projectId);
    assert.equal(turns[1]!.ended, null, 'turn 1\'s late Stop does not end turn 2');
    f.hook('Stop', { prompt_id: 'p2' });
    turns = await listTurns(f.home, f.projectId);
    const first = await planRestore(f.home, f.projectId, f.root, turns, turns[0]!.id, 'undo');
    assert.match(first!.files[0]!.reason!, /later AI change/);
    const second = await planRestore(f.home, f.projectId, f.root, turns, turns[1]!.id, 'undo');
    assert.deepEqual(second!.blocked, []);
  } finally { await f.cleanup(); }
});

test('buildTurns ignores malformed and foreign lines', () => {
  assert.deepEqual(buildTurns([{ at: 1, event: 'Stop' }]), []);
});

test('a turn that changed files only with shell commands is kept, with no files and the shell flag', () => {
  const turns = buildTurns([
    { at: 1, event: 'UserPromptSubmit', terminalId: 'term-0123456789ab', promptId: 'p1' },
    { at: 2, event: 'PreToolUse', terminalId: 'term-0123456789ab', promptId: 'p1', tool: 'Bash' },
    { at: 3, event: 'Stop', terminalId: 'term-0123456789ab', promptId: 'p1' },
  ]);
  assert.equal(turns.length, 1);
  assert.equal(turns[0]!.shell, true);
  assert.deepEqual(turns[0]!.files, []);
  assert.equal(turns[0]!.ended, 'Stop');
});
