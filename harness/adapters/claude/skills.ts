/**
 * Procedures written into a generated project's Claude workspace.
 *
 * A skill is a procedure, and an agent is a role. Keeping that distinction is the
 * whole reason these files are separate from `agents.ts`: a procedure says what
 * steps to take, a role says who is accountable and what they may touch, and
 * collapsing the two produces a workspace where nobody can say which is which.
 *
 * Each file carries frontmatter, because that is what makes it invocable as a slash
 * command in the client. Writing the body without it would produce documentation
 * that looks like a skill and never runs as one.
 *
 * Every command here is named `ax-<purpose>`, and any future one must be too. The
 * client's own commands and a third party's occupy the same flat namespace, so a
 * generated `/verify` is a name AX does not own: it can collide, and when it does
 * not, a developer still cannot tell whether it came from AX or from the client.
 * The prefix makes the answer visible in the name. `/ax-init`, which is installed
 * into a person's own configuration rather than into a project, already followed it.
 */

import { getSkill } from '../../core/agents/registry.js';
import { findWorkflowCommand, workflowCommandSteps, type WorkflowCommand } from '../../core/workflow-commands/catalog.js';

interface SkillSource {
  /** Directory name under `.claude/skills/`, and the slash command it becomes. */
  name: string;
  description: string;
  body: string;
}

function skill({ name, description, body }: SkillSource): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}`;
}

const axPlan = skill({
  name: 'ax-plan',
  description: 'Turn a request into a bounded implementation plan. Inspects code and writes no changes.',
  body: `# AX plan

Produce a plan. Change nothing.

1. Restate the request in one sentence, and name what would make it done.
2. Inspect the code that the request touches, and its direct dependencies.
3. Identify the boundaries affected: modules, APIs, database, authorization, UI.
4. Identify the contracts that must stay stable, and say why each one matters.
5. Identify the tests that already cover this area, and the ones that do not exist.
6. Identify the risks, and anything that needs a human decision.

## Output

- Goal, in one sentence.
- Files or boundaries to change, each with a reason.
- Behavior to preserve.
- Checks to run afterwards, named as commands.
- Open questions for the human, or "none".

A plan is not permission. It does not authorize edits, migrations, deployments, or
tool access, and producing one does not begin the work.
`,
});

const axDev = skill({
  name: 'ax-dev',
  description: 'Implement a requested change: investigate, plan, edit, verify, and report honestly.',
  body: `# AX dev

Investigate → plan → implement → verify → inspect the diff → hand off.

1. Restate the requested behavior and identify the affected boundary.
2. Read direct dependencies, existing tests, and the relevant \`.ax/context\` document.
3. Plan the smallest coherent edit. State it if more than one file is involved.
4. Implement without changing unrelated contracts.
5. Run the narrowest useful check, then broader checks when the change justifies them.
6. Read the final diff before reporting on it.

## Rules

- Smallest compatible change. Reuse existing abstractions rather than adding parallel ones.
- Do not refactor unrelated code, rename for taste, or reformat files you did not need to touch.
- Do not weaken authentication, authorization, validation, or an existing guard.
- Do not invent an API, a column, a config key, or a library function. Look it up.
- Do not change database structure unless that was what was asked for.
- Report what was run and what it returned. An unrun check is unrun, not a pass.

## Output

Changed files, what each change does, commands run with their results, and anything
left unverified or undecided.
`,
});

const axDebug = skill({
  name: 'ax-debug',
  description: 'Diagnose a bug before changing anything, then make the smallest fix that is justified.',
  body: `# AX debug

Understand the failure before editing. A fix applied to a guess is a second bug.

1. Reproduce it, or state precisely why it cannot be reproduced here.
2. Collect evidence: the error, the stack, the failing input, the log line, the test.
3. Read the code on the actual path, not the code that looks related.
4. Form hypotheses, and say what observation would rule each one out.
5. Narrow to a cause you can point at in a file.
6. Make the smallest fix that addresses that cause.
7. Add or adjust a check that fails without the fix and passes with it.

## Rules

- Do not change code to see what happens. Change it because a hypothesis predicts it.
- Do not widen a type, catch an exception, or add a null guard to make a symptom stop.
- If the cause cannot be found, say so and report the evidence gathered. That is a
  real result; a speculative fix presented as a diagnosis is not.

## Output

Symptom, evidence, cause, fix, and the check that now covers it.
`,
});

const axReview = skill({
  name: 'ax-review',
  description: 'Review a diff for correctness, authorization, security, and data integrity first.',
  body: `# AX review

Review the diff. Read the surrounding code that the diff depends on.

Priority order, highest first:

1. Correctness — does it do what it claims, including at the edges.
2. Authorization — can the wrong caller reach it.
3. Security — injection, secret handling, untrusted input, unsafe defaults.
4. Data integrity — constraints, uniqueness, partial writes, lost updates.
5. Concurrency and transactions — boundaries, isolation, retries.
6. API contracts — breaking changes to callers, serialized shapes, error codes.
7. Architecture — does it fit the boundaries this project already has.
8. Testing gaps — what could break without a test failing.
9. Maintainability — naming and structure, only where it genuinely obstructs.

## Every finding says

- **Location** — file and line.
- **Problem** — what is wrong.
- **Impact** — what happens because of it, and to whom.
- **Fix** — a concrete change, not a direction.

Do not produce style-only findings, restate what the code does, or pad a review to
look thorough. "No findings above maintainability" is a valid review.
`,
});

const axUiReview = skill({
  name: 'ax-ui-review',
  description: 'Review a frontend change for states, responsiveness, accessibility, and reuse.',
  body: `# AX UI review

1. Confirm the requested flow, and inspect the page and its direct components.
2. Check hierarchy, spacing, typography, and reuse of existing primitives.
3. Check every state: loading, empty, error, unauthorized, and populated.
4. Check responsive layout at roughly 375px, 768px, 1024px, and 1440px, and that
   nothing scrolls horizontally by accident.
5. Check keyboard reachability, visible focus, labels and accessible names, contrast,
   image alternatives, and touch target size.
6. Check that client/server boundaries, API usage, auth behavior, and data ownership
   are unchanged.

Report each finding with a location, the user impact, and a concrete recommendation.

A successful build is not evidence of visual correctness, and neither is a
screenshot of the one state that was easy to reach.
`,
});

const axVerify = skill({
  name: 'ax-verify',
  description: 'Run this project\'s declared quality pipeline through the AX CLI and report the real outcomes.',
  body: `# AX verify

Use the project's declared pipeline rather than commands you remember.

1. Read \`.ax/project.yaml\` to see what this project declares.
2. Preview the pipeline:

   \`\`\`bash
   ax quality
   \`\`\`

   This runs nothing. It shows each stage, whether a command is configured, and where
   that command came from.

3. If the person asked for verification and the gates are appropriate to run:

   \`\`\`bash
   ax quality --execute
   \`\`\`

   This runs the declared commands. Ask first if that has not already been agreed —
   a test suite can touch a database, a port, or a network.

4. If AX is not installed or the project has no declaration, fall back to the project's
   own documented commands and say that is what you did.

## Reporting

Four outcomes, and they are not interchangeable:

- **passed** — it ran and succeeded.
- **failed** — it ran and did not succeed.
- **unavailable** — the command is not runnable here (not installed, unsupported form).
- **unrun** — nothing ran.

Never report unrun or unavailable as passed, and never summarize a mixed result as
"verified". Quote the failing output rather than describing it.
`,
});

const axTask = skill({
  name: 'ax-task',
  description: 'Run a full AX development cycle for one request: investigate, plan, implement, verify, review, QA, hand off.',
  body: `# AX task

The full cycle for one request, run in order. Each stage finishes before the next
begins; none of them runs in parallel with another.

> This is a staged procedure, not an autonomous loop. The human stays responsible for
> product, architectural, security, deployment, and business decisions. Stop and ask
> whenever the next step would make one of those for them.

## 1. Understand

Restate the request. Name what "done" means, and what is explicitly out of scope.
If the request is ambiguous in a way that changes the work, ask now rather than later.

## 2. Investigate

Read the relevant code, \`.ax/context/\`, and \`AGENTS.md\`. Find the boundary the
change belongs to. Do not read the whole repository; find the seam efficiently.

## 3. Classify

Say which areas are affected: backend, frontend, database, infrastructure, tests,
documentation. This decides which reviews matter at stage 7.

## 4. Plan

Follow \`/ax-plan\`. Produce the plan before editing. If the plan turns out larger
than the request implied, say so and let the human decide the scope.

## 5. Implement

Follow \`/ax-dev\`. Smallest compatible change. No unrelated refactors.

## 6. Verify

Follow \`/ax-verify\`. Run the gates this project declares. Record real outcomes.

## 7. Review

Follow \`/ax-review\` on the diff you produced, and \`/ax-ui-review\` as well if the
change touched the interface. Review your own diff as if someone else wrote it.

## 8. QA

Exercise the behavior that was asked for, including the failure paths. State what was
checked and what could not be checked here.

## 9. Hand off

Report in exactly this shape:

\`\`\`text
Task:
Status:

Changed:
- file — what and why

Architecture impact:
- boundaries crossed, contracts touched, or "none"

Verification:
- command — passed / failed / unavailable / unrun

Review:
- findings, or "none above maintainability"

Risks:
- what could go wrong that the checks would not catch

Unverified:
- what was not run or not checked, and why

Human decisions needed:
- what only the human should decide, or "none"

Delivery:
- not executed

Next:
- run /ax-git when you want to branch, commit and push, or "none" if the change is not ready
\`\`\`

Leave no section out. "None" is an answer; an omitted section reads as a claim.

This procedure never branches, commits, pushes, opens a pull request, or deploys.
Delivery is a separate decision the human makes afterwards, through \`/ax-git\`,
\`/ax-pr\` and \`/ax-deploy\`. Say "ready for delivery" in Status only when every
check this project declares passed and nothing above is left for a human to decide.
`,
});

const axGit = skill({
  name: 'ax-git',
  description: 'Branch, commit exactly the task\'s files, and push the working branch through the AX CLI, after approval.',
  body: `# AX git

Deliver a finished change to a working branch through \`ax git\`, which is the only
thing that mutates git here. You choose the files and the words; AX checks them,
shows the plan, and carries out exactly that plan.

## 1. Inspect

Read the state without changing it:

\`\`\`bash
git status --porcelain
git diff --stat
\`\`\`

## 2. Choose

- **Files**: only the files this task changed. Name each one. Never a directory,
  never \`.\`, never a file you did not work on — leave unrelated edits alone and
  mention them to the person instead.
- **Branch**: \`<type>/<short-description>\`, where type is feat, fix, chore, docs,
  refactor, test, perf, build, ci, style, hotfix or ax. Never the default branch.
- **Message**: this project's commit convention, subject line at most 100 characters.

## 3. Preview

\`\`\`bash
ax git --branch feat/short-description --message "feat: what changed" --file path/one --file path/two
\`\`\`

This changes nothing. Show the person the whole plan: files, branch, commit
message, actions, policy decisions, and the \`Plan:\` identifier. If it is blocked,
report the blockers; do not work around them.

## 4. Execute, only after the person approves this plan

\`\`\`bash
ax git --execute --plan <id> --branch … --message … --file …
\`\`\`

Use exactly the same arguments as the preview. If AX says the plan changed, preview
again and show the person the new plan; never reuse an identifier.

## 5. Report

Branch, commit SHA, pushed or not, and anything AX refused or stopped at.

## Rules

- Do not run \`git add\`, \`git commit\`, \`git push\`, \`git switch -c\` or \`git checkout -b\`
  yourself. If \`ax\` is not installed or \`ax git\` cannot do what is needed, say so and
  stop. Falling back to raw git is exactly what this procedure exists to prevent.
- Never force push, never push the default branch, never reset, rebase, amend a
  pushed commit, or delete a branch.
- Never stage a secret, key, certificate, or \`.env\` file, and never ask AX to.
- Approval is per plan. An approval for one plan is not approval for the next.
`,
});

const axPr = skill({
  name: 'ax-pr',
  description: 'Prepare a pull request for a pushed working branch and create it through the AX CLI, after approval. Never merges.',
  body: `# AX pull request

Propose a pushed working branch for review through \`ax pr\`. Pull requests ask
other people to act, so AX requires the person's approval for each one.

## 1. Check

- The branch was pushed with \`/ax-git\`, and you know its commit.
- What \`/ax-verify\` reported for that commit. \`ax pr\` shows the recorded quality run.
- Whether a review was done, and its result.

## 2. Prepare

- **Title**: the change in one line, in this project's convention.
- **Body**: what changed and why, how it was verified (commands and outcomes),
  and anything unverified or left for a human. Never include a secret or a token.

## 3. Preview

\`\`\`bash
ax pr --title "feat: what changed" --body "…"
\`\`\`

Add \`--base <branch>\` if the target is not the default branch. Show the person the
whole plan, including quality, policy, warnings and the \`Plan:\` identifier.

## 4. Create, only after the person approves this plan

\`\`\`bash
ax pr --execute --plan <id> --approved-by "<the person's name>" --title … --body …
\`\`\`

\`--approved-by\` names the person who approved it. Never fill it in yourself before
they have said yes to this exact plan.

## 5. Report

The pull request number and URL, head, base, and commit. Then \`ax ci\` shows its checks.

## Rules

- Never merge, never approve your own pull request, never change branch protection,
  never bypass or re-run required checks to make them pass.
- Do not run \`gh pr create\`, \`gh pr merge\`, or \`gh api\` yourself when \`ax pr\` can do
  it. If AX cannot, say so and stop.
- Pending CI is not passed. Absent CI is not passed.
`,
});

const axDeploy = skill({
  name: 'ax-deploy',
  description: 'Plan and, when permitted, start a declared non-production deployment of one exact commit through the AX CLI.',
  body: `# AX deploy

Deploy one exact, pushed, verified commit to a declared target through \`ax deploy\`.
Production is denied by AX policy and cannot be reached from here.

## 1. Inspect

\`\`\`bash
ax deploy
\`\`\`

This lists the declared targets, their environments and the policy decision for
each. Confirm with the person which target they mean. Never choose production, and
never choose a target the person did not ask for.

## 2. Check

- The tree is clean and HEAD is the commit to deploy.
- \`ax quality --execute\` passed on that commit (\`/ax-verify\`).
- CI: \`ax ci\`. Staging requires passed.

## 3. Preview

\`\`\`bash
ax deploy --target <id>
\`\`\`

Show the person the plan: target, environment, provider, commit, verification, CI,
policy, and the \`Plan:\` identifier. If it is blocked or denied, report why and stop.

## 4. Execute, only when the person asks for this plan

\`\`\`bash
ax deploy --execute --plan <id> --target <id>
\`\`\`

A staging target also needs \`--approved-by "<the person's name>"\`, given only after
they have approved this exact plan.

## 5. Report

The exact result. \`DISPATCHED\` means the provider accepted the request; it is not a
finished deployment. Check the outcome with \`ax ci\` and say what you saw.

## Rules

- Do not run a provider's deploy command yourself (\`vercel\`, \`gh workflow run\`,
  \`railway\`, \`fly\`, \`kubectl\`, \`helm\`, \`terraform\`) when AX owns the target.
- Never deploy uncommitted changes, and never report an unstarted or dispatched
  deployment as a success.
- Production is denied. Do not look for a way around that; tell the person it is a
  human action outside AX.
`,
});


/**
 * A command generated from a workflow in `harness/core/workflow-commands/catalog.ts` and its
 * canonical skill, so the procedure has one source. `disable-model-invocation` keeps
 * Claude from starting a manual-only workflow on its own; `$ARGUMENTS` carries what the
 * person typed after the command.
 */
function workflowSkill(id: string): string {
  const workflow = findWorkflowCommand(id) as WorkflowCommand;
  const procedure = getSkill(workflow.skill);
  if (!procedure || workflow.claudeCommand !== id) throw new Error(`Workflow ${id} cannot generate a Claude command.`);
  const list = (items: readonly string[]) => items.map(item => `- ${item}`).join('\n');
  const front = [
    '---',
    `name: ${id}`,
    `description: ${JSON.stringify(workflow.summary)}`,
    `argument-hint: ${JSON.stringify(workflow.inputs[0] ?? '')}`,
    ...(workflow.manualOnly ? ['disable-model-invocation: true'] : []),
    '---',
  ].join('\n');
  return `${front}

# ${workflow.label} (/${id})

Generated from the \`${workflow.id}\` workflow and the \`${procedure.id}\` skill in the AX harness.
Edit those, not this file.

Request: $ARGUMENTS

## Inputs

${list(workflow.inputs)}

## Steps

${workflowCommandSteps(workflow).map((step, index) => `${index + 1}. ${step}`).join('\n')}

## Output

${list([...workflow.outputs, ...procedure.outputs])}

## Before finishing, check

${list(procedure.verification)}

## Stop and say so when

${list(procedure.escalation)}

## Permissions

${list(workflow.approvals.length ? workflow.approvals : ['Nothing here needs approval: it reads and reports.'])}
- Never commit, push, merge, deploy, read a secret or write to a database as part of this command.
- Report each check as passed, failed, skipped, blocked or not run. Not run is never passed.

Example: \`${workflow.example}\`
`;
}

const axDoc = workflowSkill('ax-doc');
const axFinish = workflowSkill('ax-finish');

export interface ClaudeSkillFile {
  path: string;
  contents: string;
  note: string;
}

export const projectSkills: ClaudeSkillFile[] = [
  { path: '.claude/skills/ax-plan/SKILL.md', contents: axPlan, note: 'planning procedure' },
  { path: '.claude/skills/ax-dev/SKILL.md', contents: axDev, note: 'implementation procedure' },
  { path: '.claude/skills/ax-debug/SKILL.md', contents: axDebug, note: 'diagnosis procedure' },
  { path: '.claude/skills/ax-review/SKILL.md', contents: axReview, note: 'review procedure' },
  { path: '.claude/skills/ax-ui-review/SKILL.md', contents: axUiReview, note: 'frontend review procedure' },
  { path: '.claude/skills/ax-verify/SKILL.md', contents: axVerify, note: 'verification procedure' },
  { path: '.claude/skills/ax-task/SKILL.md', contents: axTask, note: 'end-to-end development cycle' },
  { path: '.claude/skills/ax-git/SKILL.md', contents: axGit, note: 'branch, commit and push procedure' },
  { path: '.claude/skills/ax-pr/SKILL.md', contents: axPr, note: 'pull request procedure' },
  { path: '.claude/skills/ax-deploy/SKILL.md', contents: axDeploy, note: 'deployment procedure' },
  { path: '.claude/skills/ax-doc/SKILL.md', contents: axDoc, note: 'documentation update procedure' },
  { path: '.claude/skills/ax-finish/SKILL.md', contents: axFinish, note: 'finish and handoff procedure' },
];

/**
 * Commands added after a workspace may already have been generated.
 *
 * Migration adds these to an existing workspace when they are missing, and only
 * then: a file already at one of these paths is left alone whatever it contains.
 */
export const ADDED_SKILLS: readonly string[] = ['ax-git', 'ax-pr', 'ax-deploy', 'ax-doc', 'ax-finish'];

/**
 * The text this version generates for each command, keyed by its directory name.
 *
 * Migration needs to compare a file on disk against what AX would write there, and
 * reading it out of the list by path in three places would be three chances to look
 * at the wrong one.
 */
export const projectSkillContents: ReadonlyMap<string, string> = new Map(
  projectSkills.map(file => [file.path.split('/')[2] as string, file.contents]),
);
