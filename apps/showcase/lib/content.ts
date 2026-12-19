/*
 * What the showcase says about Axio, in one place so the home page, the features page
 * and the roadmap cannot disagree. Every statement here was checked against the source
 * and docs/workbench.md when it was written; a status says what exists, not what is hoped.
 *
 * Status labels: Implemented (built and tested), Experimental (built, with limits that
 * matter or little real use yet), Planned (not built).
 */
export type Status = 'Implemented' | 'Experimental' | 'Planned';

export const SITE = {
  name: 'Axio',
  url: 'https://ax-engineering-harness.henheang.site',
  repository: 'https://github.com/Hen-Heang/ax-engineering-harness',
  tagline: 'From requirements to reliable software.',
  description:
    'Axio is a local-first AI engineering workspace: your projects, AI assistants, reusable prompts and engineering workflows in one place on your own machine. Experimental.',
} as const;

export const docs = (path: string) => `${SITE.repository}/blob/main/${path}`;

export const INSTALL = `git clone ${SITE.repository}.git
cd ax-engineering-harness
npm ci
npm run axio`;

/** The screenshots in public/screens, captured from the real Axio build with synthetic records. */
export const SCREENS = [
  {
    id: 'task',
    label: 'Task workspace',
    alt: 'Axio task page for “Improve API request validation”: a lifecycle bar at Investigate, the next permitted move, the requirement, one unrun acceptance check and an AI session, with a context panel for the project.',
    caption: 'A task with its lifecycle position, the one move the lifecycle permits next, the requirement and its checks.',
  },
  {
    id: 'home',
    label: 'Home',
    alt: 'Axio home page: a box to paste a new task, the task to continue and the other open tasks across two demo projects.',
    caption: 'Home: paste a task to capture it, or continue the one you worked on last.',
  },
  {
    id: 'prompts',
    label: 'Prompt Library',
    alt: 'Axio Prompt Library listing built-in templates grouped by phase, with an editor for a personal template.',
    caption: 'Built-in templates come from the harness’s skills; your own are Markdown files you write here.',
  },
  {
    id: 'conversation',
    label: 'AI conversation',
    alt: 'An AI session on the task: the prompt that was sent, folded, and the reply listing findings and a suggested plan.',
    caption: 'A manual session: the prompt was copied out and the reply pasted back. The reply is synthetic text written for these screenshots.',
  },
  {
    id: 'result',
    label: 'Structured result',
    alt: 'The structured result of the session, marked as unverified claims, with goal, decisions, next steps and proposed acceptance checks to choose from.',
    caption: 'The structured result is shown as unverified claims. You choose which proposed checks to add; each starts unrun.',
  },
  {
    id: 'reference',
    label: 'Engineering reference',
    alt: 'The engineering reference inside Axio showing the architecture diagram of the harness.',
    caption: 'The read-only engineering reference, the same views this site publishes.',
  },
] as const;

export type ScreenId = (typeof SCREENS)[number]['id'];

export const PROBLEMS = [
  {
    problem: 'Repetitive prompt writing',
    before: 'The same investigation prompt is retyped, slightly differently, for every task.',
    after: 'Pick a template; it is filled from the task and shown in full before anything is sent.',
  },
  {
    problem: 'Switching between AI tools',
    before: 'Each assistant keeps its own history, so the work on one task is scattered.',
    after: 'Claude Code and manual sessions with any assistant are recorded the same way, beside the task.',
  },
  {
    problem: 'Terminal output that is hard to review',
    before: 'A long stream of tool calls and text scrolls past and is gone.',
    after: 'Replies are readable, tool calls fold to one line, and each turn’s raw output opens on request.',
  },
  {
    problem: 'Investigating the same project again',
    before: 'Findings live in a closed chat, so the next session starts from nothing.',
    after: 'Earlier conversations and results stay with the task, ready to reread or paste into the next prompt.',
  },
  {
    problem: 'Unclear acceptance criteria',
    before: '“Done” is decided afterwards, from memory.',
    after: 'Checks are written on the task, start unrun, and are never shown as passed until you mark them.',
  },
  {
    problem: 'Disconnected records and lost knowledge',
    before: 'Tasks, prompts and conclusions sit in different tools and are forgotten.',
    after: 'Tasks, sessions and results are local files; roles, procedures and policies are versioned definitions.',
  },
] as const;

export interface Feature {
  id: string;
  title: string;
  status: Status;
  summary: string;
  problem: string;
  how: string;
  output: string;
  limits: string;
  screen?: ScreenId;
}

export const FEATURES: readonly Feature[] = [
  {
    id: 'projects',
    title: 'Local project registry',
    status: 'Implemented',
    summary: 'Register the repositories you work in, by path.',
    problem: 'An assistant needs to know which repository a task belongs to, and where it is.',
    how: 'Projects → Register project, then type the repository’s absolute path.',
    output: 'A project with its tasks and stack evidence taken from known manifest names, such as pom.xml or package.json.',
    limits: 'A browser cannot supply a folder path, so it is typed. Only local directories are accepted; network shares and the data folder itself are refused.',
  },
  {
    id: 'tasks',
    title: 'Tasks and lifecycle',
    status: 'Implemented',
    summary: 'Capture a task by pasting it, then move it through a defined lifecycle.',
    problem: 'Work starts without a written requirement or an agreed definition of done.',
    how: 'Paste the task on Home: the first line becomes its name, the rest its details. The task page offers only the moves the lifecycle permits.',
    output: 'A task record with its requirement, acceptance checks, status and lifecycle position.',
    limits: 'A task keeps its current state only; phase history and approval records do not exist yet. A check state is what you record, not evidence that a check ran.',
    screen: 'task',
  },
  {
    id: 'prompts',
    title: 'Prompt Library',
    status: 'Implemented',
    summary: 'Reusable templates, filled from the task.',
    problem: 'Good prompts are rewritten from memory each time and drift apart.',
    how: 'Choose a template when you start a session. Write your own in the Prompt Library as Markdown with front matter and {{task.title}}-style variables.',
    output: 'The complete prompt, shown before sending and editable. The session records that you edited it.',
    limits: 'Built-in templates are generated from the harness’s eleven skills. An unknown variable is refused rather than left blank.',
    screen: 'prompts',
  },
  {
    id: 'claude-code',
    title: 'Claude Code, read-only',
    status: 'Experimental',
    summary: 'Talk to your installed Claude Code about a task, without letting it change anything.',
    problem: 'Terminal sessions are hard to review afterwards and easy to let run too far.',
    how: 'Turn Claude Code on in Settings, choose it on the task page and click Start. Each turn starts only on your click.',
    output: 'A streamed reply with tool calls folded, the raw output of each turn, and follow-ups that continue the same conversation.',
    limits: 'Off by default. Runs in plan mode with only Read, Grep and Glob and no MCP servers: it cannot edit, run commands or use tools. One session at a time; a turn stops after 15 minutes or 8 MiB of output.',
    screen: 'conversation',
  },
  {
    id: 'manual',
    title: 'Manual assistant handoff',
    status: 'Implemented',
    summary: 'Use any assistant you already have, by copy and paste.',
    problem: 'Not every assistant can or should be started by another program.',
    how: 'Start a manual session, copy the prompt to the assistant of your choice, then paste its reply and, optionally, its structured result back.',
    output: 'The same session record a Claude Code session produces.',
    limits: 'Nothing runs: you carry the text between tools yourself.',
  },
  {
    id: 'sessions',
    title: 'Session history',
    status: 'Implemented',
    summary: 'Every conversation, kept with its task.',
    problem: 'Conclusions from earlier sessions are lost when a chat is closed.',
    how: 'Open a task to see its sessions, or AI Sessions to see them across tasks.',
    output: 'Each session with its assistant, template, turns, outcome and whether it has a result.',
    limits: 'Stored on this computer only. A session’s raw output may contain whatever the assistant read, so it is as sensitive as the project.',
  },
  {
    id: 'results',
    title: 'Structured results',
    status: 'Implemented',
    summary: 'A summary in a fixed shape, treated as claims to check.',
    problem: 'An assistant’s “done” is easy to mistake for verified work.',
    how: 'Click Produce result, or paste a result into a manual session. Choose which proposed checks to add to the task.',
    output: 'Goal, completed work, files changed, decisions, blockers, failed attempts, next steps, validation and proposed checks, marked as unverified.',
    limits: 'A result that does not match the schema is refused. Claims stay unverified: Axio does not run the checks for you yet.',
    screen: 'result',
  },
  {
    id: 'reference',
    title: 'Engineering reference',
    status: 'Implemented',
    summary: 'The harness’s roles, procedures, policies and gates, read-only.',
    problem: 'Engineering rules kept only in people’s heads are applied inconsistently.',
    how: 'Open Engineering in Axio’s sidebar, or the reference on this site.',
    output: 'Architecture and workflow diagrams, agent roles, skills, profiles, policies, quality gates, evals and a configuration explorer.',
    limits: 'Renders an allowlisted catalog only. Example runs and scores are labelled as examples, not records of real work.',
    screen: 'reference',
  },
  {
    id: 'storage',
    title: 'Local data storage',
    status: 'Implemented',
    summary: 'Records live outside every repository.',
    problem: 'Task text stored inside a repository is one git add away from a commit.',
    how: 'Nothing to do. Set AX_WORKBENCH_HOME to keep, for example, personal and work records apart.',
    output: 'Plain JSON and Markdown files, written atomically. A damaged record is reported and left untouched.',
    limits: 'No sync, backup or encryption of its own. Software already running as you can read the files.',
  },
  {
    id: 'approvals',
    title: 'Human-controlled moves',
    status: 'Implemented',
    summary: 'You decide every step forward.',
    problem: 'Automation that advances on its own makes it unclear who approved what.',
    how: 'The task page offers one button for the next permitted move, such as Approve plan.',
    output: 'The task moves one step; a skipped phase is refused.',
    limits: 'Approvals are not yet recorded as separate records with time and reason.',
  },
];

export interface Capability {
  name: string;
  status: Status;
  where: string;
  note: string;
}

/** Checked against the source; see docs/workbench.md and README.md. */
export const CAPABILITIES: readonly Capability[] = [
  { name: 'Claude Code read-only sessions', status: 'Experimental', where: 'Axio', note: 'Your installed client, plan mode, Read/Grep/Glob only. Off until you turn it on.' },
  { name: 'Manual AI provider', status: 'Implemented', where: 'Axio', note: 'Copy the prompt out, paste the reply and result back. Works with any assistant.' },
  { name: 'Prompt generation from templates', status: 'Implemented', where: 'Axio', note: 'Filled from the task; missing values block sending.' },
  { name: 'Custom prompt templates', status: 'Implemented', where: 'Axio', note: 'Markdown files with front matter in the data folder.' },
  { name: 'AI conversation history', status: 'Implemented', where: 'Axio', note: 'Turns, outcomes and raw output kept with the task.' },
  { name: 'Structured results', status: 'Implemented', where: 'Axio', note: 'Schema-checked; always shown as unverified claims.' },
  { name: 'Quality gate execution', status: 'Experimental', where: 'AX CLI', note: 'ax quality --execute runs the gates a project declares. Not yet available from Axio.' },
  { name: 'Controlled Git, pull request and deployment plans', status: 'Experimental', where: 'AX CLI', note: 'Preview first; force push, default-branch push, merge and production deploy have no execution path.' },
  { name: 'Codex integration', status: 'Planned', where: 'Axio', note: 'Use a manual session meanwhile.' },
  { name: 'AI-assisted implementation (editing sessions)', status: 'Planned', where: 'Axio', note: 'Sessions are read-only today; editing needs per-tool approvals first.' },
  { name: 'Git diff viewer', status: 'Planned', where: 'Axio', note: 'Axio never writes to Git.' },
  { name: 'Running checks from Axio', status: 'Planned', where: 'Axio', note: 'Check states are recorded by you until then.' },
  { name: 'MCP integration', status: 'Planned', where: 'Harness', note: 'No MCP server is connected; sessions load none.' },
  { name: 'Custom workflows', status: 'Planned', where: 'Axio', note: 'Shown as Planned in the sidebar; one built-in lifecycle today.' },
  { name: 'External task providers', status: 'Planned', where: 'Axio', note: 'Tasks are pasted in by hand.' },
  { name: 'Obsidian export', status: 'Planned', where: 'Axio', note: 'Records are local JSON and Markdown files you can read directly.' },
];

export interface Stage {
  name: string;
  status: Status;
  today: string;
}

/** The task lifecycle as Axio supports it today. Only the first three stages run inside Axio. */
export const STAGES: readonly Stage[] = [
  { name: 'Task', status: 'Implemented', today: 'Capture the requirement and its acceptance checks.' },
  { name: 'Investigation', status: 'Implemented', today: 'A read-only session from the Investigate template.' },
  { name: 'Planning', status: 'Implemented', today: 'A planning session, then you approve the plan.' },
  { name: 'Implementation', status: 'Planned', today: 'Done by you, outside Axio. Editing sessions are planned.' },
  { name: 'Verification', status: 'Planned', today: 'You record check states. The AX CLI can run declared gates; Axio cannot yet.' },
  { name: 'Review', status: 'Planned', today: 'Your own review of the result’s claims. Independent review is planned.' },
  { name: 'Delivery', status: 'Planned', today: 'Through your usual Git tools, or the AX CLI’s previewed plans.' },
];

export const SECURITY = [
  { title: 'Local-first', body: 'Axio runs on your computer and is never hosted. Its records stay in a folder outside your repositories.' },
  { title: 'Loopback only', body: 'It listens on 127.0.0.1 and refuses requests addressed to any other host name, which blocks DNS-rebinding tricks.' },
  { title: 'Unlocked per launch', body: 'Each start creates a new secret and opens a link that carries it. Without it the pages stay locked, and after a restart an old link or cookie stops working.' },
  { title: 'Public site, private workspace', body: 'This site is static files built from the reference package. It cannot reach Axio, read a record or run anything.' },
  { title: 'Read-only assistant', body: 'Claude Code runs in plan mode with read and search tools only: no edits, no commands, no MCP servers. Its arguments are fixed; the prompt goes on standard input.' },
  { title: 'Nothing runs on its own', body: 'Every assistant turn and every phase move starts with your click. Nothing loops, retries or runs in the background.' },
  { title: 'Your own sign-in', body: 'Axio never reads Claude Code’s credentials and withholds API keys from it, so it cannot bill an API account silently.' },
  { title: 'Claims are not evidence', body: 'Structured results are labelled unverified, and an unrun check is never reported as passed.' },
] as const;

export const PREREQUISITES = [
  { name: 'Git', note: 'To clone the repository.' },
  { name: 'Node.js 24, 25 or 26', note: 'The repository declares >=24 <27; .nvmrc selects 24. npm comes with it.' },
  { name: 'A current browser', note: 'Axio opens in your default browser.' },
  { name: 'Optional: Claude Code', note: 'Installed and signed in with your own account. Everything else works without it, through manual sessions.' },
] as const;
