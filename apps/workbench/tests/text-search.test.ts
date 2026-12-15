import assert from 'node:assert/strict';
import test from 'node:test';
import { findMatches } from '../lib/text-search';

test('matches are found case-insensitively, in order, across pieces', () => {
  const pieces = ['The Order service', 'cancels an order.', 'Nothing here'];
  assert.deepEqual(findMatches(pieces, 'order'), [
    { piece: 0, start: 4, end: 9 },
    { piece: 1, start: 11, end: 16 },
  ]);
  assert.deepEqual(findMatches(pieces, '  ORDER '), findMatches(pieces, 'order'), 'the query is trimmed');
});

test('an empty query finds nothing, and repeated text does not overlap', () => {
  assert.deepEqual(findMatches(['aaa'], ''), []);
  assert.deepEqual(findMatches(['aaa'], '   '), []);
  assert.deepEqual(findMatches(['aaaa'], 'aa').map(match => match.start), [0, 2]);
});

test('scripts without case are matched as written', () => {
  // Built from code points so the source stays ASCII.
  const hangul = String.fromCodePoint(0xc8fc, 0xbb38); // a two-syllable Korean word
  const khmer = String.fromCodePoint(0x1780, 0x17b6, 0x179a); // a short Khmer word
  assert.deepEqual(findMatches([`x ${hangul} y`], hangul), [{ piece: 0, start: 2, end: 4 }]);
  assert.deepEqual(findMatches([`${khmer} ${khmer}`], khmer).length, 2);
});

test('a decomposed query still finds composed text', () => {
  const composed = String.fromCodePoint(0xac00); // one precomposed syllable
  assert.equal(findMatches([`a${composed}b`], composed.normalize('NFD')).length, 1);
});

test('text whose lower case changes length is matched exactly instead of failing', () => {
  const dotted = String.fromCodePoint(0x130); // capital I with dot: lower case is two code units
  assert.deepEqual(findMatches([`${dotted}stanbul`], 'stanbul'), [{ piece: 0, start: 1, end: 8 }]);
});

test('the number of matches is capped', () => {
  assert.equal(findMatches(['ab'.repeat(50)], 'ab', 10).length, 10);
});
