import assert from 'node:assert/strict';
import test from 'node:test';
import { paletteEntries } from '../lib/palette';
import { workflowSummaries } from '../lib/server/workspace';
import { parseWorkflowCommand, workflowDetails, workflowSuggestions } from '../lib/workflow-commands';

const workflows = workflowSummaries();

test('the composer offers every catalog workflow, each using a built-in template', () => {
  assert.deepEqual(workflows.map(workflow => workflow.id), ['ax-init', 'ax-task', 'ax-debug', 'ax-review', 'ax-test', 'ax-ui', 'ax-doc', 'ax-finish']);
  for (const workflow of workflows) {
    assert.ok(workflow.steps.length > workflow.ownSteps.length, `${workflow.id} lost its skill procedure`);
  }
});

test('typing a slash lists workflows; a partial name narrows them; text after a space does not', () => {
  assert.equal(workflowSuggestions('/', workflows).length, workflows.length);
  // ax-task answers to its alias ax-dev as well.
  assert.deepEqual(workflowSuggestions('/ax-d', workflows).map(w => w.id), ['ax-task', 'ax-debug', 'ax-doc']);
  assert.deepEqual(workflowSuggestions('/ax-fi', workflows).map(w => w.id), ['ax-finish']);
  assert.deepEqual(workflowSuggestions('/rev', workflows).map(w => w.id), ['ax-review']);
  assert.deepEqual(workflowSuggestions('/ax-task Improve', workflows), []);
  assert.deepEqual(workflowSuggestions('Fix /ax-task', workflows), []);
  assert.deepEqual(workflowSuggestions('', workflows), []);
});

test('a complete command chooses the workflow and leaves the rest as the task', () => {
  const parsed = parseWorkflowCommand('/ax-task Improve the login page\nKeep the API', workflows);
  assert.equal(parsed?.workflow.id, 'ax-task');
  assert.equal(parsed?.rest, 'Improve the login page\nKeep the API');
  assert.equal(parseWorkflowCommand('/ax-verify run them', workflows)?.workflow.id, 'ax-test');
  assert.equal(parseWorkflowCommand('/ax-task ', workflows)?.rest, '');
  // Still typing, unknown, or not at the start: no workflow.
  assert.equal(parseWorkflowCommand('/ax-task', workflows), null);
  assert.equal(parseWorkflowCommand('/ax-nothing here', workflows), null);
  assert.equal(parseWorkflowCommand('Please /ax-task this', workflows), null);
});

test('the workflow block names the workflow and its own steps, so the task records what was asked', () => {
  const finish = workflows.find(workflow => workflow.id === 'ax-finish')!;
  const block = workflowDetails(finish);
  assert.match(block, /^Workflow: Finish task \(\/ax-finish\)\./);
  for (const step of finish.ownSteps) assert.ok(block.includes(step));
});

test('only read-only workflows send to Claude Code directly; the others say what is approved', () => {
  for (const workflow of workflows) {
    if (workflow.access !== 'read-only') assert.ok(workflow.manualOnly && workflow.approvals.length > 0, workflow.id);
  }
  assert.equal(workflows.find(workflow => workflow.id === 'ax-task')!.mode, 'implement');
});

test('Search lists each workflow as a command that only opens Home with it typed', () => {
  const entries = paletteEntries({ projects: [], tasks: [], sessions: [], templates: [], workflows: workflows.map(({ id, label, summary }) => ({ id, label, summary })) }, [], { onTaskPage: false });
  const task = entries.find(entry => entry.id === 'workflow:ax-task');
  assert.equal(task?.href, '/?new=1&workflow=ax-task');
  assert.equal(task?.action, undefined);
});
