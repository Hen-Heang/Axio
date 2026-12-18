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

## Milestones B–D

Planned, not built yet: inline issue management in the Task drawer (B); jump to latest
and grouped activity refinements in the conversation (B); a Verify fallback that
suggests checks from Gradle, Maven, npm, pnpm or yarn files without running them, with
the person's approval stored outside the repository (C — needs the person's decision,
as it is a new record capability); terminal search and status (C); Settings sections
for Personal mode (C); profiling and the full regression run (D).
