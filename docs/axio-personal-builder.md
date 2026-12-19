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

By the person's decision of 2026-12-19 (AGENTS.md, *New Personal projects*). Approving
opens a dialog; **Create project** (`POST /api/ideas/<id>/create`,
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

Every step is reported (done, skipped, already there, failed). Then the task walks the
lifecycle to Implement, one checked move at a time, and the implementation setup opens:
the person approves, Axio records the baseline, and building happens as below.

Axio never runs a scaffolder, installs anything, creates a remote repository, pushes,
overwrites or deletes. Scaffolding is left to the person's Claude Code.

## 4. Building

See AGENTS.md, *Build in a terminal*, and `docs/axio-phase-3-terminal.md`: after the
person approves an implementation session, one task terminal may run their own
interactive `claude` with the server-rendered prompt as its one argument and no
permission flag, so Claude Code asks before each edit and command.

## 5. Preview

`components/live-preview.tsx`, `lib/preview.ts`. Viewports 1440×900, 1366×768,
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
- A split workspace with Preview / Code / Changes beside the conversation and a
  Terminal / Tests / Logs bottom panel; the existing views (Agent, Changes, Verify,
  Terminal) and the terminal dock are kept.
- Push, pull requests, remote repositories.
- Totals of added and removed lines across all files (core reads no `--numstat`), and
  renames (status is read with `--no-renames`).
- A visual-feedback loop (screenshots back to the assistant) — proposal only.
