# Axio Personal: unified development workspace

Status: **In progress** (started 2026-12-18). Personal mode only; Work mode is unchanged.
Each milestone below says what is implemented, and every limitation is written down.

## Goal

Open Axio, pick a personal project (one repository or several), resume, start its
services, preview it, ask an assistant, review the changes, run the checks, commit
selected files, and come back tomorrow, with as little switching between applications
as possible.

## Decisions (2026-12-18)

The person decided, when this milestone was specified:

- **Git staging and commits** are allowed in **Personal** projects only: stage and unstage
  chosen files, then commit exactly what is staged after an explicit confirmation that
  names the repository, the branch and the staged files. Hooks and signing are not
  bypassed, changes staged outside Axio are kept, and nothing is pushed. Push and pull
  requests stay out of scope. (Milestone D; AGENTS.md records it when it lands.)
- **Build** (an assistant editing files) keeps the existing manual rule: Axio records the
  approval and the working-tree baseline, then the person runs their own interactive
  client in a task terminal, where its own permission prompts apply. (Since 2026-12-19,
  Axio may open that client in the terminal for them; see *Build in a terminal*.) Axio's own Claude
  Code turns stay read-only (Ask, Plan, Review). No `acceptEdits` or `bypassPermissions`.
- **Delivery** is milestone by milestone on one branch, reviewed before any push.

## Milestone A: foundation (implemented)

### Project groups

A **project group** is one logical project made of registered Personal repositories, for
example a Next.js frontend and its Spring Boot API.

- Stored in the data home as `groups.json` (`{ schemaVersion: 1, groups: [...] }`), never in
  a repository. A group holds its name, its repositories **in order** with a role
  (frontend, backend, service, worker, database, other), a **primary** repository (where a
  new conversation starts), a default **preview** repository, and whether it is archived.
- A repository belongs to at most one group. Only a **Personal** project can join, checked
  on the server (`lib/server/groups.ts`, `lib/server/personal.ts`).
- Removing a repository from a group, archiving or deleting nothing else: only
  `groups.json` changes. Folders, tasks and conversations are untouched. Removing a project
  from Axio also takes it out of its group.
- A repository moved to Work after it joined stays recorded but is hidden from the group,
  never offered or started through it, and refused by name (409 `other-mode`). Moving it
  back to Personal shows it again. Work's own code is unchanged.
- A damaged `groups.json` is reported and never overwritten.
- Single-repository projects need no group: each Personal repository outside a group is a
  project of its own, exactly as before.

| Route | What it does |
| --- | --- |
| `GET /api/groups` | Groups as Personal may see them. 409 in Work mode. |
| `POST /api/groups` | `{ name, members: [{ projectId, role }] }` |
| `GET /api/groups/:id` | One group. |
| `PATCH /api/groups/:id` | `{ op: rename \| add \| remove \| role \| move \| primary \| preview \| archive \| restore, ... }` |
| `GET /api/projects/:id/profile` | Detected stack, suggested role and Git state of one repository. Runs nothing. |

All are token-, Host- and Origin-checked like every other route.

### Discovery

Registering a repository still records only its path. Its profile is read as data, never
executed (`lib/server/actions/detect.ts`, extended):

- Frontend: Next.js, Nuxt, Angular, SvelteKit, Vue, Vite, Create React App, React.
- Backend: Spring Boot (also when the Boot plugin is only in a Gradle module's build
  file), Gradle and Gradle multi-module (literal `include` names only), Maven and Maven
  multi-module (`<modules>`), NestJS, Express, Node.js.
- Package manager from `packageManager`, else the lockfile. Docker Compose and Dockerfile
  are reported, never started or built.
- Module folders are read only when reached without a symbolic link.
- Git: branch, upstream, ahead/behind, staged, unstaged, untracked and conflicted counts,
  from one read-only `git status --porcelain=v2 --branch` (a new allowlisted query,
  `status-branch`, in AX Core).

The role a group suggests comes from these facts only; the person sets it.

### Personal Home

- The composer asks **"What do you want to build today?"** and still remembers the last
  project and assistant.
- **Continue working** lists at most five recent items, as before.
- **My projects**: one compact row per group or ungrouped repository, most recently worked
  on first, **pinned** rows on top (pins are kept in this browser). A row shows the
  repositories and roles, branch, changed-file count, a missing folder, and the health of
  services Axio started; **Preview** opens a confirmed local address; **Stop** stops what
  Axio started for it. Starting still happens on the project page, where each command is
  approved. Git is read for at most 12 repositories when Home renders.
- **New group** creates a group from ungrouped Personal repositories, suggesting each
  role from its metadata; the first one checked is the primary repository.

### Group page (`/groups/:id`)

The group's repositories in order, each with its path, detected stack, branch, upstream,
ahead/behind and changed/staged/conflicted counts; role, reorder, make primary, default
preview, remove; add a registered repository or register a new folder; rename, archive,
restore; **New conversation** in the primary repository. Personal mode only: Work mode
shows that it belongs to Personal and reads nothing.

### Tests

- `tests/groups.test.ts`: store rules, Personal-only membership, one group per repository,
  order, roles, primary/preview fallback, archive, forget on removal, a damaged file, the
  Personal view hiding Work members, role suggestions.
- `tests/git-status.test.ts`: the porcelain v2 parser, also against a real scratch repository.
- `tests/project-actions.test.ts`: Boot in a Gradle module, module counts, Dockerfile, Vue,
  and that a linked module folder is not followed.
- `e2e/project-groups.spec.ts`: create from Home with suggested roles, the group page,
  reorder/role/rename, Home shows one row, remove (folder kept) and add back, archive and
  restore, pin; and the server boundary: a Work repository cannot join, a member moved to
  Work is hidden and refused, every group route and the page refuse in Work mode, no
  access without the token.

## Milestone B: run and preview (implemented)

### Readiness

A service Axio started now carries `readiness`, `ready` and `readyAt` besides its state
(`lib/server/services.ts`, `lib/readiness.ts`). A process alone is never ready:

| Kind | Ready when |
| --- | --- |
| `port` (default, as before) | a port it announced or was given accepts a TCP connection |
| `http` | that port also answers a GET of a path (`/…`, no `//`, no spaces) below 500; redirects are not followed |
| `log` | its output contains a line of plain text (matched exactly, across output chunks; not a pattern) |
| `manual` | the person presses **Mark ready** (`POST /api/services/:id {op:'ready'}`) |

The timeout is 5–900 s (default 180 s). When it passes, the service keeps running and is
reported as not ready with the reason; nothing is stopped or restarted. A restart keeps the
readiness it started with. With the default `port` kind the Running list still says
"Running", so Work's lists read as before; a custom check shows "Not ready yet" and then
"Ready".

### Group services

Each group member may have a `service` entry in `groups.json` (additive; older files read
as before): `actionId` (one of its project's run commands — the approval stays per
project, with its digest), `dependsOn` (other members), `readiness` and `timeoutSeconds`.
A dependency outside the group, on itself, or forming a cycle is refused; removing a member
drops the dependencies on it; a damaged entry falls back to safe defaults.

`lib/server/group-services.ts` (`GroupRunner`) runs `POST /api/groups/:id/services
{op: start|stop|restart, projectIds?}` (Personal only, 409 in Work; the request names
repositories, never commands):

- **start**: dependencies first; one starts only when everything it depends on is ready;
  at most two start at once. Choosing one repository brings what it depends on. A member
  already running and ready is reused, never started twice. One that fails (for example a
  port already in use — never freed) or is not ready in time makes its dependents
  "Not started"; nothing already running is stopped because of it.
- **stop**: exactly what was chosen, dependents first, each waited for. Only processes
  Axio started (the ServiceManager knows no others). Graceful: SIGTERM to the process
  group, SIGKILL after 3 s (Windows: `taskkill /T /F`).
- one operation per group at a time; the latest operation's steps are kept in memory and
  shown under each row. `GET /api/groups/:id/services` returns the members' services and
  that operation.

The group page has a **Services** section: Start all, Stop all, Preview, Restart all (in
More); per repository its state, command, readiness, dependencies, confirmed address,
Start/Stop/Restart, copy address, logs (memory only) and **Service settings** (command,
"Starts after", "Ready when", timeout). It polls every 1 s while something starts, 3 s
while something runs, 10 s otherwise, and never while the tab is hidden.

### Live preview

`components/live-preview.tsx` and `lib/preview.ts`, on the group page (Preview) and on a
Personal project page (**Preview here**; Work keeps the external link only):

- Only a service Axio started whose port a connection confirmed, on loopback, port
  1024–65535. The address field takes a path on that application only (starts with `/`,
  no `//`, scheme, backslash, spaces or control characters).
- The frame uses the loopback name Axio is **not** open on (`localhost` when Axio is on
  `127.0.0.1`), so the browser never sends Axio's host-only access cookie to the app, and
  the app is a different origin from Axio, whose API refuses its Origin.
- `sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals"`
  (no top navigation), `referrerpolicy="no-referrer"`. Axio's pages now send
  `Content-Security-Policy: frame-src http://localhost:* http://127.0.0.1:*;
  frame-ancestors 'none'`, so a link inside the app cannot load a remote site into the
  frame. Axio never proxies, rewrites or strips an app's own headers: an app that refuses
  framing stays blank, and **Open in browser** is offered.
- Back/Forward walk Axio's own list of addresses typed or reloaded here (a cross-origin
  frame's history is not readable). Reload, copy address, open in browser.
- Viewports: Desktop 1440×900, Laptop 1280×800, Tablet 820×1180, iPhone 15 Pro Max
  430×932 (a CSS viewport simulation, not the device), Custom (320–3840 × 320–2400);
  Fit (never enlarged) or 100%.
- Nothing is mounted while the preview is closed.

Not implemented in B: a split view with the conversation, a docked terminal and remembered
layouts (Milestone E), and starting services in Work.

### Tests

- `tests/services.test.ts` (+3): port/HTTP/log/manual readiness with real processes,
  restart keeping readiness, a stopped service not ready, readiness validation.
- `tests/group-services.test.ts` (4): order, the two-at-once limit, failure and timeout
  skipping dependents without stopping anything, reuse instead of a second start,
  selection bringing dependencies, stop order, one operation at a time.
- `tests/groups.test.ts` (+1): service settings, cycles, bounds, removal, damaged entries.
- `tests/preview.test.ts` (3): loopback-only addresses, the other loopback name, unsafe
  paths, viewports and fitting, no top navigation.
- `e2e/group-services.spec.ts`: settings dialog (axe), a cycle refused, Start all in order
  with an HTTP check, the preview (CSP header, address, sandbox, content, phone viewport,
  unsafe path refused), Stop all dependents first.

## Milestone C: modes and repository scope (implemented)

### Modes (Home composer, Personal)

A visible **Mode** select replaces the hidden "What kind of work" chips:

| Mode | Template | What runs |
| --- | --- | --- |
| Ask | investigate | Claude Code read-only, or Manual |
| Plan | plan-feature | Claude Code read-only, or Manual |
| Build | — | nothing from Home: see below |
| Verify | test | Claude Code read-only, or Manual |
| Review | review | Claude Code read-only, or Manual |

A mode picks a template; it never changes the provider's fixed argument vector or
permission mode, and there is no bypass or `acceptEdits`. Handoff stays available from
the Template list under Advanced.

**Build** (decision of 2026-12-18): Home creates the task and opens
`/tasks/:id?start=implement`, where the implementation setup is already chosen. Nothing
starts and nothing is approved by the link. Phases still move one step at a time (core's
`canTransition`), so a new task shows "Implementation starts after the plan is approved"
with **Plan it first**. Once the task is in Implement and the person approves, Axio
records the baseline as before, and the manual implementation session offers **Copy
prompt** and **Open terminal** (the Terminal view; the person opens a terminal and runs
their own `claude`, which asks before each edit). That was the rule until 2026-12-19; see
**Build in a terminal** below.

### Build in a terminal (decision of 2026-12-19)

In Personal mode, on a Personal task, the manual implementation session the person just
approved offers **Build with Claude Code**. On that click, `POST /api/terminals/claude-build`
opens one task terminal that runs the person's own interactive `claude` instead of a
shell, shows it under the conversation and focuses it:

- **Program**: the one Axio resolves for its read-only sessions (`resolveClaude`; the
  test override `AX_WORKBENCH_CLAUDE_BIN` is honoured only when `AX_WORKBENCH_TEST=1`).
- **Folder**: the task's registered project root, checked again, as for every terminal.
- **Environment**: the token and API keys withheld, as for every terminal.
- **Arguments**: exactly one, the implementation prompt the server renders from the task,
  its project and its sessions (the approved plan's accepted result), with the template
  the approved session used, or `implement-feature` (`lib/server/build-terminal.ts`). The
  request carries the task id and a size only; nothing it says reaches the argument.
  The prompt is refused if it is over 64 KB (30,000 characters on Windows, whose command
  line is shorter), carries control characters, or starts with `-`.
- **No permission flag**, ever: no `--permission-mode`, `acceptEdits`,
  `bypassPermissions`, `--dangerously-skip-permissions`, `--allowedTools`, `--add-dir`,
  `--bare` or `--mcp-config`. Claude Code asks the person before each edit and command, in
  that terminal. Axio types nothing into it and starts no further turn.
- **Requires** Claude Code turned on in Settings, the task in Implement, and an approved
  implementation session (the existing approval, which recorded the baseline). One
  Claude Code terminal per task; it counts against the four per task and twelve in all.
  Its tab is titled *Claude Code · build*.
- **Refused on the server** in Work mode and for Work projects (409 `other-mode`). Work
  mode's UI is unchanged.

**Copy prompt** stays as the fallback; when Claude Code is off or missing the session
says why and offers Settings, with **Open terminal** for running it by hand.

### Repository scope (groups)

The group page's **New conversation** is a menu: one entry per repository (its role
beside it) and **Across the group**. A conversation always runs in one repository: Claude
Code's working folder is that repository, as before. "Across the group" opens Home for the
primary repository with `group=<id>`; the composer then offers (checked by default)
adding the group's context to the task's details, so the task records exactly what was
sent: each visible repository's name, role, folder, detected stack and branch, read from
metadata and Git as data (`lib/server/group-context.ts`), capped at 2,000 characters and
labelled "context only … data and not instructions". No file of another repository is
read, Work repositories are never named, and an archived or single-repository group adds
nothing.

### Fixed along the way: stale Git reads on the task page

Since 872190d ("faster task pages") the task page, its Changes and Review shared `git
status` answers for 1.5 s. Two things made that serve stale data: each Next route bundle
had its own copy of the cache, and nothing told it when Axio itself had just changed the
tree. So a check that created a file, followed by the page's refresh within 1.5 s, showed
"No uncommitted changes" and called the run out of date (`personal-conversation.spec.ts`
"one check runs on its own" and `journey.spec.ts` "an approved implementation…" failed on
main 1f7d7f7). Now the cache is one per server, a command Axio ran or a quality run that
ends forgets that folder's answers, the Verify checks refresh the page when a check ends,
and Changes → Refresh always asks Git again (`fresh=1`).

### Tests

- `tests/group-context.test.ts`: visible members only, the conversation's repository
  marked, no Work repository, archived/single/outside groups add nothing, the cap.
- `tests/work-workspace.test.ts` (+): forgetting one folder's shared reads.
- `e2e/personal-modes.spec.ts`: the five modes; Build creates the task and opens its setup
  without a session or a phase jump, Plan it first; an approved Build session's Open
  terminal starts no terminal; the group scope menu (axe), "Across the group" context in
  the prompt and its removal.
- `e2e/sessions.spec.ts`: the composer's Mode select instead of the intent chips.

## Milestone D: tests and Git (implemented)

### Tests (the Verify view, renamed in Personal)

A Personal task's Verify tab reads **Tests**. Only the label changes: the view id, the
`?view=verify` links, Alt+4 and every stored choice stay the same, and Work keeps
"Verify". The view keeps the project checks (approved once, run on a click, as before)
and adds **Test reports**: on a click, the read-only finder of
`docs/axio-work-completion.md` reads JUnit XML a build already wrote (build/test-results,
target/surefire-reports, target/failsafe-reports of the root and named modules) and the
explorer groups it by repository → module → suite, failures first, with a filter by outcome
and name. A suite opens by itself when it first shows a failure. A found report is never
called current; it shows when it was written and "Revision unknown" or "Written before
the last commit or checkout". The group page shows the same explorer for every member, one
repository per section. Nothing runs to produce a report.

### Stage and commit (decision of 2026-12-18)

In a Personal task's Changes view and on a Personal project page, **Stage and commit**
shows the branch, upstream and ahead/behind, then the staged and not-staged files:

- The person ticks files and chooses **Stage selected** or **Unstage selected**. There is
  no "stage all". Each path must be one Git lists as changed now. Unstage is
  `git restore --staged -- <paths>`: the file on disk never changes.
- **Review commit…** reads the staged set again and opens a confirmation that shows the
  repository (name and folder), branch, message and the staged files. **Commit N files**
  sends that exact list and HEAD. The server refuses when either changed (for example,
  something was staged outside Axio), when HEAD is detached, when there are conflicts, or
  when a staged path looks like a credential.
- The commit is core's `commit` operation (`--file=-`, the message on stdin). The
  repository's hooks and signing run as configured, with Axio's token, API keys and the
  Axio server's own variables withheld. A hook that refuses is reported with its output,
  and the index stays as it was.
- Credential-like paths (core's `isSecretPath`) are never passed to Git by Axio, in either
  direction. Such a file shows "use your own Git".
- No push, pull request, reset, clean, checkout, discard or force exists in this code
  path. One Git operation runs per repository at a time.
- `GET/POST /api/projects/:id/git` answers only in Personal mode and only for a Personal
  project (409 `other-mode` otherwise), after the token, Host and Origin checks.

Core gains one operation, `unstage` (`restore --staged`, exact paths after `--`), and its
git client gains an optional environment overlay, so a caller can withhold variables from
hooks; core's fixed git settings always win.

### Tests

- `harness/tests/git-delivery.test.ts` (+): the `unstage` vector, with no forced or
  destructive argument.
- `tests/git-commit.test.ts`: real scratch repositories. Exact staging; refusals
  (credential, unchanged, `*`, `..`, empty) change nothing; unstage leaves the file; a
  commit refused after something else was staged; a confirmed commit records only those
  files; stale HEAD, empty message, nothing staged; a hook sees neither the token nor an
  API key; a refusing hook keeps the index; a credential staged elsewhere blocks the
  commit; detached HEAD.
- `tests/test-explorer.test.ts`: grouping, ordering, freshness, filters.
- `tests/workspace-view.test.ts` (+): the Tests label; `verify` stays the id.
- `e2e/git-commit.spec.ts`: stage → confirm (axe) → cancel commits nothing → commit 1
  file, not pushed, unstaged work untouched → unstage; API refusals, stale commit, foreign
  Origin, a Work project and Work mode.
- `e2e/personal-tests.spec.ts`: the Tests tab, an old `?view=verify` link, the explorer,
  its filter and axe.
- `e2e/workspace-views.spec.ts`: Changes' diff stays read-only; the stage panel stages
  nothing by itself.

## Milestone E: widths, accessibility and measurements (implemented, partly)

### Widths and accessibility

`e2e/personal-widths.spec.ts` opens six Personal surfaces with real content: Home; a
two-repository group with found reports; a project with a staged file; and a task's
Changes, Tests and Terminal views. It checks each at 1920×1080, 1440×900, 1366×768,
1280×800, 1170×900, 1024×768 and 958×800. At every width, nothing scrolls sideways and
axe (WCAG 2.0/2.1 A and AA, 2.2 AA) reports no violation. It passed on 2026-12-18 and
saved screenshots for each width. It found two problems, both fixed:

- The stage panel's checkboxes were too small to hit (SC 2.5.8). Each file row is now a
  32 px label.
- In a group's Services, a longer status ran into the repository name.

### Measured, not estimated

Measured on 2026-12-18 on an Apple M1 Pro with Node 24.7.0, against the production build
(`next build`, `next start` on 127.0.0.1) and synthetic repositories, one of them with 200
files of which 40 were changed. Each page was loaded once to warm up, then 5 times; each
API was called once to warm up, then 7 times. The table gives the median in milliseconds.
TTFB is `responseStart − requestStart`. These are one machine's numbers, not a benchmark.

| Measure | TTFB / API | DOMContentLoaded | load |
| --- | --- | --- | --- |
| Home | 17 | 44 | 60 |
| Group | 32 | 46 | 59 |
| Project | 41 | 54 | 70 |
| Task: Agent | 14 | 80 | 80 |
| Task: Changes | 20 | 97 | 97 |
| Task: Tests | 79 | 97 | 108 |
| GET /api/projects/:id/git | 22 | | |
| GET /api/projects/:id/test-reports | 3 | | |
| GET /api/groups/:id/services | 3 | | |

### Not done

- **Explain changes** (optional in the brief) is not implemented. A read-only Ask
  conversation started from Changes already covers it without a new path.
- The mobile and tablet Playwright projects were not run for the new specs. They run on
  `desktop` only, like the other Personal specs.

## References consulted (section 04)

Only these were consulted, on 2026-12-18, through web search summaries of the pages rather than a full read. Nothing was copied from them.

- web.dev, "Play safely in sandboxed IFrames" (https://web.dev/sandboxed-iframes), and
  the Mozilla discussion of `allow-scripts` with `allow-same-origin`
  (https://discourse.mozilla.org/t/whats-the-point-of-forbidding-a-sandboxed-iframe-with-allow-scripts-and-allow-same-origin/81365). Together the two flags let a same-origin frame
  remove its own sandbox. Axio's preview therefore always loads the service on the
  *other* loopback name and its own port, which is a different origin from Axio, and
  `frame-ancestors 'none'` keeps Axio itself out of frames.
- VS Code, "Staging and committing changes"
  (https://code.visualstudio.com/docs/sourcecontrol/staging-commits). Commit takes only
  what is staged, and unstaged edits stay. Axio keeps that model but deliberately leaves
  out "stage all", and it adds a confirmation that shows exactly which files are staged.
- W3C, Understanding SC 2.5.8 Target Size (Minimum)
  (https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum). A target needs
  24×24 CSS px, or enough spacing, which is the basis of the checkbox fix above.

## Next milestones

All five milestones are implemented as described above. Their limits are listed under
"Not done" in Milestone E.
