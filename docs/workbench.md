# Axio (Experimental)

Axio is the product name of the local AI engineering workspace. Package names, data directories, environment variables, session records and API routes remain unchanged.

## Unified engineering reference

Run `npm run axio` or the compatible `npm run workbench`. Open the engineering reference from Search (⌘K or Ctrl+K) or **Settings → About** to browse the former console's reference views inside the local application; on its pages a row of sections moves between them. They are grouped into eleven sections (Overview, Architecture, Agents, Skills, Profiles, Policies & Tools, Quality, Adoption, Configuration, Docs, Guides); a section with several pages, such as Quality (gates, evals, example runs), shows tabs between them. The reference routes are namespaced under `/engineering` so they do not conflict with local projects or tasks. They use the existing allowlisted catalog and do not read project records or execute tools. Each page checks the local access guard. Example runs, evaluations and simulations remain examples, not evidence of actual execution.

**Guides** (`/engineering/guides`) are the developer guides the static showcase publishes under `/getting-started`: adopting a project, the Learn guides (engineering foundations, following one request, debugging, learning a new codebase and a prompt library for work), the daily Git workflow, keeping the decisions, task briefs, reviewing an AI change, tracing a feature and the CLI commands. Their content and layout live in `@ax-harness/reference`; Axio supplies only the addresses (`lib/guides.ts`). They link to the repository and the Engineering Lab on the web, which are the only external links in Axio; the existing `Referrer-Policy: no-referrer` header means following one sends no local address.

Axio is the repository's only application. The public `apps/web` console was retired on 2026-11-30 after its views, tests and navigation had moved here; its last version is the tag `archive/web-console-v0.3.0`, and [its documentation](web-console.md) is kept as a record. `npm run axio` starts Axio, `npm run dev` develops it, and `npm run build`, `test`, `lint`, `e2e` and `check` cover the harness core, the CLI and Axio.

A local AI development workspace for one person. You register local repositories,
capture a task, and talk to an assistant about it in a session that starts from a
reusable prompt template. The conversation, its raw output and the assistant's
structured result stay with the task between sessions and between tools.

**Status.** Phase 1 (local records), **slice A** (AI sessions in read-only mode,
prompt library, simpler startup) and **V0.4** (one end-to-end development workflow) are
implemented. V0.4 adds approved implementation sessions, a baseline comparison and
review findings in the Changes panel, running the declared quality gates from the task
after approving the exact plan, acceptance decided by recorded run evidence, and a
structured task handoff. Claude Code stays read-only: an implementation session is a
manual session in your own client, which asks you before each edit. The workbench never
writes to Git.

```sh
npm run workbench          # builds only if something changed, starts, opens the browser
```

The launcher rebuilds core and the workbench only when a source is newer than the
last build, starts the server, and opens the browser on a link of the form
`http://127.0.0.1:4317/unlock?token=…`. That exchanges the per-run secret for a
cookie and redirects to the home page. Every restart has a new secret, so an old
link or cookie stops working. If a workbench is already running on the port, the
launcher says so and exits instead of starting a second one. `--no-open` (or
`AX_WORKBENCH_NO_OPEN=1`) prints the link without opening it. `AX_WORKBENCH_PORT`
changes the port. `npm run dev --workspace @ax-harness/workbench` starts a
development server through the same launcher.

## Working on a task

Workflow commands: type `/` in Home's composer to start a task with `/ax-task`, `/ax-debug`, `/ax-review`, `/ax-test`, `/ax-ui`, `/ax-doc`, `/ax-finish` or `/ax-init`; see [axio-workflows.md](axio-workflows.md).

1. **Describe and start.** On Home, type or paste the task: the first line becomes
   its name and the rest its details. Choose the project and the kind of work
   (Investigate, Plan, Review, Verify, Handoff), which only picks a suggested template
   and never changes what the assistant may do. **Preview prompt** shows the exact
   prompt, filled from the draft and the project, and it can be edited. **Start**
   creates the task and its first session together; nothing is created before that,
   so an abandoned draft leaves no task (its text stays in the browser tab until it
   is used). **Create task only** skips the session. Implementation is not offered
   here: it starts on the task page once the plan is approved. Quick Start shows only
   the task, the project, the assistant and **Start**; the kind of work, the template
   and its blanks, the prompt (to read or edit) and **Create task only** sit behind
   **Advanced options**, which opens by itself when a template was chosen in the
   Prompt Library. **Needs attention** and **Continue working** reopen earlier work.
2. **Start a session.** On the task page, choose an assistant and a template. The
   prompt is filled from the task and shown in full before anything is sent. A
   value the task does not have blocks sending; an empty one is sent as
   `(none recorded)`. You can edit the prompt, and the session records that you did.
3. **Talk.** Claude Code's reply streams in. What Claude says is the main text; what
   it does is quiet. Consecutive tool calls fold into one line written as plain
   sentences ("3 steps · Reads …/main/OrderService.java"; `lib/tool-line.ts`), and only
   the group still in progress stays open, with a spinner on the step it waits for. A
   turn's state is a small dot (blue pulsing while working, green done, red failed,
   grey stopped), with the current step beside it while it works; amber stays for what
   waits on you. Copy reply, the raw output and a successful turn's time and cost sit in
   a row shown on hover or keyboard focus, and always on touch screens. Each turn's raw
   output opens on request. Replies, streamed or pasted, are shown as
   Markdown (headings, lists, tables, inline and fenced code with a copy button) by a
   small reader in `lib/markdown.ts` that builds React elements and never HTML: raw
   HTML in a reply stays visible text, and a link shows its target instead of being
   clickable, because a reply is untrusted. Follow-ups continue the same
   conversation. **Stop** ends a running turn.
4. **Result.** **Produce result** asks the assistant for a structured summary:
   goal, completed work, files changed, decisions, blockers, failed attempts, next
   steps, validation and proposed acceptance checks. It is shown as *unverified
   claims*. You choose which proposed checks to add to the task, and each one starts
   unrun.
5. **Decide.** The decisions a task waits on appear as cards in the conversation,
   each with what is asked, the project and scope, the reason, the risks and the real
   status, and only decisions Axio enforces:
   - **Approve the plan** (in Plan): moves the lifecycle to Implement through the task
     route, which refuses a move the lifecycle does not allow. The newest structured
     result is shown as the assistant's unverified plan. Axio records the new phase;
     it keeps no separate approval record yet.
   - **Approve changes for this task** (in Implement): opens the implementation session
     form, where the approval is given and recorded with the time and the working tree.
     Once given, the card shows when, and whether a baseline was recorded.
   - **Run the quality gates** (in Verify) and **Accept the change** (in Review): show
     the attached run's state and the review record's blockers or decision, and open
     the Evidence tab, where runs are authorised and the decision is made.
   There is no card for tool permissions inside an assistant: Axio does not enforce
   them.

   Beside them, **Evidence** cards summarise the task's technical record. Each card
   names its source and is marked as one of three kinds: *observed by Axio*,
   *reported by the assistant · unverified*, or *recorded by you*:
   - **Changed files**: observed. This comes from Git status, read when the page loads.
     It shows the branch and HEAD, and when there is a baseline it leaves out files
     unchanged since then. It links to Changes.
   - **Quality gates**: observed. This is the attached run's outcome for each gate,
     exactly as recorded (passed, failed, timed out, could not run, unavailable, not
     run). It also says whether the run still matches the working tree. Without a run,
     every gate is shown as not run.
   - **Acceptance checklist**: each check shows its own source. A check linked to a gate
     takes that gate's result from a current run, while a check you marked by hand says
     so. Blockers appear here unless a decision card already lists them.
   - **Review findings**: the findings you recorded, with open ones first and the most
     severe at the top.
   - **What the assistant reported**: the newest structured result's state, the files
     it claims it changed, the checks it says it ran, and the blockers it reported.
     These are kept apart from everything observed. Claimed files are compared with Git
     only to say how many do not appear as changed; a claimed test run never becomes a
     gate result.
   - **Ready to hand off**: appears once the task reaches Handoff or is accepted, and
     opens the Handoff tab.
   A task with no record of any work shows no evidence cards. Axio keeps no
   screenshot or artifact records, so there is no card for them.
6. **Implement (V0.4).** In the Implement phase, a new session is an
   **Implementation** session by default. It is always manual: Axio never starts
   Claude Code with `acceptEdits` or a bypass, so Claude Code is not offered. Tick
   *I approve changes to this project for this task* and choose **Approve and start**.
   The approval is recorded on the session, and the working tree is recorded as the
   task's **baseline** (HEAD plus a SHA-256 of each changed file). Run the prompt in
   your own Claude Code or IDE, where you confirm each edit, then paste the reply and
   result back. Approval is refused before the plan is approved, without the tick,
   and for any provider but Manual.
7. **Review changes.** The **Changes** panel compares the tree with the baseline: each
   file is *new since baseline*, *changed again* (already changed before, different
   now) or *before baseline*, and by default only the first two are listed. It warns
   when HEAD has moved, lists baseline changes that have since cleared, and says how
   many secret-looking paths were never read. **Record baseline now** sets one without
   a session. A baseline shows what changed after it, not who changed it. On a
   selected file, **Add finding for this file** records a finding with a severity
   (*blocking*, *should fix*, *note*) and an optional line.
8. **Verify.** The **Verification** section lists the applicable gates with their
   exact commands and working directory (a Personal task calls it **Project checks**, each
   with its own **Run**, which runs that one command and records the others as not
   selected, so the run is never a pass; see `axio-personal-workflow.md`).
   **Run all project checks…** (the quality gates) asks once (count,
   per-command timeout, environment, where the record goes) and **Run now** runs
   exactly the plan shown: the request carries its digest and the server refuses if
   the declaration changed. The run uses AX Core's executor as `ax quality --execute`
   does, under a narrower workbench actor (`read_code`, `read_docs`, `run_tests`
   only), writes the same run record to the project's `.ax/runs/`, and attaches it to
   the task. The output tail is shown once and not stored. You can still attach a CLI
   run by ID instead.
9. **Accept.** In **Review and acceptance**, link each check to a gate. A linked check
   takes its verdict from that gate in the attached run, and only while the run is
   **current**: a clean-commit run while the checkout is that commit, or a workbench
   run while the working tree still has the fingerprint it checked. Otherwise the
   check reads *Stale evidence*. An unlinked check keeps your recorded state, labelled
   *recorded by you, no run evidence*. **Accept** is refused while a check has not
   passed, evidence is stale or a blocking finding is open; the server re-evaluates
   it. Accepting marks the task done and records whether every check was verified by
   a run. **Request changes** needs a note. Neither commits, pushes nor opens a PR.
10. **Hand off.** **Prepare handoff** builds a record in the existing handoff contract
    from the task, review, attached run and repository: changed files (since the
    baseline when there is one), validation per check, decisions, blockers, findings
    and next steps. Statements from an assistant's session result are prefixed
    *Assistant claimed:* and never counted as verified. Copy or download it as
    Markdown; it is not stored.

### Assistants

| Assistant | What happens | Requires |
| --- | --- | --- |
| Claude Code | Your installed, unmodified `claude` runs in the project root with `-p --output-format stream-json --permission-mode plan --tools Read,Grep,Glob --strict-mcp-config`, continuing with `--resume`. It can read and search files; it cannot run commands, edit, or use MCP tools. The prompt is sent on stdin. | Turned on in **Settings**. Off by default |
| Manual | Nothing runs. Copy the prompt to any assistant you may use, then paste its reply and structured result back. The only provider for an approved implementation session | Nothing |

**Terms.** Anthropic's documentation permits signing in to the unmodified Claude
Code program with your own subscription, and forbids third parties from offering
Claude login or routing plan credentials on behalf of their users. It does not say
whether a personal tool may start that program for its owner. The Settings page
states this before the switch, and manual sessions work without it.

### Prompt templates

The **Prompt Library** searches the templates by name, purpose or skill and filters them
by phase and by whether they are built in or yours. Each one shows the values it fills,
its version (the first eight characters of the SHA-256 of its source; every session
records the version it used) and its source. **Preview with a task** renders it against
one of your open tasks through the same route a session uses, and names any value the
task lacks, which would block a session. **Use in a new session** opens Home with it
chosen. The same search and filters open from both composers under **Browse templates**,
which marks the template the task's phase or the chosen kind of work suggests. The
suggestion is a fixed mapping from phase to skill; no model is asked.

Built-in templates are generated from the harness skills (`harness/skills/*`), so a
skill's steps and its prompt cannot drift apart. Your own templates are Markdown
files in the data home's `prompts/`, written on the **Prompts** page:

```text
---
id: bounded-task
title: One bounded development task
phase: implement
skill: implement-feature
description: Optional.
tags: java, review
---
Goal: {{task.title}}
Context: {{task.description}}
Start with {{input.file}}.
```

Only `id` and `title` are required. `phase` is optional: a template without one is
listed under **Any phase** and suits any kind of work. `tags` are comma-separated
lowercase labels (at most eight) that the search matches as `#tag`; they change
nothing about the template.

Two kinds of placeholder are filled:

- `{{task.title}}` and the other task and project values listed on the Prompts page,
  taken from the task. A value that exists but is empty is sent as `(none recorded)`.
- `{{input.<name>}}`, a **blank** you name yourself (`{{input.file}}`,
  `{{input.error_log}}`; lowercase letters, digits and `_`). Wherever a template is
  used, on Home, on a task page or in a library preview, a field appears for each
  blank, and a session cannot start until every one is filled: an empty blank counts
  as missing, never as `(none recorded)`. A value is inserted as written and never
  expanded again. Values are kept by blank name while you switch templates, are sent
  only with the template that uses them, and are not stored apart from the prompt the
  session records.

The launcher prints a link of the form
`http://127.0.0.1:4317/unlock?token=…`. Open it; that exchanges the per-run
secret for a cookie and redirects to Home. Every restart has a new
secret, so an old link or cookie stops working. `AX_WORKBENCH_PORT` changes the
port. `npm run dev --workspace @ax-harness/workbench` starts a development server
through the same launcher.

## Screens

A persistent sidebar (240 px, collapsible to a 56 px icon rail from 1024 px, a sheet
below that) holds the navigation, in this order:

- **New session** opens Home, where work starts. **Search** (⌘K or Ctrl+K anywhere, or
  the button; on a phone, the top bar's search icon) opens the command palette: projects,
  every task, the 100 most recent sessions, templates, settings, the engineering
  reference and a few commands, grouped and searched as you type (every word must
  match; titles that start with it rank first, then the most recent). The arrow keys
  move, Enter opens, Escape closes and focus returns where it was. Its index comes from
  `GET /api/palette` when it opens (names, titles, statuses and times, never
  descriptions, prompts or replies), and it asks no other host. An entry opens a screen
  or changes this browser's display (theme, sidebar, task panel, and on a task page the
  workspace view: **View: Code**, **View: Agent**, **View: Review**); none starts a
  session or changes a record. **Use template** opens Home with the template chosen, where you
  still start the session yourself.
- **Home** and **Terminal** (the terminal workspace at `/terminals`, reopening the task
  the current page belongs to, else the last one used). Every task is listed under its
  project; all of them are on `/tasks`, reached from Home's **View all** and from Search.
- **New session** (Alt+N, or Search) opens Home with the cursor in the composer; on Home
  it only focuses the composer, keeping any draft.
- **Projects** is a tree: each registered project, its open and blocked tasks (up to 12)
  and its three most recently finished ones, and under each task its five most recent
  AI sessions and its running terminals, so every session is listed once, in one place.
  A terminal whose task is not in the tree is listed just below it, never dropped;
  terminals that are no longer running sit under a collapsed **Recently stopped**. Every row is an ordinary link to the existing URL (`/projects/[id]`,
  `/tasks/[id]`, `/tasks/[id]?session=…`), so returning to a conversation never goes
  through the list pages. Statuses are the records' own, in words as well as a dot. A
  manual session whose turn waits for a pasted reply reads *Awaiting reply*, not
  *Running*, because nothing is executing. A filter narrows the tree by project, task
  or session name. Each project has a **…** menu (New session, Copy path, Open project);
  it changes no record. The tree comes from
  `GET /api/workspace`, which returns names, titles, statuses and times, never task
  descriptions, prompts or replies. It reloads on navigation, after a change made in
  the window, on focus, and every four seconds while a Claude Code turn runs. Which rows
  are open is a per-browser preference.
  The **Projects** heading above the tree opens the projects screen, and the **+** beside
  it opens **Add project**.
- **Add project** is one dialog, opened from the sidebar's **+**, Home's project picker
  (**+ Add project…**), the Projects page, the command palette and every empty state. It
  takes the folder's full path, typed, pasted (Windows' *Copy as path* quotes are
  accepted) or chosen with **Browse…**, and an optional name that follows the folder name
  until edited, and posts to the same
  `POST /api/projects` as before, so the server's checks are unchanged: an absolute local
  directory, no network share, drive root or Axio data folder, no duplicate. It saves the
  path only: nothing inside the folder is read, nothing runs and no assistant starts. It
  opens over the current screen, so a draft and running terminals stay as they are; the
  new project becomes Home's chosen project. **Browse…** opens a folder browser inside
  the dialog: home and the drives, then the folders inside each, with Git repositories
  marked; **Choose this folder** fills the path. It comes from `GET /api/folders`, which
  returns folder names only (no files, no hidden or system folders, no links or
  junctions, no network shares) and reads nothing inside a folder except whether it holds
  `.git`. It is not the operating system's picker: a browser cannot give a page a folder's
  absolute path, and a native picker would mean the server running a program.
- **History** (past AI conversations, `/sessions`) and **Settings** sit at the foot.
  The Prompt Library is reached from Search and from Quick Start's Advanced options;
  the engineering reference from Search and Settings → About.

**Settings** opens as a dialog over the current screen (⌘, or Ctrl+, outside a terminal,
the sidebar, or Search), so nothing underneath unmounts and running terminals keep
their connections; below 768 px it fills the screen. `/settings` stays a page for direct
links, and `/settings?section=terminal` opens a section. Its sections are tabs (arrow
keys, Home, End): **General** (where records are kept, **Reset layout**), **Appearance**
(theme, compact sidebar), **Terminal** (font, size, line height, cursor style and
blinking, terminal theme, padding, scrollback; saved changes reach open terminals in
place, without restarting them, and closing with unsaved changes asks first), **AI
Providers** (the Claude Code switch, with the terms question always in view), **Shortcuts**
and **About**. Only settings that do something are listed; longer explanations sit
behind each row's help button. Escape or a click outside closes it, focus stays inside
while it is open, and focus returns where it was.

Tools without a screen (workflows, connections, knowledge) are not listed at all.

| Route | What it is for |
| --- | --- |
| `/` Home | **Quick Start** (describe the task, choose the project and the assistant, start; the kind of work, the template, the exact prompt and Create task only behind Advanced options), **Needs attention** only when something waits (tasks waiting for review first, then sessions awaiting a pasted reply, then a task's latest session whose turn failed, then blocked tasks; each opens its session or task), and **Continue working** (up to five open tasks by latest activity, each shown as its latest conversation or, without one, as the task, and never repeating what Needs attention lists; **View all** opens Tasks). All of it is derived from the records |
| `/tasks` | Every task across projects, filtered by status and project with plain links (bookmarkable, no script needed) |
| `/projects` | Your projects, each with its path and open-task count, and an **Add project** button that opens the shared dialog |
| `/projects/[id]` | A project's tasks, a new-task form behind a button, and stack evidence from the inventory |
| `/tasks/[id]` | The task workspace: one task, its project and its sessions, seen through three views (see [Task workspace views](#task-workspace-views)). **Agent**, the default, is conversation first: the lifecycle position, the next permitted move as one button, the requirement and checks as text, then the session: its conversation, its result (unverified claims) and a composer that stays at the foot of the conversation while it scrolls and names the task and project it sends to (⌘/Ctrl+Enter sends; unsent text is kept per session in this browser tab). A side panel holds four tabs: **Context** (project, stack, exact lifecycle state, record), **Changes** (baseline comparison and findings), **Evidence** (Verification, and Review and acceptance) and **Handoff**. From 1280 px it is a column on the right that can be resized (300–560 px, by dragging its edge or with the arrow keys) and hidden; below that it follows the main surface. Only the open tab loads. The tab (per view), width and visibility are remembered. **Open beside** puts a second existing session (from any task, for example an independent review) next to the task's own: `?session=…&beside=…`, so it survives a reload. The second pane names its project and says **Different project** when it is not the task's own. Each pane has its own conversation, result, composer, draft and Stop; **Close this session** removes the second one. They sit side by side when the centre column has room (56 rem, a container query, so hiding the task panel makes room); otherwise the page says so and links to the second session on its own |

### Task workspace views

The header of a task page holds one **Code / Agent / Review** switcher (ARIA tabs:
arrow keys, Home and End; an icon with its name, the name kept for screen readers on a
phone). **Alt+1, Alt+2 and Alt+3** (Option on a Mac) choose Code, Agent and Review from
anywhere on the task page. Before choosing these keys, the existing shortcuts were checked
for conflicts: the workbench binds no other Alt chord, and browsers use Ctrl or Cmd with a
digit for tabs (except Firefox on Linux, which uses Alt and is overridden only on this
page). A chord that also holds Ctrl, Shift or Meta is ignored, because Windows reports
AltGr as Ctrl+Alt and that types characters on many keyboard layouts. On a Mac,
Option+digit types a character, so a text field keeps it. Keys are matched by position
(`Digit1`), so a Korean or Khmer layout works the same way, and nothing fires while an
input method is composing. Above every view the page names the task, its project and, when Git reports
one, its branch. A view is a layout, never a record:

| View | Main surface | Side panel |
| --- | --- | --- |
| **Agent** (default) | The conversation, decisions, evidence cards and composer, as before | Context, Changes, Evidence, Handoff |
| **Code** | A **Changes / Files** switch. Changes: the changed paths beside the selected file's recorded diff (read-only, from Git; an empty state when nothing is selected or changed, and the no-baseline notice). Files: the project's file tree and one file's text (see below). Then a collapsible **Output**: the attached quality run's recorded summary (outcome, command, exit code, duration and reason per gate, and whether it is current or stale) | Context |
| **Review** | *Where this task stands* (changed files since the baseline, the attached run and its freshness, acceptance blockers and open findings, handoff readiness), then Verification with its exact-plan approval, Review and acceptance, and Handoff | Changes, Context |

- The view is the `view` query parameter: `code`, `agent` or `review`. A missing or
  invalid value, including every link from before views existed, opens Agent, and Agent
  is not written into the URL. `session` and `beside` are kept when the view changes,
  and choosing a session keeps the view.
- Switching uses the History API, which Next.js keeps in step with `useSearchParams`:
  the page is not fetched again, Back and Forward move between views, and a reload
  restores the view from the URL.
- The Agent surface stays mounted and is only hidden in the other views, so a running
  Claude Code turn keeps its one event stream and every draft stays in its field. Code
  and Review mount their main surface only while chosen, so their reads (the Git
  snapshot, the review record) happen on demand and once.
- A view change starts nothing: no AI request, quality run, Git read beyond the
  surface's own GETs, or write. Every send, stop, result, check and decision stays with
  the pane or the named task it belongs to.
- **Find in conversation.** Each conversation pane has its own search: a button, or
  Ctrl+F / ⌘F once the conversation has focus. Pressing it again in the search box opens
  the browser's own find. It matches text already rendered in that pane, ignoring case,
  and steps with Enter and Shift+Enter. It counts matches, opens folded sections that
  hold one, and paints matches with the CSS Custom Highlight API, so a streaming turn's
  DOM is never changed. Nothing is sent, indexed or stored, and the palette still lists
  sessions by title only. A match cannot span text split by formatting, and raw output
  logs that are not shown on the page are not searched.
- **Files** (Code view) is a read-only explorer of the task's project. The tree is what
  Git lists (`git ls-files --cached --others --exclude-standard`): tracked and untracked
  files, without what `.gitignore` excludes, credential-like paths and AX run records.
  Folders open one level at a time, and the filter matches paths (the first 300
  matches are shown). Choosing a file shows its text with line numbers, its size and
  a copy-path button. Files over 512 KB, files that are not UTF-8 text, links, and files
  whose real path leaves the project are listed but not shown, with the reason. The list
  is read the first time Files is chosen and again on Refresh; Files then stays mounted,
  so switching to Changes and back keeps the open file. A project that is not a Git
  repository has no file list. There is no syntax highlighting and no editing.
- **Output is not a terminal.** A run's full command output is shown once by the run
  that produced it and is not stored, so the Code view shows only the recorded summary
  and says so. Raw logs are never displayed.

#### Task terminals

Under the conversation in the Agent view, **Terminal** holds the task's own shells
(xterm.js in the page, node-pty on the server). **New terminal** starts your shell in the
project folder. Each terminal is a button in the strip, with its state and a × that stops
and closes it. With more than one, **Single**, **Split** and **Grid** show one, two or
all of them. **Ctrl+`** shows or hides the panel from anywhere on the task page, even
inside a terminal. Whether it is shown and the layout are per-browser preferences.

- Terminals belong to the task on the server, not to the page. Hiding the panel,
  switching views, leaving the page or reloading it keeps them running, and the page
  redraws what they printed when it comes back. They end when you close them, when the
  shell exits (the tab then says *exited* and the screen shows the code), or when Axio
  stops.
- Keys typed in a terminal go to the shell, including Ctrl+K and Ctrl+F. Only Alt+1–3 and
  Ctrl+` stay with Axio.
- Output arrives as server-sent events and keystrokes as small POSTs through the same
  Next.js server, so there is no new port and no WebSocket. A page holds **one** event
  stream for all of a task's terminals (`/api/terminals/events`), because a browser
  allows only about six connections per site across all its tabs; the stream also keeps
  two pages on the same task in step when either opens or closes a terminal. On a
  reconnect, xterm's automatic answers to queries in the redrawn output are dropped, so
  nothing old reaches the shell as typed text.
- A page that reads slower than its terminals print is disconnected once 1 MB of new
  output is waiting for it; its browser reconnects and redraws from the kept output, so
  a flood of output cannot grow the server's memory. The redraw itself (up to four
  terminals of 512 KB) is allowed on top of that 1 MB: counted against it, a page
  reconnecting to full terminals was cut off at once and reconnected in a loop. Pasted text is sent in pieces that never cut
  a character in two.
- Claude stays in the conversation. Nothing starts `claude` in a terminal, and nothing
  reads what a terminal shows into a prompt.

#### Terminal workspace

**Terminal** in the sidebar (`/terminals`, Ctrl+` from any screen but a task page) shows the same task terminals at full size;
the expand button in the task panel opens it on that task. It adds nothing on the
server: same TerminalManager, same SSE stream, same limits (four per task, twelve in
all). See [axio-terminal-workspace.md](axio-terminal-workspace.md) for the design,
diagrams and measurements.

- The page is a slim toolbar, a tab strip, the terminals and a one-line status bar.
  The toolbar's breadcrumb (*project / task*) opens a searchable list of every
  project's tasks. Each tab is one terminal (pinned first) with its state dot; its menu
  renames it (a label only; double-click also renames), pins it (a per-browser
  preference) or **stops** it (its process tree ends and its output stays on screen),
  and its × **closes** it (ended and forgotten). The status bar shows the connection,
  the count (n/4) and the active terminal's folder.
- Terminals are always dark, in the light theme too, with one ANSI palette; the task
  panel's terminals use the same surface.
- Layouts: **Single**, **Side by side**, **Stacked**, **Main and side** and **Grid**,
  resizable by dragging the bar between panels or with the arrow keys when it has
  focus. **Focus mode** covers the whole window, sidebar included, with one terminal. Below 768 px one terminal
  shows at a time. An empty panel shows a button and starts nothing until it is clicked.
- **Alt+1** to **Alt+4** focus a session, even from inside a terminal.
- **+ Shell** at the end of the tabs starts the person's shell; its caret (**New
  session**) offers **System shell**, which Axio starts, and lists Claude Code,
  Codex CLI and Gemini CLI as *Start it yourself*, with the command to copy and type in a
  shell you opened. Axio never types a command into a terminal and starts no AI client
  from this menu. The one exception is **Build with Claude Code** (Personal only, decision
  of 2026-12-19): after the person approved an implementation session, one terminal of the
  task runs their own interactive `claude` with exactly one argument, the implementation
  prompt the server renders, and no permission flag, so it asks before each edit. See
  [Build in a terminal](axio-personal-workspace.md#build-in-a-terminal-decision-of-2026-12-19). *Running elsewhere* lists running terminals of other tasks.
- States are what Axio knows: *Starting*, *Running*, *Exited · code N*, *Exited ·
  stopped*, *Error* (a start that failed) and *Disconnected* (the page's stream is lost;
  the server's terminals keep running). There is no *working*, *waiting* or *completed*:
  nothing reads terminal output, and an exit code is not evidence that work was done.
- The task and the active terminal are in the URL, so a refresh returns to the same
  running terminal, redrawn from what the server kept. Layout, split size, pins, focus
  mode and the last task are per-browser preferences.
- The sidebar lists running terminals under their task in the project tree, and stopped
  ones under **Recently stopped**, by name and state, from `GET /api/terminals` (no
  output). A running terminal reads *Shell running*: a live process is not evidence that
  an agent is working. It holds no connection: it reloads on navigation, when this window
  changes a terminal, and when the window regains focus.

The lifecycle's twelve states are shown as seven working phases (Define, Investigate,
Plan, Implement, Verify, Review, Deliver) with the exact state written underneath. The
record still stores the exact state and only `canTransition` decides moves; the grouping
in `lib/phase-groups.ts` is presentation, and a unit test checks that it covers every
state once, in order. Phase history does not exist yet, and the context panel says so
rather than inventing it. The only approval records are an implementation session's
approval and a review decision (V0.4); a phase move itself is still not recorded.

Theme (system, light, dark), the sidebar's collapsed state, which project-tree rows are
open, the terminal appearance (Settings → Terminal), and the task panel's tab (one per workspace view), width and visibility are per-browser preferences in `localStorage`; the theme, sidebar and panel are applied before first paint.
The workspace view is not a preference: it lives in the URL.
They are conveniences, not records, and everything works when storage is blocked.

### Interface text and languages

New interface text goes in `lib/i18n/messages/en.ts`. It is grouped by the surface that
shows it, and a sentence is always one message, never built from fragments. Korean
(`ko.ts`) and Khmer (`km.ts`) catalogs exist but are intentionally empty, so every
message falls back to English. Their type accepts only keys that English has, and
`tests/i18n.test.ts` checks that every translation keeps English's `{placeholders}`.
`t()` is English until a language preference exists. The view switcher, the
conversation search and the Settings shortcut list use the catalog. Other text is still
inline and moves over surface by surface. Adding a language preference later means a
cookie (most pages render on the server), `<html lang>` (already read from the locale
table), and each script's font in the stack.

## The workspace and the engineering reference

| | Engineering reference (`/engineering`) | Workspace (everything else) |
| --- | --- | --- |
| Purpose | The harness definitions, read-only | Personal, local tasks and AI sessions |
| Reads the filesystem | Never; it renders the compiled allowlisted catalog (tests enforce it) | Its data home, and registered project roots through the bounded inventory and instruction-file names |
| Writes | Nothing | Its own records only |
| Runs programs | Never | Your `claude`, read-only, one turn per click (see below) |
| Access | The same local access guard | The local access guard |

Both halves are one local application: never deployed, `127.0.0.1` only, no deployment
configuration. A test asserts that `apps/web`, `vercel.json`, `.vercel` and
`.vercelignore` stay absent and that no workspace declares a `vercel-build` script.

## Where records live

Outside every repository, so task text is never one `git add .` away from a commit:

| Platform | Default |
| --- | --- |
| Windows | `%LOCALAPPDATA%\ax-workbench` |
| macOS | `~/Library/Application Support/ax-workbench` |
| Linux | `$XDG_DATA_HOME/ax-workbench`, else `~/.local/share/ax-workbench` |

`AX_WORKBENCH_HOME` (absolute) overrides it. Keep separate homes for personal and
work records rather than mixing them.

```text
projects.json                    { schemaVersion: 1, projects: WorkbenchProject[] }
settings.json                    { schemaVersion: 1, claudeCode: { enabled, changedAt } }
tasks/<task-id>.json             TaskRecord
sessions/<id>.json               SessionRecord
sessions/<id>.turn-<n>.jsonl     what the client printed in turn n (partial-text lines excepted)
prompts/<id>.md                  a personal prompt template
reviews/<task-id>.json           TaskReviewRecord: baseline, findings, check-to-gate links, decision
tasks/<task-id>.quality-link     the task's attached run (+ the working-tree fingerprint for a workbench run)
work/connection.json             Work mode source (off / WE-ADP / demo), endpoint, caching choice
work/sync.json                   last TRD list refresh and its error, if any
work/mappings.json               WE-ADP project → registered project (+ module); projects marked Work
work/trds/<provider>--<id>.json  one TRD: `remote` (WE-ADP's copy) and `local` (your work), kept apart
```

Work mode (WE-ADP TRDs) is described in [axio-we-adp-work-mode.md](axio-we-adp-work-mode.md).

Writes go to a temporary sibling and are renamed into place. On Windows a rename onto a
file fails with EPERM for as long as any handle has that file open. The workbench's own
reads were the usual cause: in a measurement with two busy readers, a rename failed up
to 33 times in a row. So every read of a record and the final rename of a write of the
same file take turns through one per-file queue (`lib/server/file-gate.ts`). Different
files never wait for each other. Other programs that open the file (an antivirus scan,
the search indexer) are covered separately: EPERM, EACCES and EBUSY are retried up to ten
times with a growing delay, about 0.8 s in all (`lib/server/replace-file.ts`). A
session that cannot be saved says whether it reached its size limit, or names the
error code when the data home could not be written, and the server log records that
code (never the record's content). A record that no longer
validates is listed as unreadable on the page and left on disk untouched. A turn's
output log may contain whatever the assistant read in the project, so it is as
sensitive as the project itself. It stays in the data home.

## Contracts

These are core schemas with generated types, validated on every read and write:

- [`session.schema.json`](../harness/schemas/session.schema.json) is provider-neutral:
  turns, their outcome, the template id and hash, the client's conversation id, and a
  result in the [handoff](handoff.md) record's shape plus proposed checks.
  `claimsVerified` is fixed to `false` by the schema. Pure transitions (`startTurn`,
  `finishTurn`, `parseSessionResult`) are in `harness/core/sessions/session.ts`.
  Template parsing and rendering are in `harness/core/prompts/template.ts`. Neither
  knows about any particular client: Claude Code's output format is parsed in the
  app's provider (`apps/workbench/lib/server/providers/claude-code.ts`).

- [`task.schema.json`](../harness/schemas/task.schema.json) — the phase is a state of
  the existing [lifecycle](workflow.md), and `applyTaskUpdate` refuses any phase move
  the lifecycle does not permit (`canTransition`, including failure paths). Checks
  start `unrun`. Their states are what a person records, **not evidence that a check
  ran**; the page says so.
- [`workbench-project.schema.json`](../harness/schemas/workbench-project.schema.json)
  — a name and the canonical root.

The pure logic is in `harness/core/tasks/task.ts`; storage and HTTP are in the app.

## Security boundaries

- **Loopback only.** The launcher passes `--hostname 127.0.0.1`.
- **Per-run secret.** Without `AX_WORKBENCH_TOKEN` (32+ characters, set by the
  launcher) every page and API returns 503: started any other way, it fails closed.
- **Host check** against DNS rebinding: only `127.0.0.1`, `localhost` and `[::1]`.
- **Origin check**: a request with a foreign `Origin` is refused, and a write without
  any `Origin` is refused.
- **Cookie**: `HttpOnly`, `SameSite=Strict`. Responses are `no-store`, framing denied.
- **Project actions and services** (V2.7): only commands suggested from a project's
  metadata and approved by the person, with no shell, in the registered root, as their
  own process group; Axio stops only what it started. See
  [axio-running-services.md](axio-running-services.md) and, for the daily flow and what
  is still planned, [axio-personal-workflow.md](axio-personal-workflow.md).
- **Defence in depth**: `proxy.ts` gates every route, and every route handler and page
  that reads records checks again; a test asserts each one does.
- **Project roots**: absolute, existing, local directories only. Network shares,
  device paths, filesystem roots and the data home are refused. The stored root is the
  real path with links and junctions resolved. Registering reads nothing inside it.
- **Implementation approval**: core refuses a session record whose approval is on a
  non-manual provider or outside the Implement phase; the route also requires an
  explicit `approved: true`. Axio itself never edits the project.
- **Quality execution**: only commands resolved from the project's own declaration
  run, only after a request carrying the digest of the plan the person reviewed, one
  run at a time, through AX Core's executor and its authorization check, with
  `AX_WORKBENCH_TOKEN` and API keys removed from the environment. Per-command
  timeouts come from `limits.max_duration_seconds`.
- **Baselines** hash changed files in process and keep only digests; secret-looking
  paths are never opened, symlinks are not followed, files over 4 MiB are recorded by size.
- **Git changes**: the task panel revalidates the registered root and requires the Git
  top level to match it. Status and one selected diff use AX Core's fixed Git argument
  vectors; shell execution, external diff drivers and text conversion are disabled.
  Secret-looking paths and AX run records are omitted. The panel never stages or writes.
- **Project files** (Code view → Files): `GET /api/tasks/[id]/files` checks the token
  cookie, Host and Origin, checks the registered root again, and requires the Git top
  level to match it. The list comes from one fixed, read-only Git operation
  (`list-files`). A requested path is only looked up in that list, after the same
  textual check as every Git path, so `..`, absolute paths, `.git/`, ignored and
  secret-looking files are never read. The file itself must not be a link, its real
  path must stay inside the root (Git lists files inside a junction or linked folder,
  so this check is what stops one that leads outside), it is read only up to 512 KB,
  and anything with a NUL byte or invalid UTF-8 is refused as binary. Nothing is
  written, cached or logged. A test asserts the module has no write call and asks Git
  for nothing but `toplevel` and `list-files`.
- **Task terminals** (Agent view) start your own shell through node-pty, on a click, in
  the task's registered root after checking it again: PowerShell 7 if `pwsh.exe` is on
  an absolute PATH entry, else Windows PowerShell (`-NoLogo`); elsewhere `$SHELL`, else
  zsh or bash, as a login shell. The request names only the task and the visible size;
  the program, its arguments, the folder and the environment are chosen by the server,
  `shell` is never used, and the token and API keys are withheld (`AXIO_TERMINAL=1` is
  set so a profile can tell). A task may have four terminals and Axio twelve. Every
  terminal route checks the token cookie, Host and Origin. Keystrokes are at most 16 KB
  a request. The last 512 KB of output is kept in memory so a reopened page can redraw
  it, and is never written to disk. The server types nothing into a shell, except
  answering the startup query ConPTY sends on Windows. Closing a running terminal ends
  its process tree (`taskkill /T /F` on Windows; SIGHUP then SIGKILL to the shell's
  process group elsewhere, which reaches `nohup` jobs but not programs that started
  their own session); stopping Axio ends them all. Limits are reserved before the
  server waits for anything, so requests sent together cannot pass them. A unit test lists the only files that may
  start a process or load node-pty. This is not isolation: the shell runs as you and
  can go anywhere.
- **Identifiers** become file names only after matching `^[a-z][a-z0-9_-]{0,63}$`.
- **Edits** take only `title`, `description`, `status`, `phase` and
  `acceptanceChecks` from a request; a task's identity, project and creation time
  cannot be changed through the API.

These protect against other web pages and other machines. They do not protect against
software already running as you, which can read the data home directly.

### Starting the AI client

Slice A is the first time the workbench runs a program. A person's click starts each
turn; nothing loops, retries or runs in the background.

- **Fixed program.** Only `claude` resolved from `PATH`. On Windows, an npm `.cmd` shim
  is resolved to the `claude.exe` it starts, which is run directly. No shell and no
  cmd.exe are involved. A test-only override (`AX_WORKBENCH_CLAUDE_BIN`) is honoured
  only when `AX_WORKBENCH_TEST=1`.
- **Fixed arguments.** The argument vector is built on the server. The only request
  value in it is a conversation id that matched `^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$`.
  The prompt goes to stdin. `--bare`, `bypassPermissions`, `acceptEdits` and
  `--dangerously-skip-permissions` are never passed, and a test enforces this.
- **Read-only.** `--tools Read,Grep,Glob` makes those the only built-in tools in the
  session, and `--strict-mcp-config` with no `--mcp-config` loads no MCP server.
  `--permission-mode plan` stays on as well. Plan mode alone was not enough: the
  first live run (2026-11-30) showed it running `npm test` through Bash, approved by
  the person's own allow rules, and writing a plan file under `~/.claude/plans`. A
  denied tool is shown in the conversation and not retried. The person's own Claude
  Code hooks still run, as they would in any session of theirs.
- **Its own login only.** The child gets your environment minus `AX_WORKBENCH_TOKEN`,
  `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` and
  `OPENAI_API_KEY`, so it cannot silently bill an API account. The workbench never
  reads Claude Code's credential or transcript files. It records only what the
  program prints.
- **Bounded.** The client runs in the registered project root, re-checked before each
  turn. One client process runs in the whole workbench at a time. A turn is stopped
  after 15 minutes or 8 MiB of output, and Stop kills the whole process tree.
- **Honest outcomes.** A turn completes only when the client reports a successful
  result and exits 0. A structured result that does not match the schema fails the
  turn. A turn interrupted by a restart is recorded as failed when next read.

## Verification

- `harness/tests/tasks.test.ts` — task contract and lifecycle transitions.
- `harness/tests/task-review.test.ts` — worktree snapshots and baseline comparison
  against real Git repositories, findings, check evidence (stale and person-recorded
  checks never verified), decisions, the workbench actor's capabilities, implementation
  approval rules, and the task handoff's separation of claims from evidence.
- `apps/workbench/tests/review-workflow.test.ts` — the whole V0.4 flow through the route
  handlers on a scratch repository, including the plan-digest refusal, the withheld
  environment, stale evidence, and that HEAD and the index are unchanged afterwards.
- `harness/tests/git-diff.test.ts` — fixed read-only Git vectors, index/worktree diffs,
  untracked files, binary detection and the output-size limit.
- `harness/tests/sessions.test.ts`, `prompts.test.ts` — session turns and results,
  template parsing, rendering, and the built-ins generated from every skill.
- `apps/workbench/tests/` — root validation (including junction resolution), store
  round trip across instances, unreadable records, path-like identifiers, the access
  decision, every route handler's HTTP contract, and architecture boundaries.
  `providers.test.ts` covers the argument vector, the forbidden flags, the withheld
  environment and stream-json parsing. `sessions.test.ts` and
  `session-routes.test.ts` run real child processes against
  `tests/fixtures/fake-claude.mjs`, a stand-in that prints documented stream-json:
  follow-ups resume the conversation, prompts never reach argv, the client runs in
  the project root, and failure, not-signed-in, malformed-result, stop, timeout,
  one-at-a-time and restart recovery are all covered.
- `apps/workbench/e2e/` — 45 Playwright tests against a production build on port
  4318 with a scratch data home, so a run never touches real records or an open
  workbench. `AX_WORKBENCH_E2E_PORT` moves both the port and the scratch directory, so
  two checkouts can run them at once. They cover the locked and unlocked states, the
  cookie's attributes, cross-origin writes, every refusal message when adding a
  project, a task from creation through edits, phase moves and reloads, the failure
  path offered as a return, a refused phase skip, a failed save and a failed move each
  keeping the page as it was, not-found pages, a damaged record reported on every
  list, the sidebar (planned items not links, collapse persisting), the theme, the
  context panel, the skip link, keyboard-only use with visible focus, no sideways
  scrolling and usable target sizes at 1920, 1440, 1280, 1024, 768 and 390 pixels with
  long and Korean text, the navigation sheet below 1024 px, and axe WCAG 2.2 A/AA
  checks in light and dark at every width, including the open editor, a form error and
  the sheet. `sessions.spec.ts` walks
  slice A with the fake client: quick capture, an investigate session, a follow-up,
  the raw output, the structured result, taking proposed checks, the phase walk to
  Approve plan, Stop, a failing client, a client that is not signed in, a manual
  session, and writing and using a personal template. A synthetic Git task verifies
  staged, unstaged and untracked diffs, hides a secret-looking path, and confirms the
  repository remains unchanged. The new pages and a task with a conversation are in
  the width and axe checks. `workspace-views.spec.ts` covers the Code, Agent and
  Review views: old and invalid links opening Agent, the URL keeping `session` and
  `beside`, Back, Forward and reload, separate drafts and targets for two projects'
  sessions side by side across every view, a running stream that keeps one connection
  (and can still be stopped) while views change, no write, session request or server
  re-render on a view change, the changed-file list and a recorded diff with no
  baseline and no run, a stale attached run in Review and in Code's Output, the
  exact-plan confirmation still required before a run, the keyboard and the palette
  switching views, a 390 px layout without sideways scrolling, axe checks of the Code
  and Review views, and the access check for every view. Every engineering reference page,
  listed in `e2e/engineering-routes.ts` with two configuration details and three guides, is in the width,
  landmark and axe checks at every width and in both schemes, and is reached from Search,
  Settings → About and its own section row. `engineering.spec.ts` covers those ways in, the section tabs, and
  the keyboard use of definition lists and the adoption simulator. `settings.spec.ts` covers
  the Settings dialog (Ctrl+, and the sidebar, arrow keys between sections, Tab kept inside,
  Escape and focus returned, the palette opening a section, the unsaved-change question, and a
  saved font size reaching a running terminal without restarting it), Home's Quick Start and
  the order of Needs attention, and status marks holding still under reduced motion. A unit test keeps the
  reference's sections, the pages on disk and that route list in agreement, and the boundary
  test follows a client component's imports transitively so none reaches the harness,
  server code or a Node built-in through another module. `npm run e2e` runs them after the
  console's.

  They found three defects that unit tests could not: the saved confirmation was
  discarded by a remount, the lifecycle strip scrolled without being keyboard-reachable,
  and a long repository path widened the page on tablets and phones. The redesign's
  run found three more: a root loading boundary turned not-found pages into HTTP 200,
  grid containers without an explicit column let long names widen phone layouts, and
  one test depended on another having created the data home.

### Memory

`npm run measure:memory --workspace @ax-harness/workbench` measures the task page in
Chromium through the DevTools protocol, after forced garbage collection, against the
same isolated server and scratch records as the browser tests. It reports and does not
assert, so it is not part of `npm run check`. Measured on 2026-12-14 (Windows, 1920×1080,
two synthetic projects with six-turn manual sessions; identical in three runs):

| Scenario | JS heap (MB) | DOM nodes | Event listeners |
| --- | ---: | ---: | ---: |
| One session (Agent) | 5.0 | 1670 | 425 |
| Two sessions side by side (Agent) | 5.1 | 2055 | 431 |
| Two sessions after 60 view switches | 6.4 | 2079 | 431 |

A second session adds about 0.1 MB and 385 DOM nodes. View switching leaves the DOM
and the listener count flat, so it does not leak listeners or duplicate a session. The
heap grows once and then stays level (6.5 MB after 120 switches). These figures cover
the page only, not the Next.js server or an AI client.

**Task terminals.** `perf/terminals.measure.ts` (run with the same command) measures
the page with the test shell; `npm run measure:shells --workspace @ax-harness/workbench`
starts your real shell through the same terminal manager in a scratch folder and adds
up every process the terminals start. Measured on 2026-12-15 (Windows 11, Windows
PowerShell 5.1, Node 26; identical within 0.5 MB in three runs):

| Browser, test shell | JS heap (MB) | DOM nodes | Event listeners |
| --- | ---: | ---: | ---: |
| Task page, no terminal | 4.5 | 882 | 386 |
| 1 terminal | 6.1 | 956 | 426 |
| 4 terminals, grid | 6.9 | 1159 | 537 |
| 4 terminals, each printed 40,000 lines | 13.5 | 1239 | 537 |
| After closing all | 6.7 | 890 | 390 |

| Real PowerShell | Processes | Working set (MB) | Private (MB) | Node RSS + (MB) |
| --- | ---: | ---: | ---: | ---: |
| 1 terminal, idle | 2 | 79.7 | 58.4 | 15.7 |
| 4 terminals, idle | 8 | 319.5 | 234.4 | 44.4 |
| 4 terminals, each printed 20,000 lines | 8 | 339.1 | 250.3 | 39.4 |
| After closing all | 0 | 0 | 0 | 8.3 |

Each terminal is one `powershell.exe` (about 70 MB working set, 57 MB private) and one
`OpenConsole.exe` (about 10 MB, 2 MB private), so the operating system cost is about
80 MB a terminal and grows little with output. The server process grows about 11–16 MB
a terminal, mostly in native memory, and keeps a few MB after closing (the loaded
node-pty module). In the page, xterm's 5,000-line scrollback adds about 1.6 MB per full
terminal; the code stays loaded after the last terminal closes (6.7 MB against 4.5 MB),
while DOM nodes and listeners return to the starting level. No process is left after
closing. PowerShell 7, macOS and Linux shells were not measured.

## Known limitations

- Phase 2 evaluated search, language coverage and the product name; findings are in [axio-phase-2.md](axio-phase-2.md). Phase 2.1 built conversation search, the view shortcuts and the catalog structure. The interface is still English only.
- Task terminals were checked on Windows 11 with Windows PowerShell 5.1 and Node 26. macOS and Linux shells are chosen by unit-tested code only. Terminals live in the server's memory: a restart of Axio ends them and loses their output. A terminal's text is not searchable from Axio, there is no copy-to-prompt, and there is no per-terminal title or folder choice. node-pty is a native module; its prebuilt Windows binary is used, and npm reports that its install script did not run (it does not need to). Research and decisions are in [axio-phase-3-terminal.md](axio-phase-3-terminal.md).
- Windows only has been exercised. macOS and Linux are untested.
- Browser tests run in Chromium only.
- A browser cannot supply a folder's absolute path, so the path is typed.
- `next build` warns that core's inventory and git readers cause whole-project file
  tracing. That only affects deployment bundles, and the workbench is never deployed.
- One server process is assumed. Writes are serialised within it; two workbench
  processes on the same data home could overwrite each other's edits.
- Automated tests never run a real model. Claude Code's real output was checked by
  one recorded live run (see the slice A notes); a newer Claude Code that changes its
  stream-json shape shows unknown events as such and keeps them in the raw output.
- Claude Code sessions are read-only. Implementation happens in a manual session in
  your own client; native editing would need `acceptEdits`, which this repository
  forbids without a separate decision. Per-tool live approvals are not built.
- A quality run cannot be cancelled from the page; each command stops at its
  configured timeout. The request waits for the run, so keep the page open to see
  the output tail (the record is attached either way).
- Manual gates (independent review, human approval) stay *unrun* in a run, so its
  final status is *incomplete* even when every command passed. Acceptance is decided
  per check, not by the run's final status.
- The baseline is one per task; recording a new one replaces it.
- Tests run only as quality gates, either from the Evidence tab or with
  `ax quality --execute` followed by attaching the run. Evidence cards read only
  recorded runs. Test output from elsewhere (a CI log, or tests the assistant says it
  ran) is not imported.
- Findings are records in the data home, not comments in the code, and are not
  anchored to diff hunks: a line number is what you typed.
- Codex is not integrated yet. Use a manual session.
- Axio never stages, commits, pushes or opens a pull request. Options for doing that
  from the Review view are researched, not built, in [axio-git-writes.md](axio-git-writes.md).
- The Code view reads files but never edits them; edit in your own editor (the task
  terminals are in the Agent view). Files has no syntax highlighting, shows only what
  Git lists (so a folder that is not a Git repository has no file list), and does not
  update by itself when files change: use Refresh. Output is the attached
  run's recorded summary, because full output is not stored.
- Views are per task page. Home, Tasks and the project screens have no view switcher.
- There is no loading screen: a loading boundary would start the response before a
  missing record can return 404. Local reads are fast enough that none is needed yet.
