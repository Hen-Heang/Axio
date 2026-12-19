import assert from 'node:assert/strict';
import test from 'node:test';
import { planSummary } from '../lib/idea-plan';

test('the Approve & Build summary reads the first version, technology and mentioned commands', () => {
  const plan = [
    '## Summary', 'A counter.',
    '## First version (must have)', '- Shows 0', '- A +1 button', '1. Works with Enter',
    '## Technology', 'Plain HTML, CSS and JavaScript, no dependencies.',
    '## How we will know it works', 'Open `index.html` or run `npx serve .` then `git status`.',
    '```sh', '$ npm test', 'echo not-a-command-we-list', '```',
  ].join('\n');
  const summary = planSummary(plan);
  assert.deepEqual(summary.firstVersion, ['Shows 0', 'A +1 button', 'Works with Enter']);
  assert.equal(summary.technology, 'Plain HTML, CSS and JavaScript, no dependencies.');
  assert.deepEqual(summary.commands, ['npx serve .', 'git status', 'npm test']);
  assert.deepEqual(planSummary('no headings').commands, []);
});
