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

## Next milestones

B (run and preview), C (AI permissions and scope), D (tests and Git), E (polish) are
specified in the milestone brief and are **not implemented yet**; this page is updated as
each one lands.
