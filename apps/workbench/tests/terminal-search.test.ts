import assert from 'node:assert/strict';
import test from 'node:test';
import { findInLines, firstFrom, MAX_MATCHES, stepMatch } from '../lib/terminal-search';

test('finds every case-insensitive match with its row and column', () => {
  const lines = ['> gradlew test', 'BUILD SUCCESSFUL', 'Test results: 3 tests, build ok'];
  assert.deepEqual(findInLines(lines, 'build'), [
    { row: 1, col: 0, length: 5 },
    { row: 2, col: 23, length: 5 },
  ]);
  assert.deepEqual(findInLines(lines, 'test').map(match => [match.row, match.col]), [[0, 10], [2, 0], [2, 16]]);
  assert.deepEqual(findInLines(lines, ''), []);
  assert.deepEqual(findInLines(lines, 'nothing'), []);
});

test('text is matched as typed, not as a pattern', () => {
  assert.equal(findInLines(['a.b axb'], 'a.b').length, 1);
  assert.equal(findInLines(['(x)'], '(x)').length, 1);
});

test('Korean text is found', () => {
  assert.deepEqual(findInLines(['빌드 성공', '테스트 실패: 빌드'], '빌드').map(match => match.row), [0, 1]);
});

test('the count is bounded', () => {
  assert.equal(findInLines(Array.from({ length: 2000 }, () => 'aa'), 'a').length, MAX_MATCHES);
});

test('next and previous wrap around, and Find starts from the visible top', () => {
  assert.equal(stepMatch(3, -1, 1), 0);
  assert.equal(stepMatch(3, -1, -1), 2);
  assert.equal(stepMatch(3, 2, 1), 0);
  assert.equal(stepMatch(3, 0, -1), 2);
  assert.equal(stepMatch(0, 0, 1), -1);
  const matches = findInLines(['x', '', 'x', 'x'], 'x');
  assert.equal(firstFrom(matches, 1), 1);
  assert.equal(firstFrom(matches, 9), 0, 'past the end: back to the first');
  assert.equal(firstFrom([], 0), -1);
});
