# Axio quiet workspace (2026-12-18)

A redesign pass to make Axio calm, fast and easy to read for a full working day, done
in milestones on one branch. It changes how Axio looks and moves, never what it is
allowed to do: the security model, Work and Personal separation, WE-ADP read-only
access, provider rules, terminal lifecycle and verification evidence are unchanged.

Research: [axio-ux-research.md](axio-ux-research.md) (public pages and official docs,
with URLs; two pages were unavailable and are listed there). Tokens and type:
[axio-design-system.md](axio-design-system.md).

## Audit of the implementation before this pass

Measured with `e2e/workspace-audit.spec.ts` (synthetic data, eight window sizes from
1920×1080 to 958×800) and by reading the components.

Already in place, kept: the conversation-first task page with Agent, Changes, Verify
and Terminal views; a docked or full terminal that keeps its shells; a resizable
task drawer; the command palette (Ctrl+K / ⌘K); the Settings dialog; IME-safe
composers; reduced motion; the task page never grows past the window and the composer
stays visible at all eight sizes (no failures in the audit run).

Problems found:

| Area | Problem |
| --- | --- |
| TRD page | Two blue primary buttons at once (Connect repository and Find repository). |
| My TRDs | A list that starts empty and then loads stayed on the Completed filter. |
| My TRDs | No quick look at a requirement without leaving the list; search and filter were lost on return. |
| My TRDs | Work already in progress was only findable by scanning the table. |
| Palette | TRDs were not searchable; switching Work and Personal needed the mouse. |
| Sidebar | Terminal sat with the main destinations although it is a tool reached from a task. |
| Composer | "Ask anything about this project" while the conversation is about one task. |
| Verify | A project without `.ax/project.yaml` shows only "Unavailable" (planned, Milestone C). |
| Task drawer | Issues are managed on the TRD page, away from the workspace (planned, Milestone B). |
| Terminal | Output cannot be grouped by command: no shell integration marks (see research). |

## Milestone A — tokens, sidebar, My TRDs, workspace layout

Implemented:

- **Tokens.** The dark palette from the brief, every text colour checked at 4.5:1 or
  more on every surface (weakest 4.63). Sidebar 248 px, collapsed rail 48 px. A motion
  token (150 ms). Geist is used when installed, then Inter and the platform face;
  Korean falls back to Pretendard, Noto Sans KR or Malgun Gothic. Local fonts only.
- **Sidebar.** A *Workspace* group (Home or My TRDs, Running), then Projects; Terminal
  moved to the bottom beside History and Settings, still one click away and in the
  palette (Open Terminal, Ctrl+`).
- **My TRDs.** *Continue working* lists up to three open TRDs that already have a
  workspace, each with its progress, due date, next action and a Continue button.
  Space on a focused title opens a quick look (requirement and one line per criterion,
  from Axio's local record; nothing is fetched from WE-ADP); Enter opens; Escape closes
  and returns focus. Search, filter and sort are kept for the browser tab. The default
  filter follows the list until the person picks one.
- **Palette.** TRDs are searchable by ID or title in Work mode (a TRD with a workspace
  resumes it, its requirements one entry below); *Switch to Work / Personal*. TRDs come
  from local records only, and Personal mode lists none.
- **One primary action** on the TRD page: the repository panel's buttons are secondary.
- **Composer**: "Ask about this task…".

## Milestone B — task drawer and conversation

Implemented:

- **Issues in the drawer.** The Task tab holds the same issue editor as the TRD page:
  Suggest issues, review and edit the groups, Confirm, Work on this, Next issue and
  issue progress, without leaving the workspace. Every criterion stays assigned; issue
  progress is kept apart from verified criteria. It opens by itself while no issue is
  chosen and folds away once one is.

Already in place before this pass, kept: Jump to latest, Find in conversation, copy
buttons on code blocks and replies, grouped tool activity that folds when the turn
ends, the IME-safe composer and the drafts kept per task.

## Milestone C — verification, terminals, settings

Implemented:

- **Verify without a declaration.** When a project has no `.ax/project.yaml` (company
  repositories usually do not), Verify lists the project's own test, build and lint
  commands, read from Gradle (wrapper and multi-module), Maven, npm, pnpm and yarn
  files as data, each with where it came from. Nothing runs from there and no file is
  added to the repository: Project actions runs a command after the person approves it
  once, and that approval is kept in Axio's data home. Such a run is not verification
  evidence; criteria are still verified only from recorded evidence or an imported
  JUnit report.
- **Find in terminal output.** Ctrl+Shift+F in a focused terminal, or *Find in output*
  in its tab menu, opens a find bar over that terminal: plain, case-insensitive text,
  "n of m", Enter and Shift+Enter to step, Escape to close and return the keyboard to
  the terminal. Only that shortcut is taken from the shell; every other key still
  reaches it. Matching is a pure function (`lib/terminal-search.ts`) with unit tests.
- **Clear screen.** In the tab menu, labelled "this view": it clears what this view
  draws. Nothing is sent to the shell, and the output Axio keeps for redrawing is
  unchanged, so reopening the terminal shows it again. The e2e test checks that neither
  Find nor Clear sends text to the shell (focus reports the terminal emits whenever
  focus moves are the only input seen).
- **Connections in Work mode only.** Settings → Connections holds the company WE-ADP
  source, so Personal mode no longer lists it; a deep link to it opens General.
- **Fixed:** with a long project tree, the sidebar's screen-reader-only labels were
  positioned against the page rather than the scrolling list, and made the page taller
  than the window at 1366×768, 1280×800 and 1024×768. The audit test now names the
  element when a page is taller than the window.
- The TRD quick look says plainly when a requirement has not been loaded yet, instead
  of showing an empty dialog.

Not done in C: the tab already shows whether a terminal is running or stopped (its dot
and its name), and the exit code is written as the terminal's last line, so the exit code
was not also added to the tab; a separate "Privacy and security" Settings section
was not added, because every setting it would hold already lives in Connections or
AI Providers.

## Milestone D — performance and regression

Measured on 2026-12-18 on this Windows 11 computer (about 1.3 GB of memory free), with
`next build --webpack` production builds of `main` (8fe3053) and this branch (3c45bf1),
each started by `next start` with a fresh synthetic data home: one Personal project, a
task whose manual conversation holds one long reply (400 paragraphs, 40 code blocks
and a 50-row table) and the Work Demo source. Headless Chromium at 1440×900. Each
navigation waits for the network to go quiet, so the numbers include the page's own
data requests. Medians of 7 per run; three runs of `main` and two of the branch,
alternated. Script: kept outside the repository (the scratchpad), not committed.

| Measure | main (3 runs) | branch (2 runs) |
| --- | --- | --- |
| Server ready after start | 679–731 ms | 662–674 ms |
| First (cold) task page with the long conversation | 768–825 ms | 777–787 ms |
| Task page, warm | 681–721 ms | 684–702 ms |
| Agent → Verify → Agent, both views shown | 159–173 ms | 156–172 ms |
| Command palette open with results | 11 ms | 11–12 ms |
| Home, warm | 615–625 ms | 627–628 ms |
| My TRDs (Work, Demo), warm | 619–641 ms | 630–634 ms |
| JS heap after 5 s idle on the task page | 14–22 MB | 14 MB |
| Elements on the task page | 1,367 | 1,368–1,369 |

Reading: the branch is neither faster nor slower within the noise of this machine. The
design pass added no measurable cost. No optimisation was made in D, because nothing
measured stood out; the largest share of each navigation is the server render and
data requests, not the client. Not measured: a real WE-ADP relay (company data is not
used in tests), a cold start after a reboot, and the desktop shell.

## Not done yet

- Grouping terminal output by command: not possible honestly without shell integration
  marks, and adding them would mean typing into the person's shell, which Axio does not
  do. Needs the person's decision.
