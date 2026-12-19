import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { getSkill } from '../core/agents/registry.js';
import { findWorkflowCommand, listWorkflowCommands, workflowCommandSteps } from '../core/workflow-commands/catalog.js';
import { projectSkillContents } from '../adapters/claude/skills.js';

const repo = new URL('../../', import.meta.url);

test('every workflow command is ax-prefixed, uniquely named and follows a registered skill', () => {
  const names = new Set<string>();
  for (const workflow of listWorkflowCommands()) {
    assert.match(workflow.id, /^ax-[a-z]+$/);
    for (const name of [workflow.id, ...workflow.aliases]) {
      assert.ok(!names.has(name), `${name} names two workflows`);
      names.add(name);
    }
    assert.ok(getSkill(workflow.skill), `${workflow.id} follows unknown skill ${workflow.skill}`);
    assert.ok(workflow.steps.length > 0 && workflow.outputs.length > 0 && workflow.inputs.length > 0);
    assert.match(workflow.example, new RegExp(`^/${workflow.id} `));
  }
});

test('a workflow that edits or runs commands is manual-only and names its approvals', () => {
  for (const workflow of listWorkflowCommands()) {
    if (workflow.access !== 'read-only') {
      assert.equal(workflow.manualOnly, true, workflow.id);
      assert.ok(workflow.approvals.length > 0, `${workflow.id} must say what is approved`);
    }
  }
});

test('commands resolve by id or alias, with or without the slash, and nothing else', () => {
  assert.equal(findWorkflowCommand('/ax-task')?.id, 'ax-task');
  assert.equal(findWorkflowCommand('AX-VERIFY')?.id, 'ax-test');
  assert.equal(findWorkflowCommand('ax-ui-review')?.id, 'ax-ui');
  assert.equal(findWorkflowCommand('/ax-unknown'), null);
  assert.equal(findWorkflowCommand(''), null);
});

test('a workflow\'s steps include its skill\'s procedure, so the two cannot drift', () => {
  for (const workflow of listWorkflowCommands()) {
    const steps = workflowCommandSteps(workflow);
    for (const step of getSkill(workflow.skill)!.steps) assert.ok(steps.includes(step), `${workflow.id} lost "${step}"`);
  }
});

test('every Claude command a workflow names is generated, and generated ones say they are manual-only', () => {
  for (const workflow of listWorkflowCommands()) {
    if (!workflow.claudeCommand) continue;
    const contents = projectSkillContents.get(workflow.claudeCommand);
    assert.ok(contents, `${workflow.id} names ${workflow.claudeCommand}, which is not generated`);
  }
  for (const id of ['ax-doc', 'ax-finish']) {
    const contents = projectSkillContents.get(id)!;
    assert.match(contents, /^---\nname: ax-[a-z]+\ndescription: ".+"\nargument-hint: .+\ndisable-model-invocation: true\n---\n/);
    assert.match(contents, /\$ARGUMENTS/);
    for (const step of getSkill(findWorkflowCommand(id)!.skill)!.steps) assert.ok(contents.includes(step));
  }
});

test('this repository\'s own generated workflow commands match the generator', async () => {
  for (const id of ['ax-doc', 'ax-finish']) {
    const onDisk = await readFile(new URL(`.claude/skills/${id}/SKILL.md`, repo), 'utf8');
    assert.equal(onDisk, projectSkillContents.get(id), `.claude/skills/${id}/SKILL.md is out of date; regenerate it`);
  }
});

test('CLAUDE.md no longer imports a historical handoff into every session', async () => {
  const entry = await readFile(new URL('CLAUDE.md', repo), 'utf8');
  assert.match(entry, /^@AGENTS\.md$/m);
  assert.doesNotMatch(entry, /^@docs\//m, 'CLAUDE.md imports a document from docs/');
  assert.doesNotMatch(entry, /Phase 3, which was interrupted/);
});
