import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_VIEW, parseView, viewSearch, withView, WORKSPACE_VIEWS, viewForShortcut, type ShortcutKey } from '../lib/workspace-view';

test('the three views parse, and anything else is the Agent view', () => {
  assert.deepEqual([...WORKSPACE_VIEWS], ['code', 'agent', 'review']);
  assert.equal(DEFAULT_VIEW, 'agent');
  for (const view of WORKSPACE_VIEWS) assert.equal(parseView(view), view);
  // Old links, invalid values, other casing, arrays and prototype names all land on Agent.
  for (const value of [undefined, null, '', 'CODE', 'terminal', 'constructor', '__proto__', 'code ', ' review']) {
    assert.equal(parseView(value), 'agent', String(value));
  }
  assert.equal(parseView(['review', 'code']), 'review');
  assert.equal(parseView([]), 'agent');
});

test('switching view keeps every other parameter, in order', () => {
  assert.equal(viewSearch('?session=s1&beside=s2', 'code'), '?session=s1&beside=s2&view=code');
  assert.equal(viewSearch('?session=s1&view=code&beside=s2', 'review'), '?session=s1&view=review&beside=s2');
  // Agent is the default, so it is not written: the URL goes back to what an old link was.
  assert.equal(viewSearch('?session=s1&view=review', 'agent'), '?session=s1');
  assert.equal(viewSearch('?view=code', 'agent'), '');
  assert.equal(viewSearch('', 'agent'), '');
  assert.equal(viewSearch('', 'review'), '?view=review');
  // An invalid value is replaced, never kept beside the new one.
  assert.equal(viewSearch('?view=nonsense&session=s1', 'code'), '?view=code&session=s1');
});

test('choosing a session keeps the current view, and drops an invalid one', () => {
  const next = () => new URLSearchParams({ session: 's3' });
  assert.equal(withView('?view=code&session=s1', next()), '?session=s3&view=code');
  assert.equal(withView('?view=review', next()), '?session=s3&view=review');
  assert.equal(withView('?view=agent', next()), '?session=s3');
  assert.equal(withView('?view=terminal', next()), '?session=s3');
  assert.equal(withView('', new URLSearchParams()), '');
});

test('Alt+1, Alt+2 and Alt+3 choose Code, Agent and Review by key position', () => {
  const key = (code: string, extra: Partial<ShortcutKey> = {}): ShortcutKey => ({
    code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false, ...extra,
  });
  const pc = { mac: false, editing: false };
  assert.equal(viewForShortcut(key('Digit1'), pc), 'code');
  assert.equal(viewForShortcut(key('Digit2'), pc), 'agent');
  assert.equal(viewForShortcut(key('Digit3'), pc), 'review');
  assert.equal(viewForShortcut(key('Digit4'), pc), null);
  assert.equal(viewForShortcut(key('Numpad1'), pc), null, 'Alt+numpad types a character on Windows');
  assert.equal(viewForShortcut(key('Digit1', { altKey: false }), pc), null);
  assert.equal(viewForShortcut(key('Digit1', { ctrlKey: true }), pc), null, 'AltGr arrives as Ctrl+Alt');
  assert.equal(viewForShortcut(key('Digit1', { metaKey: true }), pc), null);
  assert.equal(viewForShortcut(key('Digit1', { shiftKey: true }), pc), null);
  assert.equal(viewForShortcut(key('Digit1', { isComposing: true }), pc), null, 'an input method is composing');
  assert.equal(viewForShortcut(key('Digit1', { repeat: true }), pc), null);
  assert.equal(viewForShortcut(key('Digit1'), { mac: false, editing: true }), 'code', 'Alt+digit types nothing on Windows or Linux');
  assert.equal(viewForShortcut(key('Digit1'), { mac: true, editing: false }), 'code');
  assert.equal(viewForShortcut(key('Digit1'), { mac: true, editing: true }), null, 'Option+digit types a character on a Mac');
});
