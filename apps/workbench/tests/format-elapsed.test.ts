import assert from 'node:assert/strict';
import test from 'node:test';
import { formatElapsed } from '../lib/format';

test('elapsed time reads in seconds, minutes, then hours', () => {
  assert.equal(formatElapsed(0), '0 s');
  assert.equal(formatElapsed(8_400), '8 s');
  assert.equal(formatElapsed(125_000), '2 min 05 s');
  assert.equal(formatElapsed(3_780_000), '1 h 03 min');
  assert.equal(formatElapsed(-5), '0 s', 'a clock skew never shows a negative time');
});
