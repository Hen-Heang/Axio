import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checks, onPath } from './check-prereqs.mjs';

test('every check says what it found and how to fix it, and Rust is required', () => {
  const results = checks();
  for (const result of results) {
    assert.equal(typeof result.name, 'string');
    assert.equal(typeof result.ok, 'boolean');
    assert.ok(result.found, `${result.name} reports what it found`);
    assert.ok(result.fix, `${result.name} says how to fix it`);
  }
  assert.ok(results.some((result) => result.name.startsWith('Rust') && result.required));
  assert.ok(results.some((result) => result.name.startsWith('Claude') && !result.required), 'Claude Code is optional');
});

test('a program is found on PATH without being run, including a .cmd on Windows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'axio-path-'));
  try {
    const name = process.platform === 'win32' ? 'fake-tool.cmd' : 'fake-tool';
    writeFileSync(join(dir, name), process.platform === 'win32' ? '@exit 1\r\n' : '#!/bin/sh\nexit 1\n');
    const found = onPath('fake-tool', { PATH: dir, Path: dir, PATHEXT: '.EXE;.CMD' });
    assert.equal(found, join(dir, name));
    assert.equal(onPath('no-such-tool', { PATH: dir, Path: dir, PATHEXT: '.EXE;.CMD' }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
