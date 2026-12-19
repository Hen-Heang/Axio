import assert from 'node:assert/strict';
import { test } from 'node:test';
import { personTyped } from '../lib/server/terminals';
// A follow-up waits only for what the person typed, never for replies the terminal sends itself.
test('automatic terminal replies are not typing', () => {
  for (const s of ['\x1b[I', '\x1b[O', '\x1b[12;40R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b]11;rgb:1111/1111/1111\x1b\\', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b[I\x1b[?62;22c', '\x1b[<35;73;3M', '\x1b[I\x1b[<0;73;3M\x1b[<0;73;3m']) assert.equal(personTyped(s), false, JSON.stringify(s));
  for (const s of ['a', '\r', '\x1b[A', '\x1b', 'yes\r', '\x1b[Ihello']) assert.equal(personTyped(s), true, JSON.stringify(s));
});
