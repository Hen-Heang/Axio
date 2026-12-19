import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUnifiedDiff } from '../lib/diff';
import { unifiedDiff } from '../lib/text-diff';

const BLUE = ['<style>', 'button { background: #2563eb; }', '</style>', '<button id="toggle">OFF</button>', '<script>', 'toggle();', '</script>'].join('\n') + '\n';
const GREEN = ['<style>', 'button { background: #16a34a; }', '</style>', '<button id="toggle">OFF</button>', '<button id="reset">Reset</button>', '<script>', 'toggle();', '</script>'].join('\n') + '\n';

test('only the lines one turn changed, not the whole file', () => {
  const diff = unifiedDiff('index.html', BLUE, GREEN);
  assert.equal(diff.additions, 2);
  assert.equal(diff.deletions, 1);
  assert.match(diff.text, /^-button \{ background: #2563eb; \}$/m);
  assert.match(diff.text, /^\+button \{ background: #16a34a; \}$/m);
  assert.match(diff.text, /^\+<button id="reset">Reset<\/button>$/m);
  assert.doesNotMatch(diff.text, /^\+<button id="toggle">/m, 'unchanged lines are context');
  const parsed = parseUnifiedDiff(diff.text);
  assert.ok(parsed.hunks?.length ?? JSON.stringify(parsed).length > 0);
});

test('a new file and a deleted file', () => {
  const created = unifiedDiff('a.txt', null, 'one\ntwo\n');
  assert.equal(created.additions, 2);
  assert.match(created.text, /--- \/dev\/null/);
  assert.match(created.text, /@@ -0,0 \+1,2 @@/);
  const deleted = unifiedDiff('a.txt', 'one\n', null);
  assert.equal(deleted.deletions, 1);
  assert.match(deleted.text, /\+\+\+ \/dev\/null/);
});

test('equal texts give no diff; hunk headers count correctly', () => {
  assert.equal(unifiedDiff('x', 'a\n', 'a\n').text, '');
  const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n';
  const after = before.replace('line 2\n', 'LINE 2\n').replace('line 17\n', 'LINE 17\n');
  const diff = unifiedDiff('x', before, after);
  assert.equal((diff.text.match(/^@@/gm) ?? []).length, 2, 'distant changes are separate hunks');
  assert.match(diff.text, /@@ -1,6 \+1,6 @@/);
});
