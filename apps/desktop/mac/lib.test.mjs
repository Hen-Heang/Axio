import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENV_MARK, appScript, browserCandidates, dialogAnswer, infoPlist, pidsFrom, processRows, safeForScript, shellEnvFrom } from './lib.mjs';

test('the login shell environment keeps PATH, Axio settings and locale only, between the marks', () => {
  const output = `Welcome banner\n${ENV_MARK}PATH=/opt/homebrew/bin:/usr/bin\0AX_WORKBENCH_PORT=4327\0ANTHROPIC_API_KEY=sk-x\0LANG=en_US.UTF-8\0HOME=/Users/x\0${ENV_MARK}trailing`;
  assert.deepEqual(shellEnvFrom(output), { PATH: '/opt/homebrew/bin:/usr/bin', AX_WORKBENCH_PORT: '4327', LANG: 'en_US.UTF-8' });
  assert.deepEqual(shellEnvFrom('no marks at all'), {});
  assert.deepEqual(shellEnvFrom(`${ENV_MARK}PATH=/a=b\0${ENV_MARK}`), { PATH: '/a=b' });
});

test('process ids and rows are read from lsof and ps output', () => {
  assert.deepEqual(pidsFrom('123\n456\n123\n\n'), [123, 456]);
  assert.deepEqual(pidsFrom(''), []);
  assert.deepEqual(processRows('  1     0\n 512   1\nbad line\n'), [{ pid: 1, parent: 0 }, { pid: 512, parent: 1 }]);
});

test('Chrome is preferred, then Edge and Chromium, system then personal Applications', () => {
  const list = browserCandidates('/Users/x');
  assert.equal(list[0], '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  assert.equal(list[1], '/Users/x/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  assert.ok(list.some(path => path.includes('Microsoft Edge')));
});

test('the app script holds only quoted paths, starts the launcher in the background and refuses unsafe paths', () => {
  const script = appScript({ node: '/opt/homebrew/bin/node', launcher: '/Users/x/My Code/axio-launcher-mac.mjs', args: ['--stop'] });
  assert.match(script, /^#!\/bin\/sh\n/);
  assert.match(script, /"\/opt\/homebrew\/bin\/node" "\/Users\/x\/My Code\/axio-launcher-mac\.mjs" --stop <\/dev\/null >\/dev\/null 2>&1 &/);
  for (const bad of ['relative/node', '/a/$(rm)', '/a/`x`', '/a/"q', '/a/b\\c']) {
    assert.equal(safeForScript(bad), false, bad);
    assert.throws(() => appScript({ node: bad, launcher: '/l.mjs' }));
  }
  assert.throws(() => appScript({ node: '/n', launcher: '/l.mjs', args: ['; rm -rf ~'] }));
});

test('Info.plist is a background app and escapes its values', () => {
  const plist = infoPlist({ name: 'A & B', id: 'local.axio.launcher', icon: 'axio.icns' });
  assert.match(plist, /<key>LSUIElement<\/key>\n  <true\/>/);
  assert.match(plist, /<string>A &amp; B<\/string>/);
  assert.match(plist, /<key>CFBundleIconFile<\/key>\n  <string>axio.icns<\/string>/);
  assert.doesNotMatch(infoPlist({ name: 'Axio', id: 'x' }), /CFBundleIconFile/);
});

test('a dialog answer is the button it names, or null when cancelled', () => {
  assert.equal(dialogAnswer('button returned:Yes\n'), 'Yes');
  assert.equal(dialogAnswer('button returned:OK, gave up:false'), 'OK');
  assert.equal(dialogAnswer(''), null);
});
