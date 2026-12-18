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
  client in a task terminal, where its own permission prompts apply. Axio's own Claude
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

## Next milestones

C (AI permissions and scope), D (tests and Git), E (polish) are specified in the
milestone brief and are **not implemented yet**; this page is updated as each one lands.
