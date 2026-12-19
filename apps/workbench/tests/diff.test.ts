import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeBlocks, firstChangedLine, foldContext, gapBefore, gapLines, parseUnifiedDiff, splitRows, type DiffLine } from '../lib/diff';

/* The unified-diff parser and the shapes the diff view draws from it. Synthetic text only. */

const MODIFIED = [
  'diff --git a/src/App.java b/src/App.java',
  'index 1111111..2222222 100644',
  '--- a/src/App.java',
  '+++ b/src/App.java',
  '@@ -1,4 +1,5 @@ public class App',
  ' package demo;',
  '-int a = 1;',
  '+int a = 2;',
  '+int b = 3;',
  ' ',
  ' }',
  '@@ -20,3 +21,2 @@',
  ' x',
  '-y',
  ' z',
  '\\ No newline at end of file',
  '',
].join('\n');

test('a modified file: paths, status, counts and old/new line numbers', () => {
  const diff = parseUnifiedDiff(MODIFIED);
  assert.equal(diff.status, 'modified');
  assert.equal(diff.oldPath, 'src/App.java');
  assert.equal(diff.newPath, 'src/App.java');
  assert.equal(diff.additions, 2);
  assert.equal(diff.deletions, 2);
  assert.equal(diff.hunks.length, 2);
  const [first, second] = diff.hunks;
  assert.equal(first!.section, 'public class App');
  assert.deepEqual(first!.lines.map(line => [line.kind, line.oldNumber, line.newNumber]), [
    ['context', 1, 1], ['del', 2, null], ['add', null, 2], ['add', null, 3], ['context', 3, 4], ['context', 4, 5],
  ]);
  assert.equal(first!.lines[4]!.text, '');
  assert.deepEqual(second!.lines.map(line => line.kind), ['context', 'del', 'context', 'note']);
  assert.equal(second!.lines[3]!.text, 'No newline at end of file');
  assert.equal(firstChangedLine(diff), 2);
});

test('added, deleted, untracked (/dev/null) and renamed files', () => {
  const added = parseUnifiedDiff('diff --git a/n.ts b/n.ts\nnew file mode 100644\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1 @@\n+export const n = 1;\n');
  assert.equal(added.status, 'added');
  assert.equal(added.oldPath, null);
  assert.deepEqual(added.hunks[0]!.lines[0], { kind: 'add', text: 'export const n = 1;', oldNumber: null, newNumber: 1 });

  const untracked = parseUnifiedDiff('diff --git a/x b/x\nnew file mode 100644\nindex 0000000..e69de29\n--- /dev/null\n+++ b/x\n@@ -0,0 +1,2 @@\n+a\n+b\n');
  assert.equal(untracked.status, 'added');
  assert.equal(untracked.additions, 2);

  const deleted = parseUnifiedDiff('diff --git a/old.ts b/old.ts\ndeleted file mode 100644\n--- a/old.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n');
  assert.equal(deleted.status, 'deleted');
  assert.equal(deleted.deletions, 2);

  const renamed = parseUnifiedDiff('diff --git a/a.ts b/b.ts\nsimilarity index 90%\nrename from a.ts\nrename to b.ts\n--- a/a.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-x\n+y\n');
  assert.equal(renamed.status, 'renamed');
  assert.equal(renamed.oldPath, 'a.ts');
  assert.equal(renamed.newPath, 'b.ts');
});

test('binary, empty and cut-off diffs do not throw', () => {
  assert.equal(parseUnifiedDiff('diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n').binary, true);
  assert.equal(parseUnifiedDiff('').hunks.length, 0);
  const cut = parseUnifiedDiff('--- a/f\n+++ b/f\n@@ -1,10 +1,10 @@\n a\n-b\n+c');
  assert.equal(cut.hunks[0]!.lines.length, 3);
  // Lines that look like file headers inside a hunk are content.
  const content = parseUnifiedDiff('--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n--- x\n+++ y\n');
  assert.deepEqual(content.hunks[0]!.lines.map(line => [line.kind, line.text]), [['del', '-- x'], ['add', '++ y']]);
  // Only the first file of several is read.
  const two = parseUnifiedDiff(`${MODIFIED}diff --git a/b b/b\n--- a/b\n+++ b/b\n@@ -1 +1 @@\n-q\n+r\n`);
  assert.equal(two.hunks.length, 2);
  // CRLF line ends are not part of the text.
  assert.equal(parseUnifiedDiff('--- a/f\r\n+++ b/f\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n').hunks[0]!.lines[1]!.text, 'b');
});

test('side by side pairs removed lines with the added lines after them', () => {
  const lines = parseUnifiedDiff(MODIFIED).hunks[0]!.lines;
  const rows = splitRows(lines);
  assert.deepEqual(rows.map(row => [row.left?.kind ?? null, row.right?.kind ?? null]), [
    ['context', 'context'], ['del', 'add'], [null, 'add'], ['context', 'context'], ['context', 'context'],
  ]);
  assert.equal(rows[1]!.left!.text, 'int a = 1;');
  assert.equal(rows[1]!.right!.text, 'int a = 2;');
});

const ctx = (count: number, from = 1): DiffLine[] => Array.from({ length: count }, (_, index) => ({ kind: 'context', text: `c${from + index}`, oldNumber: from + index, newNumber: from + index }));
const add = (text: string): DiffLine => ({ kind: 'add', text, oldNumber: null, newNumber: 1 });

test('long runs of unchanged lines fold, keeping three next to each change', () => {
  const lines = [...ctx(10), add('x'), ...ctx(12, 11), add('y'), ...ctx(2, 30)];
  const segments = foldContext(lines);
  assert.deepEqual(segments, [
    { type: 'hidden', start: 0, end: 7 },
    { type: 'lines', start: 7, end: 14 },
    { type: 'hidden', start: 14, end: 20 },
    { type: 'lines', start: 20, end: 26 },
  ]);
  // Short runs stay visible.
  assert.deepEqual(foldContext([...ctx(5), add('x'), ...ctx(5)]), [{ type: 'lines', start: 0, end: 11 }]);
  assert.deepEqual(changeBlocks(lines), [{ start: 10, end: 11 }, { start: 23, end: 24 }]);
});

test('lines git left out between hunks can be rebuilt from the new file', () => {
  const diff = parseUnifiedDiff(MODIFIED);
  assert.equal(gapBefore(diff.hunks, 0), null);
  const gap = gapBefore(diff.hunks, 1)!;
  assert.deepEqual(gap, { newStart: 6, oldStart: 5, count: 15 });
  const file = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`);
  const lines = gapLines(file, gap);
  assert.equal(lines.length, 15);
  assert.deepEqual(lines[0], { kind: 'context', text: 'line 6', oldNumber: 5, newNumber: 6 });
  assert.deepEqual(lines.at(-1), { kind: 'context', text: 'line 20', oldNumber: 19, newNumber: 20 });
  // A shorter file than the diff expects stops at its end.
  assert.equal(gapLines(file.slice(0, 8), gap).length, 3);
});
