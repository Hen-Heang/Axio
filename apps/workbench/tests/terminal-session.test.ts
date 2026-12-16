import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_PER_TASK } from '../lib/server/terminals';
import {
  layoutPanels, orderSessions, parseLayout, parsePins, parseRatio, RATIO, SESSION_KINDS, sessionShortcut,
  sessionState, stateLabel, TERMINALS_PER_TASK, WORKSPACE_LAYOUTS,
} from '../lib/terminal-session';

/* The pure rules behind the Terminal workspace: states, labels, layouts and keys. */

const running = { status: 'running' as const, exitCode: null, stopped: false };

test('states are only what Axio knows, and an exit is never called a completion', () => {
  assert.equal(sessionState(running, 'open'), 'running');
  assert.equal(sessionState(running, 'connecting'), 'running');
  assert.equal(sessionState(running, 'lost'), 'disconnected');
  assert.equal(sessionState({ status: 'exited', exitCode: 0, stopped: false }, 'open'), 'exited');
  assert.equal(stateLabel('exited', { exitCode: 0, stopped: false }), 'Exited · code 0');
  assert.equal(stateLabel('exited', { exitCode: 3, stopped: false }), 'Exited · code 3');
  assert.equal(stateLabel('exited', { exitCode: null, stopped: true }), 'Exited · stopped');
  assert.equal(stateLabel('exited', { exitCode: null, stopped: false }), 'Exited');
  for (const state of ['starting', 'running', 'exited', 'error', 'disconnected'] as const) {
    assert.doesNotMatch(stateLabel(state, { exitCode: 0, stopped: false }), /complete|done|success|waiting|approval/i);
  }
});

test('the client limit matches the server limit', () => {
  assert.equal(TERMINALS_PER_TASK, MAX_PER_TASK);
});

test('pinned sessions come first, each group in opening order', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(orderSessions(list, ['c', 'zz']).map(item => item.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(orderSessions(list, ['d', 'b']).map(item => item.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(parsePins('["a",3,"b"]'), ['a', 'b']);
  assert.deepEqual(parsePins('{'), []);
  assert.deepEqual(parsePins(null), []);
});

test('layouts show the active session and leave empty panels empty', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(layoutPanels(ids, 'b', 'single'), { shown: ['b'], panels: 1 });
  assert.deepEqual(layoutPanels(ids, 'c', 'columns'), { shown: ['c', 'a'], panels: 2 });
  assert.deepEqual(layoutPanels(ids, 'a', 'rows'), { shown: ['a', 'b'], panels: 2 });
  assert.deepEqual(layoutPanels(ids, 'b', 'main'), { shown: ['b', 'a', 'c'], panels: 3 });
  assert.deepEqual(layoutPanels(ids, 'c', 'grid'), { shown: ['a', 'b', 'c'], panels: 4 });
  // One session in a split: one empty panel, which starts nothing by itself.
  assert.deepEqual(layoutPanels(['a'], 'a', 'columns'), { shown: ['a'], panels: 2 });
  assert.deepEqual(layoutPanels([], null, 'grid'), { shown: [], panels: 4 });
  // An unknown active id falls back to the first.
  assert.deepEqual(layoutPanels(ids, 'gone', 'single'), { shown: ['a'], panels: 1 });
});

test('stored preferences are parsed defensively', () => {
  assert.equal(parseLayout('grid'), 'grid');
  assert.equal(parseLayout('nonsense'), 'single');
  assert.equal(parseLayout(null), 'single');
  assert.deepEqual([...WORKSPACE_LAYOUTS], ['single', 'columns', 'rows', 'main', 'grid']);
  assert.equal(parseRatio('65'), 65);
  assert.equal(parseRatio('5'), RATIO.min);
  assert.equal(parseRatio('500'), RATIO.max);
  assert.equal(parseRatio('x'), RATIO.fallback);
  assert.equal(parseRatio(null), RATIO.fallback);
});

test('Alt+1 to Alt+4 choose a session; other chords are left to the shell', () => {
  const key = (code: string, extra: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) =>
    ({ code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });
  assert.equal(sessionShortcut(key('Digit1')), 0);
  assert.equal(sessionShortcut(key('Digit4')), 3);
  assert.equal(sessionShortcut(key('Digit5')), null);
  assert.equal(sessionShortcut(key('Digit1', { ctrlKey: true })), null, 'AltGr on Windows');
  assert.equal(sessionShortcut(key('Digit1', { shiftKey: true })), null);
  assert.equal(sessionShortcut(key('Digit1', { altKey: false })), null);
});

test('only the system shell is launched by Axio; AI clients are manual', () => {
  assert.deepEqual(SESSION_KINDS.filter(kind => kind.launches).map(kind => kind.kind), ['shell']);
  for (const kind of SESSION_KINDS.filter(item => !item.launches)) assert.ok(kind.command && /does not start/.test(kind.note));
});
