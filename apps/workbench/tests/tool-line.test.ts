import assert from 'node:assert/strict';
import test from 'node:test';
import { shortPathOf, toolLine, toolLineText } from '../lib/tool-line';

test('known tools read as plain sentences, with the machine part kept apart', () => {
  assert.equal(toolLineText('Read', 'src/app.ts'), 'Reads src/app.ts');
  assert.equal(toolLineText('Grep', 'cancelOrder'), 'Searches for cancelOrder');
  assert.equal(toolLineText('Glob', '**/*.java'), 'Finds files matching **/*.java');
  assert.equal(toolLineText('Bash', 'npm test'), 'Runs npm test');
  assert.equal(toolLineText('WebSearch', 'node-pty conpty'), 'Searches the web for node-pty conpty');
  assert.equal(toolLineText('TodoWrite', 'anything'), 'Updates its plan');
  assert.deepEqual(toolLine('Read', 'src/app.ts'), { verb: 'Reads', target: 'src/app.ts', full: 'src/app.ts' });
});

test('long paths keep their last two parts and the full path for a tooltip', () => {
  assert.equal(shortPathOf('E:\\work\\orders\\src\\main\\OrderService.java'), '…/main/OrderService.java');
  assert.equal(shortPathOf('/home/me/orders/src/app.ts'), '…/src/app.ts');
  assert.equal(shortPathOf('src/app.ts'), 'src/app.ts');
  const line = toolLine('Read', 'E:\\work\\orders\\src\\main\\OrderService.java');
  assert.equal(line.target, '…/main/OrderService.java');
  assert.equal(line.full, 'E:\\work\\orders\\src\\main\\OrderService.java');
  // Only paths are shortened: a command or pattern is shown as recorded.
  assert.equal(toolLine('Bash', 'git log --oneline -5 src/a/b/c').target, 'git log --oneline -5 src/a/b/c');
});

test('nothing is invented: unknown tools keep their name, empty summaries give the verb', () => {
  assert.equal(toolLineText('mcp__github__search', 'issues'), 'mcp__github__search issues');
  assert.equal(toolLineText('Read', ''), 'Reads');
  assert.equal(toolLineText('read', 'a.ts'), 'Reads a.ts');
});
