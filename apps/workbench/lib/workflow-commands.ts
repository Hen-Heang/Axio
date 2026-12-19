/*
 * Workflow commands in the composer (`/ax-task …`). Pure and client-safe: the list comes
 * from the server (harness/core/workflow-commands), which is the one source; this file
 * only matches what the person typed against it. Choosing a workflow picks a template
 * and a mode and adds the workflow's own steps to the task's details. It never widens
 * what the assistant may do, and it never runs Claude Code's own slash command.
 */

export type WorkflowContextKind = 'instructions' | 'stack' | 'branch' | 'diff' | 'task' | 'evidence' | 'docs';

export interface WorkflowSummary {
  id: string;
  aliases: string[];
  label: string;
  summary: string;
  mode: 'investigate' | 'plan' | 'implement' | 'review' | 'verify' | 'handoff';
  /** The built-in template it uses: the canonical skill's id. */
  templateId: string;
  access: 'read-only' | 'edits' | 'runs-approved-commands';
  manualOnly: boolean;
  /** The Claude Code command generated for it, or null. Shown, never run by Axio. */
  claudeCommand: string | null;
  inputs: string[];
  /** The workflow's own steps, added to the task's details. */
  ownSteps: string[];
  /** Its own steps with the skill's procedure: what the prompt asks for, in order. */
  steps: string[];
  approvals: string[];
  context: WorkflowContextKind[];
  outputs: string[];
  example: string;
}

export const CONTEXT_LABELS: Record<WorkflowContextKind, string> = {
  instructions: 'Project instructions (AGENTS.md, CLAUDE.md)',
  stack: 'Detected stack and commands',
  branch: 'Current branch and changed files',
  diff: 'The current diff',
  task: 'This task’s details and acceptance checks',
  evidence: 'Recorded check results and whether they are current',
  docs: 'Documentation the change affects',
};

export const ACCESS_LABELS: Record<WorkflowSummary['access'], string> = {
  'read-only': 'Read-only: Claude Code can read and search the project folder, nothing else.',
  edits: 'Changes are made only by your own client after you approve them; Axio’s Claude Code stays read-only.',
  'runs-approved-commands': 'Runs only commands you approved once for this project, from Verify.',
};

const NAME = /^\/([a-z][a-z0-9-]*)?$/i;
const COMMAND = /^\/([a-z][a-z0-9-]*)(?:\s+|$)/i;

function names(workflow: WorkflowSummary): string[] {
  return [workflow.id, ...workflow.aliases];
}

/** Workflows to suggest while the person is still typing a command name (`/`, `/ax-d`). */
export function workflowSuggestions(text: string, workflows: readonly WorkflowSummary[]): WorkflowSummary[] {
  const match = NAME.exec(text.trimStart());
  if (!match) return [];
  const typed = (match[1] ?? '').toLowerCase();
  const labelled = (workflow: WorkflowSummary) => workflow.label.toLowerCase().split(/\s+/).some(word => word.startsWith(typed));
  return workflows.filter(workflow => !typed || names(workflow).some(name => name.startsWith(typed)) || labelled(workflow));
}

export interface ParsedCommand {
  workflow: WorkflowSummary;
  /** What follows the command: the task, first line its name. */
  rest: string;
}

/** The workflow the text starts with (`/ax-task Improve …`), or null when it names none. */
export function parseWorkflowCommand(text: string, workflows: readonly WorkflowSummary[]): ParsedCommand | null {
  const trimmed = text.trimStart();
  const match = COMMAND.exec(trimmed);
  if (!match) return null;
  const name = (match[1] ?? '').toLowerCase();
  const workflow = workflows.find(candidate => names(candidate).includes(name));
  if (!workflow) return null;
  // Only a complete name counts: `/ax-d` while typing is a suggestion, not a choice.
  if (trimmed.length === match[0].length && !/\s$/.test(trimmed)) return null;
  return { workflow, rest: trimmed.slice(match[0].length) };
}

/** The block added to the task's details, so the task records which workflow it followed. */
export function workflowDetails(workflow: WorkflowSummary): string {
  return [
    `Workflow: ${workflow.label} (/${workflow.id}).`,
    'In addition to the procedure below:',
    ...workflow.ownSteps.map(step => `- ${step}`),
    `Report: ${workflow.outputs.join('; ')}.`,
  ].join('\n');
}
