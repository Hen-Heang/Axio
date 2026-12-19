import { getSkill } from '../agents/registry.js';

/**
 * Reusable engineering workflows: the named entry points a person starts work from,
 * such as `/ax-task` or `/ax-debug`.
 *
 * A workflow adds no procedure of its own beyond a few steps around one canonical
 * skill (`harness/skills/<id>/skill.json`), which stays the single source of the
 * procedure. Everything that shows or runs a workflow reads it from here:
 *
 * - Axio's composer (type `/`) and command palette, which resolve it to the skill's
 *   built-in template and show what it will do before anything starts;
 * - the Claude adapter, which writes the command named by `claudeCommand`.
 *
 * A workflow never widens permissions. Axio still runs Claude Code read-only; a
 * workflow whose `access` is `edits` creates the task and opens its implementation
 * setup, where the person approves changes and their own client edits.
 */

export type WorkflowCommandAccess = 'read-only' | 'edits' | 'runs-approved-commands';

/** Axio's composer modes: the lifecycle phase whose template a workflow uses. */
export type WorkflowCommandMode = 'investigate' | 'plan' | 'implement' | 'review' | 'verify' | 'handoff';

export interface WorkflowCommand {
  /** The slash command, without the slash. Always `ax-` prefixed. */
  id: string;
  /** Other names that resolve to this workflow, such as the Claude command it maps to. */
  aliases: readonly string[];
  /** What a person reads in a list: a verb and an object. */
  label: string;
  summary: string;
  /** The canonical harness skill whose procedure this workflow follows. */
  skill: string;
  /** The composer mode it selects. */
  mode: WorkflowCommandMode;
  /** The Claude Code skill directory written for it, or null when none is generated. */
  claudeCommand: string | null;
  access: WorkflowCommandAccess;
  /** Started only by the person: it edits, runs commands or prepares delivery, so a model never starts it on its own. */
  manualOnly: boolean;
  inputs: readonly string[];
  /** Steps around the skill's procedure, in order. The skill's own steps follow the first. */
  steps: readonly string[];
  /** What the person must approve, and where. Empty when nothing needs approval. */
  approvals: readonly string[];
  /** The kinds of context the workflow needs; they choose what is attached, not more. */
  context: readonly WorkflowContextKind[];
  outputs: readonly string[];
  example: string;
}

export type WorkflowContextKind =
  | 'instructions'      // AGENTS.md / CLAUDE.md and the project's declaration
  | 'stack'             // detected stack, build and test commands
  | 'branch'            // current branch and uncommitted files
  | 'diff'              // the current diff
  | 'task'              // the task's title, details and acceptance checks
  | 'evidence'          // recorded verification runs and whether they are current
  | 'docs';             // documentation pages the change affects

const workflows: readonly WorkflowCommand[] = [
  {
    id: 'ax-init',
    aliases: [],
    label: 'Set up project',
    summary: 'Inspect a repository: its stack, instructions, build and test commands and architecture, and suggest local configuration.',
    skill: 'investigate',
    mode: 'investigate',
    claudeCommand: null,
    access: 'read-only',
    manualOnly: false,
    inputs: ['The project (already registered in Axio)', 'Optional: what you want to use the project for'],
    steps: [
      'Find the instructions that already exist (AGENTS.md, CLAUDE.md, .ax/project.yaml, nested instructions) and summarize them.',
      'Detect the stack and the build, test and run commands from the project\'s own files.',
      'Describe the architecture in a few lines, with the files that show it.',
      'Suggest local configuration that is missing, as a proposal; change nothing.',
    ],
    approvals: [],
    context: ['instructions', 'stack', 'branch'],
    outputs: ['Stack and commands, each with the file it came from', 'Existing instructions and gaps', 'Suggested configuration (not applied)'],
    example: '/ax-init What do I need to know before working here?',
  },
  {
    id: 'ax-task',
    aliases: ['ax-dev', 'build'],
    label: 'Build feature',
    summary: 'A focused change: understand it, find what already exists, plan the smallest implementation, make it in your own Claude, check it, and summarize.',
    skill: 'implement-feature',
    mode: 'implement',
    claudeCommand: 'ax-task',
    access: 'edits',
    manualOnly: true,
    inputs: ['What to build, in a sentence or two', 'Optional: acceptance criteria'],
    steps: [
      'Restate the request and its acceptance criteria; name what is out of scope.',
      'Look for an existing implementation or helper before writing a new one.',
      'Plan the smallest change and the checks that prove it.',
      'Run the relevant checks and report each as passed, failed, skipped or not run.',
    ],
    approvals: ['Approve the change in the task\'s implementation setup; Axio records the working-tree baseline.', 'Your own Claude asks before each edit in the task terminal.'],
    context: ['instructions', 'stack', 'branch', 'task', 'evidence'],
    outputs: ['Changed files and why', 'Checks run with their results', 'What is still unverified'],
    example: '/ax-task Improve the login page error message',
  },
  {
    id: 'ax-debug',
    aliases: ['debug'],
    label: 'Investigate bug',
    summary: 'Read the error, reproduce safely, find the root cause with evidence, and propose the smallest fix. Fixing happens after you approve.',
    skill: 'debug',
    mode: 'investigate',
    claudeCommand: 'ax-debug',
    access: 'read-only',
    manualOnly: false,
    inputs: ['The symptom', 'Optional: the error text, failing test or log lines'],
    steps: [
      'Read the error and the code on the failing path.',
      'Separate what the evidence shows from what is assumed.',
      'Propose the smallest fix and the check that would prove it; do not apply it.',
    ],
    approvals: ['Applying the fix is a separate Build, after you approve it.'],
    context: ['instructions', 'stack', 'branch', 'task', 'evidence'],
    outputs: ['Symptom, evidence and cause', 'Proposed fix and its check', 'What could not be reproduced'],
    example: '/ax-debug The order service test fails since this morning',
  },
  {
    id: 'ax-review',
    aliases: ['review'],
    label: 'Review changes',
    summary: 'An independent read of the current changes: correctness, business logic, regressions and missing tests, by severity. Edits nothing.',
    skill: 'backend-review',
    mode: 'review',
    claudeCommand: 'ax-review',
    access: 'read-only',
    manualOnly: false,
    inputs: ['Optional: what the change is meant to do'],
    steps: [
      'Read the current diff and the code it depends on.',
      'Report findings by severity, each with file, problem, impact and fix.',
      'Name the tests that are missing.',
    ],
    approvals: [],
    context: ['instructions', 'branch', 'diff', 'task'],
    outputs: ['Findings by severity', 'Missing tests', '"No findings" when there are none'],
    example: '/ax-review Review my current changes',
  },
  {
    id: 'ax-test',
    aliases: ['ax-verify', 'test', 'verify'],
    label: 'Test project',
    summary: 'Choose the checks this change needs from the project\'s own commands, run the approved ones, and report passed, failed, skipped and blocked separately.',
    skill: 'test',
    mode: 'verify',
    claudeCommand: 'ax-verify',
    access: 'runs-approved-commands',
    manualOnly: true,
    inputs: ['Optional: which part changed'],
    steps: [
      'Read the project\'s declared and detected test commands; never invent one.',
      'Pick the checks the change affects; say which full checks are required before finishing.',
      'Run checks only from Verify, where each command is approved once and its result is recorded against the working tree.',
    ],
    approvals: ['Each command is approved once per project in Verify; a changed command asks again.'],
    context: ['stack', 'branch', 'evidence'],
    outputs: ['Each check: passed, failed, skipped, blocked or not run', 'Which recorded results are still current'],
    example: '/ax-test Run the tests for the payment module',
  },
  {
    id: 'ax-ui',
    aliases: ['ax-ui-review', 'ui'],
    label: 'Improve UI',
    summary: 'Audit the rendered interface: hierarchy, states, responsiveness at 375–1440 px, accessibility and reuse of the existing design system.',
    skill: 'frontend-review',
    mode: 'review',
    claudeCommand: 'ax-ui-review',
    access: 'read-only',
    manualOnly: false,
    inputs: ['The page or flow', 'Optional: the widths or states you care about'],
    steps: [
      'Inspect the page and its direct components, and the existing design tokens.',
      'Check loading, empty, error and populated states, keyboard access and contrast.',
      'Recommend changes that reuse existing components; say which need a browser check.',
    ],
    approvals: [],
    context: ['instructions', 'stack', 'task'],
    outputs: ['Findings with location, user impact and recommendation', 'What needs a before/after browser check'],
    example: '/ax-ui Check mobile responsiveness of the settings page',
  },
  {
    id: 'ax-doc',
    aliases: ['doc', 'docs'],
    label: 'Update documentation',
    summary: 'Update only the documentation the actual change affects, keeping history and avoiding duplicate summaries.',
    skill: 'document',
    mode: 'handoff',
    claudeCommand: 'ax-doc',
    access: 'edits',
    manualOnly: true,
    inputs: ['What changed, or which document is out of date'],
    steps: [
      'Read the change before the documents.',
      'Propose the exact edits; they are made in your own client after you approve.',
    ],
    approvals: ['Edits are made by your own client, after you approve them.'],
    context: ['instructions', 'diff', 'docs'],
    outputs: ['Documents to change and the statements that change', 'Documents left alone and why'],
    example: '/ax-doc Update the README for the new launcher',
  },
  {
    id: 'ax-finish',
    aliases: ['finish'],
    label: 'Finish task',
    summary: 'Prepare work for review: status, diff, acceptance criteria, final checks, what is unverified, a commit message, an optional PR description and a handoff. Commits nothing.',
    skill: 'handoff',
    mode: 'handoff',
    claudeCommand: 'ax-finish',
    access: 'read-only',
    manualOnly: true,
    inputs: ['Optional: anything the reviewer should know'],
    steps: [
      'Read git status and the diff; name unrelated changes and leave them alone.',
      'Check each acceptance criterion against recorded evidence; list the unverified ones.',
      'Name the final checks the project requires and whether a current result exists for each.',
      'Draft a commit message and an optional pull request description.',
      'Write the handoff so the next session can resume from it.',
    ],
    approvals: ['Committing, pushing and opening a pull request stay your decision; this workflow does none of them.'],
    context: ['branch', 'diff', 'task', 'evidence'],
    outputs: ['Status and unverified requirements', 'Commit message', 'Optional PR description', 'Handoff'],
    example: '/ax-finish Prepare this task for review',
  },
];

/** Every workflow, in the order a list shows them. */
export function listWorkflowCommands(): readonly WorkflowCommand[] {
  return workflows;
}

export const workflowCommandIds: readonly string[] = workflows.map(workflow => workflow.id);

/** The workflow a command or alias names, with or without its slash; null when none does. */
export function findWorkflowCommand(name: string): WorkflowCommand | null {
  const key = name.trim().replace(/^\//, '').toLowerCase();
  return workflows.find(workflow => workflow.id === key || workflow.aliases.includes(key)) ?? null;
}

/** The workflow's full ordered steps: its own first step, the skill's procedure, then its other steps. */
export function workflowCommandSteps(workflow: WorkflowCommand): string[] {
  const skill = getSkill(workflow.skill);
  const [first, ...rest] = workflow.steps;
  return [...(first ? [first] : []), ...(skill?.steps ?? []), ...rest];
}
