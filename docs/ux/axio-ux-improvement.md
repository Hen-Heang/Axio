# Axio — UX simplification and Add project

Status: **Implemented**, uncommitted, on `feature/axio-ux-simplification` (2026-12-17).
Builds on the earlier everyday-UX pass ([axio-everyday-ux.md](../axio-everyday-ux.md)),
which is on `main` as PR #55.

## Research

External product research (Claude Code, Codex, VS Code, Cursor, Warp, GitHub Desktop,
Linear) was **not** repeated for this pass: no browsing was done. The patterns used are
the ones established in the earlier pass and common to those tools — one primary action
per context, an add button beside a list's heading, a per-item overflow menu, a command
palette that reaches every command, modal dialogs that keep the work underneath. Agent
Cockpit and RexDesk were not consulted.

## Problems checked against the code

| # | Reported problem | Found | Now |
| --- | --- | --- | --- |
| 1 | Adding a project is hard to discover | Only on `/projects`, behind a *Register project* disclosure | **+** beside PROJECTS, Home's picker, empty states, palette, Projects page |
| 2 | Projects heading looks like a label | A plain uppercase link | Still a link to Manage projects, now underlined on hover, with the **+** beside it |
| 3 | Four steps to add | Projects → Register project → path → Add project | One click opens the dialog anywhere; Browse or paste → Add project |
| 4 | Home cannot add a project | True | Picker's **+ Add project…**; empty Home's **Add project** button |
| 5 | Register vs Add | Both used | "Add project" everywhere a person acts; the server message says "already added" |
| 6 | Too much instruction on Home | Already reduced in the earlier pass; the placeholder still explained the title rule | Visible question "What are you working on?" and a one-line placeholder |
| 7 | New session and Home are the same | Both opened `/` | New session (sidebar, Alt+N, palette) focuses the composer; on Home it only focuses, keeping the draft |
| 8 | Workspace, Tasks, Projects, History | Four entries | **Home, Terminal**, the project tree, then History and Settings. Tasks stays at `/tasks` (Home's *View all*, Search) |
| 9 | Long terminal shortcut text | A paragraph under the task terminal and a status-bar line | A **keyboard** button that lists the keys; one short safety line stays visible |
| 10 | Claude Code output hierarchy | Already grouped in the earlier pass | Replies sit under a left rule labelled **Claude Code**; each turn shows its elapsed time (ticking while it runs) |
| 11 | Focus returns to body after Settings | Possible when the opener had gone (mobile sheet, closed menu) | Falls back to the visible Settings link, else the page; never the bare body |
| 12 | Duplicate New terminal in empty states | The empty Terminal said "or use New terminal in the tab strip" under its own New terminal | The duplicate hint is gone |
| 13 | Project / Task / Session unclear | The tree already nests them; the breadcrumb already reads Projects › project › task | Unchanged structure; the new menu and Add project make the project level actionable |

## Navigation now

```
Axio
[+ New session  Alt+N]
[Search          ⌘K ]
Home
Terminal                    (was Workspace; Ctrl+` from any screen but a task page)
PROJECTS                [+] (Add project)
  ▾ project            …   (New session · Copy path · Open project)
      task                  status
        session / terminal  status
  ▸ project            …
Recently stopped (collapsed)
──────────
History
Settings
```

## Workflows

- **Add a project** (anywhere): **+** → **Browse…** to the folder and **Choose this
  folder**, or paste the path (quotes from Windows'
  *Copy as path* are accepted) → the name fills from the folder → **Add project**. The
  dialog closes, "Added *name*" appears for four seconds, the sidebar lists it without a
  reload, and it becomes Home's chosen project. The page underneath is not touched.
- **Start work**: New session / Alt+N → type → choose project and assistant (both
  remembered per browser) → Start. Advanced options are unchanged.
- **Resume**: Home's *Continue working* row, or the project tree, one click.

## Decisions

- **One dialog, one route.** Every entry point calls `openAddProject()`; the dialog posts
  to the existing `POST /api/projects`, so validation (absolute local directory, no
  network share or drive root, not Axio's data folder, no duplicate) is unchanged and
  still server-side. `lib/add-project.ts` only trims quotes and suggests a name.
- **Browse is Axio's own folder browser, not the OS picker** (added at the person's
  request, 2026-12-17). A browser cannot give a page a folder's absolute path, and a native
  picker would mean the server running a program (PowerShell's folder dialog), which
  AGENTS.md rules out. Instead `GET /api/folders` lists folder names inside one folder
  (home and drives first), marks Git repositories, and leaves out files, hidden and system
  folders, links, junctions and network shares; `lib/server/folders.ts`, tested in
  `tests/folders.test.ts`. AGENTS.md records the decision.
- **No Rename or Remove project.** The store has neither. Remove would orphan tasks that
  reference the project, so it needs a decision about those records first. The menu
  offers only what exists: New session, Copy path, Open project.
- **Tasks left the sidebar** but not the app: `/tasks` is reached from Home's *View all*,
  Search (*Go to Tasks*), and every task is in the tree under its project.
- **Last project and assistant** are per-browser preferences read through the existing
  preference store, so the server render and the first client render agree.
- **Shortcuts.** Alt+N (New session) and Ctrl+` (Terminal, outside a task page, where the
  task's own panel keeps Ctrl+`) are ignored while a terminal has focus. Ctrl+Enter
  already starts from the composer. Both are listed in Settings → Shortcuts.
- **Focus trap.** Native modal dialogs leave Tab free to reach the browser's own
  controls; the Add project and Settings dialogs now wrap Tab and Shift+Tab inside
  (`lib/client/focus-trap.ts`).

## Not done

- External UX research (see above); syntax highlighting (still a dependency decision);
  Rename/Remove project; a Projects chip row on Home (the picker covers it); compact
  sidebar density setting; Pretendard / Noto Sans KR / Khmer fonts (no external font
  requests were added).

## Testing

Run on Windows 11, Chromium, fake shell and fake Claude fixtures, isolated data homes.
No real project, terminal or AI provider was touched; no paid request was made.

- `npm run typecheck`, `npm run lint`, `npm test` (root): pass. Unit tests: core 357,
  cli 62, reference 33, workbench 197 (3 skipped on Windows), showcase 14; 0 failed.
- Workbench Playwright, all six widths: **139 passed, 2 failed** in 19.2 min. Both
  passed when rerun alone: the task-terminal Ctrl+` test (3/3; it had failed before any
  shortcut, on a blank fake-shell screen, as seen in earlier runs) and the engineering
  accessibility sweep at 1280 px dark (30 s alone; it reached its 60 s limit in the full
  run, where the shared store holds about 150 projects).
- New `e2e/add-project.spec.ts` (desktop): sidebar + in one click, Tab stays inside,
  Escape returns focus; invalid and empty paths refused inline with nothing added;
  Home's picker adds, selects and keeps the draft, the sidebar updates, a duplicate is
  refused; the palette opens Add project; Alt+N opens a focused composer.
- Scenario run at 1920×1080, 1440×900, 1366×768, 1024×768, 958×800 and 768×1024
  (screenshots in the session scratchpad): no horizontal overflow on Home, Projects,
  Terminal or a task at any size; Start and the Add project dialog fully in view at
  every size; a project added from an empty Home is selected; a manual session starts;
  two terminals keep running through Settings and a reload; Settings returns focus to
  where it was opened.
