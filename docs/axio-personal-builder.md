# Axio Personal — project builder

Status: **Experimental**. Personal mode only. Work mode is unchanged.

Idea → plan → project folder → build → preview → review → commit, in one place, with
the same boundaries as the rest of Axio. This page says what each step does, what it
never does, and where the code is.

## 1. Home

Home asks *What do you want to build today?* The composer keeps its project, mode and
assistant pickers; template, prompt preview and Create task only stay under Advanced.

- **New project** chooses *New idea · no project yet* in the project picker.
- **Open existing project** opens Add project (a path is recorded, nothing else).
- **My projects** shows five rows, newest work first, favorites always shown, with a
  search box once there are more than five and *Show all*. New group moved to Projects.
- With no project at all, the composer still shows, so an idea is the way in.

Code: `app/page.tsx`, `components/home-composer.tsx`, `components/my-projects.tsx`,
`lib/server/my-projects.ts`.

## 2. Ideas and their plans

An idea is a Personal project record with an `idea` mark (`workbench-project` schema,
optional field, additive). Its root is an empty folder Axio keeps in its own data home,
`<home>/ideas/<project id>`. Only a planning session may run there
(`lib/server/ideas.ts`, `sessionRoot`): terminals, services, files and Git keep using
the usual root check, which refuses the data home. An implementation session for an
idea is refused.

Starting an idea creates the record, a task, and a read-only session whose first
message (`lib/idea-plan.ts`) asks for a plan under fixed headings: summary, users, first
version, later, technology, structure, data, milestones, risks and checks. Claude Code
runs with Axio's read-only argument vector, as every Axio session does; Manual works too.

The plan is kept as revisions in `<home>/plans/<task id>.json` (`lib/server/plans.ts`):
the assistant's reply is taken once per turn, each edit is a new revision, at most 50
are kept, and the approved revision is recorded. The task page shows the plan above the
conversation (`components/idea-plan.tsx`) with Approve and create project, Edit plan,
Ask for changes (focuses the conversation's message box) and Save idea for later.

## 3. Creating the project folder

By the person's decision of 2026-12-19 (AGENTS.md, *New Personal projects* and
*Approve & Build*). **Approve & Build** on the plan opens one summary of everything the
approval allows: the plan revision (written to PLAN.md) and its technology line, the
project name, the target folder, git init, the scope (the plan's first version, in this
folder on its current branch), the commands the plan mentions (read as text; Claude Code
may ask to run them, Axio runs none), and the permissions (the person's own Claude Code,
no permission flag, asking before each edit and command). **Not now** approves and
creates nothing. One click then runs, each step shown with its result, the first failure
stopping the rest:

1. approve the plan revision;
2. create the project (below);
3. move the task to Implement;
4. approve the implementation session, which records the working-tree baseline;
5. open the Claude Code Terminal (section 4), and show the Preview beside it.

**Create project only** stops after step 3. When Claude Code cannot be used the dialog
says why and offers only that. Creating the project (`POST /api/ideas/<id>/create`,
`lib/server/new-projects.ts`):

1. checks the Personal projects folder chosen in Settings → General (or in the dialog):
   an existing real folder, not the home folder, not Axio's data, and not overlapping
   any Work project root or Work scan folder;
2. creates **one new** folder with a plain name (`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`). An
   existing folder is used only if it holds nothing but `.git` and `PLAN.md` from an
   interrupted attempt; a folder with anything else, or a link, is refused;
3. optionally runs `git init --quiet --template=` through core's closed operations (no
   shell, Axio's token and API keys and the server's own variables withheld);
4. writes the approved plan to `PLAN.md`, never over an existing one;
5. turns the idea into that project (same id, so its task and sessions stay).

Every step is reported (done, skipped, already there, failed).

Axio never runs a scaffolder, installs anything, creates a remote repository, pushes,
overwrites or deletes. Scaffolding is left to the person's Claude Code.

## 4. Building

See AGENTS.md, *Build in a terminal*, and `docs/axio-phase-3-terminal.md`: after the
person approves an implementation session, one task terminal may run their own
interactive `claude` with the server-rendered prompt as its one argument and no
permission flag, so Claude Code asks before each edit and command.

**Claude Code Terminal, not Manual.** A session built this way is recorded in
`<data home>/builds/<task>.json` (`lib/server/builds.ts`: the session, when it was
opened, how often, and `finishedAt` only when the person marks it done). The
conversation then names it *Claude Code Terminal*, shows no Copy prompt, Paste the reply
or Record reply, and has a panel (`components/claude-terminal-build.tsx`) with Stop,
Retry build, Preview, Review changes and **Mark build done**. Claude Code's permission
questions are answered in the terminal; Axio parses nothing from the terminal's text and
never calls a build complete by itself.

**What Claude Code is doing (since 2026-12-19).** The panel used to say "Claude Code is
running" for as long as the terminal process lived, and the conversation "Claude Code is
working in the terminal". That was the bug: an interactive Claude Code that has finished
its response is still a running process, waiting at its prompt for the next request, so
Axio showed *Working* after the work was done. The process state was being read as the
turn state.

Now five things are kept apart, each from its own source:

| Domain | Source | States |
| --- | --- | --- |
| Claude's turn | Claude Code's hooks (below) | unknown, ready for a request, working, waiting for approval, waiting for input, response ready, failed, interrupted, session ended |
| The terminal process | the terminal manager | running, exited (code), stopped, closed |
| The app preview | the services and static previews | as in §5 |
| Checks | Verify's recorded runs | not run, passed, failed… |
| The task | the person (Mark build done) | — |

None is derived from another: *response ready* with the process running is the normal
idle state; a process that exits mid-turn reads *Claude Code exited*, never *working*;
nothing marks the build done.

The turn comes from **Claude Code's lifecycle hooks** (AGENTS.md, *Build activity*;
`lib/server/activity.ts`, `lib/build-activity.ts`). Axio passes a hooks-only settings file
with `--settings` to the Build terminal's `claude`; each hook runs a relay that records the
event name, time, session and prompt ids, a tool's name and a notification's kind, prints
nothing and exits 0. Hook entries add to the person's own and change no file of theirs.
Events used: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse,
PostToolUseFailure, PermissionRequest, PermissionDenied, Notification (permission_prompt,
idle_prompt, elicitation_dialog, agent_needs_input), Stop, StopFailure, Interrupt,
SessionEnd. Events are applied once each, in arrival order; one from an earlier prompt (by
prompt id, else by time) never ends the current turn. With no event at all the status is
*Claude terminal open · activity unknown*. Decorative text ("Baked for 37s"), silence, a
spinner or a timer is never used. `GET /api/terminals/claude-build?taskId=` returns both
the build record and `activity` (process and turn); the page reads it every 2 s while a
Build terminal runs.

Checked against Claude Code 2.1.346 (the installed version) and its hooks documentation.
The browser tests use the simulated provider, which runs the same hooks through the same
relay; the real Claude Code was not run by the automated tests.

**The status** (`AiStatus`) is a shape and a word: a spinning ring only while hooks say a
turn is in progress (still under reduced motion), amber for approval or input, a check for
a ready response, red for a failure, a muted dot when exited, an outline when unknown. It
appears in the conversation header and the panel; the conversation no longer repeats it.

**The terminal panel** (`components/auto-dock.tsx`). It records why it is open: `user`
or `auto`. Axio opens it (`auto`) when a build starts and whenever the turn starts
needing the person: approval, input, or no signal (the folder-trust question, a login).
It folds an `auto` panel away 1.5 s after the turn is known to be over, unless it is
pinned, the process failed, the turn failed, or the person typed or selected text in the
terminal in the last 2.5 s. A panel the person opened stays until they close it. Folding
only hides the panel: the terminal, its buffer and Claude Code's session keep running, and
the header's terminal button (Ctrl+`) brings it back. The bottom panel has Pin, Maximize
and Collapse.

**An older Manual session** (approved implementation, Personal, Claude Code available)
asks once: *Continue with Claude Code* opens the Build terminal with the task's
implementation prompt (rendered again, never the earlier conversation; *What Claude Code
receives* shows it), or *Stay in Manual* keeps the copy-and-paste controls. The session's
records are not changed by the choice. A session started as Manual on purpose is never
asked.

Starting an implementation from the session form in Personal offers **Claude Code
Terminal** (the default when Claude Code is on) or **Manual** as an explicit choice. When
Claude Code is unavailable the reason is shown and nothing starts until Manual is
chosen: never a silent fallback.

## 4b. Follow-ups, checkpoints, Undo and Redo (since 2026-12-19)

**Follow-ups from the conversation.** Under the Build panel, *Ask for changes…* sends a
message to the task's running Claude Code (`app/api/terminals/claude-build/message`,
`TerminalManager.deliverFollowUp`). The server refuses unless Claude Code's hooks say the
last turn is over and the person has not typed in that terminal since its answer (so
nothing is mixed into half-typed input), and refuses `/`, `!` and `#` commands and control
characters. The message is typed into Claude Code's prompt (one line as is, several as one
bracketed paste) with Enter, and is reported sent only when Claude Code's
UserPromptSubmit hook shows a new prompt within 8 s; otherwise "not confirmed, check the
terminal". The composer keeps the draft (per task, this browser tab) until delivery is
confirmed, and a retry reuses the same request id, so a double click or a retry never types
it twice. Claude Code still asks before each edit; the terminal opens itself when it does.
Only what the person types counts as typing: the replies the browser's terminal sends by
itself while Claude Code runs (focus in/out, mouse reports when it tracks the mouse, cursor
and device reports, colour replies) do not block a follow-up. Arrow keys and Escape do,
since they can change Claude Code's prompt.

Not chosen: running `claude -p --resume` with approvals answered in Axio
(`--permission-prompt-tool`). It would make Axio run an editing Claude and host the
approval tool; the person chose to keep Claude Code's own prompts in its terminal.

**Checkpoints** (`lib/server/hook-relay.mjs`, `lib/server/checkpoints.ts`). Each Build
terminal's hooks also feed `<data home>/checkpoints/<project>/log.jsonl`: the turn
boundaries (UserPromptSubmit with the branch from `.git/HEAD`, Stop, StopFailure,
Interrupt), every Write/Edit/MultiEdit/NotebookEdit file before (PreToolUse) and after
(PostToolUse), and that a shell command ran. Contents go to `blobs/<sha256>` once each.
Limits: 512 KB a file, 100 MB a project (then new captures are recorded as
`storage-full`, and nothing needed for a restore is removed automatically); excluded:
links, paths outside the root, `.git`, credential-like paths, binaries. A file changed by a
shell command is not captured, and the turn says so. A turn that changed files only with
shell commands (real Claude Code often does, for example with `sed` or a heredoc) still
appears as the latest change, as "Changed with shell commands", with no AI diff and no
Undo, and points to Git changes. The history shows the storage used.

**Latest AI change.** The Changes panel shows a turn's own before→after diff
(`lib/text-diff.ts`, rendered by the existing DiffView), so an untracked `index.html` shows
only that turn's lines, not the whole file. *History* lists the versions; *View* shows one
without restoring it.

**Undo and Redo.** A preview lists each file and what happens to it; the person confirms,
and the server applies exactly that plan (its digest) or nothing. Refused when a file
changed after the turn (the person's edit is never overwritten), is staged, the branch
changed, a later AI turn touched the same file (undo that first), the turn is still
running, or a version was not captured. Files are written by temporary file and rename;
if one fails, those already changed are put back and the reply says what each holds. A
file the turn created is removed by Undo only when it is byte-for-byte what the turn wrote
(its content stays in the checkpoint for Redo). Git, its index, commits and stashes are
never touched. Code only: localStorage, databases and other side effects stay as they are.
The static preview reloads by itself when the files change.

## 5. Preview

**Where.** A Personal task shows **Preview | Code | Changes** beside the conversation
from 1024 px (`components/side-panel.tsx`), resizable by dragging or with the arrow keys
on its edge, up to 45% of the workspace so the conversation keeps the larger part, and
hidden with the header's panel button. A tab is mounted when first chosen and then only
hidden, so switching between Preview and Changes never restarts or reloads the app.

**One place each (since 2026-12-19).** From 1024 px a registered Personal project's task
has no Agent / Changes / Tests / Terminal switcher: Changes is the right panel's tab, and
the bottom panel holds **Terminal | Tests**, collapsed until opened. `?view=changes` opens
the right panel's Changes and `?view=verify` the bottom panel's Tests (the address is
replaced, so Back is unchanged), and Alt+1–4 still work. `?view=terminal` remains the
terminal at full size. Below 1024 px, where the right panel is hidden, the switcher is
shown as before. Work tasks keep their views exactly.

What the full-width Changes view offered moved into the panels rather than coming back:
the right panel's **Changes** tab has the same content as that view (changed paths with
the diff's empty state, the recorded diff for a session without a baseline, Stage and
commit, and the recorded run output); its **Code** tab is the read-only file browser (the
old "Code view content" Files toggle). "Open … in Code" from a diff and a link such as
`?view=code&path=src/App.java&line=30` open the Code tab at that file and line
(`CodeTargetHost` in `components/code-surface.tsx`, around `components/side-panel.tsx`).
Below 1024 px nothing in the right panel is mounted and its header button is not shown, so
the Changes view is the one Changes there.

**What.** `components/project-preview.tsx` asks `GET /api/projects/<id>/preview` for the
project's strategy: a service Axio started that is running on a confirmed port; a static
preview; a detected run command (started only if the person approved it, never
otherwise); or nothing, with the reason (an idea, no `index.html`, not a repository). A
project with an `index.html` and no run command gets a **static preview**
(AGENTS.md, *Static preview*; `lib/server/static-preview.ts`): a file server inside the
Axio process on 127.0.0.1 and a free port, one per project, serving only Git-listed web
files, never credential-like paths, `.git`, links or anything outside the root. On the
task page it starts by itself once a Build has written `index.html`; it reloads the frame
when the served files change, appears with the services Axio started, and stops on Stop
preview, after 30 minutes unused, when the project is removed or when Axio stops.

`components/live-preview.tsx`, `lib/preview.ts`. Toolbar (icons with names): Back,
Forward, Refresh, the path,
Fit pane (the default: the app at its own size in the space the pane has, unscaled, so it
stays readable beside the conversation), Desktop, Tablet and Mobile, other sizes and
custom, zoom (hidden at Fit pane), maximize, Open in browser and Stop preview. Below it
one line: the address and the size, such as `Mobile · 430 × 932 · 34%`, with the
simulation note in an info tooltip. Viewports 1440×900, 1366×768,
768×1024, 375×812, 430×932 and custom; zoom Fit, 50, 75, 100%; maximize (Escape
restores). An empty preview says why: no frontend running, starting and waiting for the
port, stopped, failed (with the service's own message — a port held by another program
is refused at start and reported there), or not a service. A frame that has not loaded
in ten seconds gets a hint that the page may refuse framing. Axio never proxies the app,
strips its headers or weakens its own CSP.

## 6. Code and changes

`components/diff-view.tsx`, `lib/diff.ts`, `lib/highlight.ts`,
`components/project-files.tsx`. Unified or side-by-side diff, change navigation, folded
context, status in words, in-repo syntax colours, wrap, go to line, recent files.
Stage and commit can show a changed file's diff (read-only, Personal only, changed files
only, never credential-like paths).

## 7. Boundaries, checked on the server

| Route | Refused when |
| --- | --- |
| `POST /api/ideas` | Work mode |
| `GET/PUT /api/personal/projects-root` | Work mode; a folder overlapping Work |
| `POST /api/ideas/<id>/create` | Work mode; a Work project; no approved plan; an existing folder with files; a link |
| `GET/POST /api/tasks/<id>/plan` | the task belongs to the other mode |
| `GET /api/projects/<id>/git?path=` | Work mode; a Work project; an unchanged, credential-like or record path |

## 8. Not done in this milestone

- Attaching files or other context to the Home composer.
- Logs in the bottom panel: a service's output stays on the project page.
- Answering Claude Code's permission questions outside its terminal: Axio shows that one
  is waiting (from the hooks) and opens the terminal; the answer is given there.
- Sending a follow-up request from Axio's composer into the Build terminal: Axio types
  nothing into a terminal, so the next request is typed in the terminal itself.
- The Preview | Code | Changes panel below 1024 px: narrower windows keep the Changes
  view, and the preview on the project page.
- Push, pull requests, remote repositories.
- Totals of added and removed lines across all files (core reads no `--numstat`), and
  renames (status is read with `--no-renames`).
- A visual-feedback loop (screenshots back to the assistant) — proposal only.
