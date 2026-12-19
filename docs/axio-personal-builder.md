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
or Record reply, and has a panel (`components/claude-terminal-build.tsx`) with its real
state read from the terminal list (running, exited with its code, stopped, closed after a
restart), Show terminal, Stop, Retry build, Preview, Review changes and **Mark build
done**. Claude Code's activity and its permission questions are in the terminal, where
the person answers them; Axio parses nothing from the terminal's text and never calls a
build complete by itself.

Starting an implementation from the session form in Personal offers **Claude Code
Terminal** (the default when Claude Code is on) or **Manual** as an explicit choice. When
Claude Code is unavailable the reason is shown and nothing starts until Manual is
chosen: never a silent fallback.

## 5. Preview

**Where.** A Personal task shows **Preview | Code | Changes** beside the conversation
from 1024 px (`components/side-panel.tsx`), resizable by dragging or with the arrow keys
on its edge, up to 45% of the workspace so the conversation keeps the larger part, and
hidden with the header's panel button. A tab is mounted when first chosen and then only
hidden, so switching between Preview and Changes never restarts or reloads the app. The
terminal stays the collapsible panel under the conversation.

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

`components/live-preview.tsx`, `lib/preview.ts`. Toolbar: Refresh, the full address,
Fit pane (the default: the app at its own size in the space the pane has, unscaled, so it
stays readable beside the conversation), Desktop, Tablet and Mobile, other sizes and
custom, zoom, maximize, Open in browser and Stop preview. Viewports 1440×900, 1366×768,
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
- Tests and Logs in the bottom panel: the bottom panel holds the terminal only; Tests
  stays a view of its own, and a service's output stays on the project page.
- Showing Claude Code's tool activity and permission questions outside its terminal:
  they stay in the terminal, which is the only honest source without an integration
  that reports them as data.
- The Preview | Code | Changes panel below 1024 px: narrower windows keep the Changes
  view, and the preview on the project page.
- Push, pull requests, remote repositories.
- Totals of added and removed lines across all files (core reads no `--numstat`), and
  renames (status is read with `--no-renames`).
- A visual-feedback loop (screenshots back to the assistant) — proposal only.
