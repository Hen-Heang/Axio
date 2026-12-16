import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chromeVariables, DEFAULT_TERMINAL_SETTINGS, parseTerminalSettings, sameTerminalSettings, serializeTerminalSettings, xtermOptions,
} from '../lib/terminal-settings';

test('the defaults are JetBrains Mono at 14 px, line height 1.4, 12 px padding, on a dark theme', () => {
  assert.deepEqual(parseTerminalSettings(null), DEFAULT_TERMINAL_SETTINGS);
  const options = xtermOptions(DEFAULT_TERMINAL_SETTINGS);
  assert.match(options.fontFamily, /^"JetBrains Mono"/);
  assert.equal(options.fontSize, 14);
  assert.equal(options.lineHeight, 1.4);
  assert.equal(DEFAULT_TERMINAL_SETTINGS.padding, 12);
  assert.equal(options.theme.background, '#0b0e14');
});

test('a stored choice round-trips', () => {
  const chosen = { ...DEFAULT_TERMINAL_SETTINGS, font: 'cascadia', fontSize: 16, lineHeight: 1.2, cursorStyle: 'bar', cursorBlink: false, theme: 'graphite', scrollback: 10000, padding: 8 } as const;
  assert.deepEqual(parseTerminalSettings(serializeTerminalSettings(chosen)), chosen);
  assert.ok(!sameTerminalSettings(chosen, DEFAULT_TERMINAL_SETTINGS));
});

test('anything malformed or out of range falls back field by field', () => {
  assert.deepEqual(parseTerminalSettings('not json'), DEFAULT_TERMINAL_SETTINGS);
  assert.deepEqual(parseTerminalSettings('[1,2]'), DEFAULT_TERMINAL_SETTINGS);
  const parsed = parseTerminalSettings(JSON.stringify({
    font: 'Comic Sans', fontSize: 400, lineHeight: 1.35, cursorStyle: 'beam', cursorBlink: 'yes', theme: 'neon', scrollback: 7, padding: -4,
  }));
  assert.deepEqual(parsed, { ...DEFAULT_TERMINAL_SETTINGS, lineHeight: 1.4 });
  // A font family is never taken from storage as free text, so nothing can be injected into CSS.
  assert.equal(parseTerminalSettings(JSON.stringify({ font: 'x;} body{display:none' })).font, 'jetbrains');
});

test('a terminal theme also colours the surfaces around the screen', () => {
  assert.equal(chromeVariables('light')['--term-bg'], '#fbfbfc');
  assert.equal(chromeVariables('graphite')['--term-line'], '#252931');
});
