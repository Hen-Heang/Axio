import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_VIEW, parseView, viewDescription, viewLabel, viewSearch, withView, WORKSPACE_VIEWS, viewForShortcut, type ShortcutKey } from '../lib/workspace-view';

test('the four views parse, old names map to their successors, anything else is Agent', () => {
  assert.deepEqual([...WORKSPACE_VIEWS], ['agent', 'changes', 'verify', 'terminal']);
  assert.equal(DEFAULT_VIEW, 'agent');
  for (const view of WORKSPACE_VIEWS) assert.equal(parseView(view), view);
  // Links written before V2.3 still open the view that took the old one's place.
  assert.equal(parseView('code'), 'changes');
  assert.equal(parseView('review'), 'verify');
  for (const value of [undefined, null, '', 'CODE', 'Terminal', 'constructor', '__proto__', 'hasOwnProperty', 'code ', ' review']) {
    assert.equal(parseView(value), 'agent', String(value));
  }
  assert.equal(parseView(['verify', 'changes']), 'verify');
  assert.equal(parseView([]), 'agent');
});

test('switching view keeps every other parameter, in order', () => {
  assert.equal(viewSearch('?session=s1&beside=s2', 'changes'), '?session=s1&beside=s2&view=changes');
  assert.equal(viewSearch('?session=s1&view=changes&beside=s2', 'verify'), '?session=s1&view=verify&beside=s2');
  // Agent is the default, so it is not written: the URL goes back to what an old link was.
  assert.equal(viewSearch('?session=s1&view=verify', 'agent'), '?session=s1');
  assert.equal(viewSearch('?view=code', 'agent'), '');
  assert.equal(viewSearch('', 'agent'), '');
  assert.equal(viewSearch('', 'terminal'), '?view=terminal');
  // An invalid value is replaced, never kept beside the new one.
  assert.equal(viewSearch('?view=nonsense&session=s1', 'changes'), '?view=changes&session=s1');
});

test('choosing a session keeps the current view, renames an old one and drops an invalid one', () => {
  const next = () => new URLSearchParams({ session: 's3' });
  assert.equal(withView('?view=changes&session=s1', next()), '?session=s3&view=changes');
  assert.equal(withView('?view=code&session=s1', next()), '?session=s3&view=changes');
  assert.equal(withView('?view=review', next()), '?session=s3&view=verify');
  assert.equal(withView('?view=terminal', next()), '?session=s3&view=terminal');
  assert.equal(withView('?view=agent', next()), '?session=s3');
  assert.equal(withView('?view=nonsense', next()), '?session=s3');
  assert.equal(withView('', new URLSearchParams()), '');
});

test('Alt+1 to Alt+4 choose Agent, Terminal, Changes and Verify by key position', () => {
  const key = (code: string, extra: Partial<ShortcutKey> = {}): ShortcutKey => ({
    code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false, ...extra,
  });
  const pc = { mac: false, editing: false };
  assert.equal(viewForShortcut(key('Digit1'), pc), 'agent');
  assert.equal(viewForShortcut(key('Digit2'), pc), 'terminal');
  assert.equal(viewForShortcut(key('Digit3'), pc), 'changes');
  assert.equal(viewForShortcut(key('Digit4'), pc), 'verify');
  assert.equal(viewForShortcut(key('Digit5'), pc), null);
  assert.equal(viewForShortcut(key('Numpad1'), pc), null, 'Alt+numpad types a character on Windows');
  assert.equal(viewForShortcut(key('Digit1', { altKey: false }), pc), null);
  assert.equal(viewForShortcut(key('Digit1', { ctrlKey: true }), pc), null, 'AltGr arrives as Ctrl+Alt');
  assert.equal(viewForShortcut(key('Digit1', { metaKey: true }), pc), null);
  assert.equal(viewForShortcut(key('Digit1', { shiftKey: true }), pc), null);
  assert.equal(viewForShortcut(key('Digit1', { isComposing: true }), pc), null, 'an input method is composing');
  assert.equal(viewForShortcut(key('Digit1', { repeat: true }), pc), null);
  assert.equal(viewForShortcut(key('Digit1'), { mac: false, editing: true }), 'agent', 'Alt+digit types nothing on Windows or Linux');
  assert.equal(viewForShortcut(key('Digit1'), { mac: true, editing: true }), null, 'Option+digit types a character on a Mac');
});

test('a Personal task names the Verify view Tests; its id and link stay verify', () => {
  assert.equal(viewLabel('verify'), 'Verify');
  assert.equal(viewLabel('verify', true), 'Tests');
  assert.notEqual(viewDescription('verify', true), viewDescription('verify'));
  for (const view of ['agent', 'changes', 'terminal'] as const) assert.equal(viewLabel(view, true), viewLabel(view));
  assert.equal(parseView('verify'), 'verify');
  assert.equal(parseView('tests'), DEFAULT_VIEW, 'there is no separate tests view to link to');
});
