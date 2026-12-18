# Axio design system

Status: **Implemented** (V2.2, 2026-12-17) for the shell, My TRDs, History, Settings,
the Terminal toolbar and Personal Home. The TRD page, Verify and the task workspace
were redesigned in parallel by the V2 TRD-first workspace work. Those screens already
use these primitives, but they are documented in [the Work mode notes](axio-we-adp-work-mode.md).

Axio is a quiet, dense-but-calm developer workspace. These rules keep it that way.

## Where things live

| Layer | File | Scope |
| --- | --- | --- |
| Shared theme | `packages/reference/src/styles/theme.css` | Axio **and** the static showcase. Not changed by V2.2. |
| Axio tokens | `apps/workbench/app/globals.css` | Axio only: the showcase never imports it. |
| Page primitives | `apps/workbench/components/page.tsx` | `PageHeader`, `PageBody`, `PageTitle`, `Section`, `Toolbar`, `EmptyState`, `ErrorState`, `LoadingState`, `StatusIndicator` |
| Controls | `apps/workbench/components/fields.tsx`, `icon-button.tsx`, `dialog.tsx`, `copy-button.tsx` | inputs, `IconButton` (always named, always a tooltip), `MoreMenu`, modal `Dialog` |
| Radix primitives | `packages/reference/src/components/ui/{button,sheet,dropdown-menu,popover,tooltip}.tsx` | shadcn/ui style on the already-installed `radix-ui`; no new dependency |

## Colour tokens

Named surface tokens are mapped onto the shadcn names, so `bg-background`, `bg-muted`,
`border` and `text-muted-foreground` all use them.

| Token | Dark | Light | Used for |
| --- | --- | --- | --- |
| `--app-background` | `#101113` | `#ffffff` | page |
| `--sidebar-background` | `#141517` | `#f7f7f8` | sidebar |
| `--surface` | `#191b1f` | `#ffffff` | cards, popovers |
| `--surface-hover` | `#22252a` | `#f1f1f3` | hover, `bg-muted` |
| `--surface-selected` | `#292d35` | `#e9e9ee` | selected nav row |
| `--border-subtle` | `#2a2d32` | `#e6e6ea` | dividers |
| `--text-primary` | `#ecedef` | `#18181b` | text |
| `--text-secondary` | `#a1a7b0` | `#5b5b66` | secondary text |
| `--accent-color` | `#818cf8` | `#4f46e5` | the one accent: focus, current item, primary action |
| `--success-color` | `#4ade80` | `#166534` | passed, ready |
| `--warning-color` | `#fbbf24` | `#8a5300` | blocked, needs attention |
| `--danger-color` | `#f87171` | `#c42b2b` | failed, errors |

Measured contrast (WCAG 2.2, computed from the hex values): every text colour above
meets **4.5:1** on every surface above, in both themes. Weakest pairs: dark danger on
selected 4.99, dark accent on selected 4.63, light success on selected 5.89 (light success was darkened from
`#15803d` for this). Session status marks keep their own `--status-*` colours, held to
3:1 as graphics.

Motion: `--motion-fast` 150 ms with `--ease-out`, for state changes only; reduced
motion turns every transition off.

Rules: one accent. Semantic colours only for states. Low contrast is never how
something is made quiet; spacing and weight are.

## Type, spacing, sizes

| Utility | Size | Use |
| --- | --- | --- |
| `text-page-title` | 20/600 | one per screen |
| `text-section-title` | 15/600 | section headings, the header bar title |
| body (default) | 14/400 | |
| `text-body-sm` | 13 | secondary lines |
| `text-meta` | 12 | metadata, the minimum size |
| `text-ko` | | `word-break: keep-all` for Korean titles |
| `text-read` | 14 / 1.7 | requirement and criterion prose: taller line for Hangul, `keep-all`, tabular numbers |
| `measure` | 80ch | caps a reading column, so long lines stay scannable on wide windows |

Spacing follows 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48. Size tokens are Tailwind
spacing keys: `w-sidebar` 248 (collapsed rail 48), `h-header` 52, `h-nav` 34, `h-control` 34,
`h-control-compact` 30, `h-input` 36. The shared `Button` keeps its showcase scale;
in Axio, CSS sets `default` to 34 px and `sm` to 30 px.

Reading rules (learned from RexDesk's dense, quiet workspace, patterns only):
hierarchy comes from weight and ink/muted colour before size; mono only for IDs,
branches and machine text; long prose capped at 80ch; amber means "waits on you" and
nothing else, so a review that only waits on WE-ADP is neutral grey; long lists show
one line per item and reveal detail on request (criteria show *Expected*; Given and
How to verify behind "Show conditions and checks"; review items WE-ADP has not judged
fold into one line).

Fonts are local only: Inter (then Segoe UI and platform faces), Pretendard or Noto Sans
KR or Malgun Gothic for Korean, Noto Sans Khmer for Khmer, and JetBrains Mono for code.

## Layout

- `PageHeader title` makes the 52 px bar the screen's heading, so a top-level screen
  names itself once. The breadcrumb form is for nested screens.
- `PageBody width`: `full` (tables, aligned with the header, no cap), `wide` (lists
  up to 72 rem, aligned left), `reading` (prose and forms up to 48 rem, centred). There
  is no universal max-width.
- Tables hide secondary columns progressively. What a hidden column held moves into the
  title's second line, so nothing is lost.

## Components and patterns

- **Status**: `StatusIndicator` is a dot plus a word. Colour never carries a state alone.
  Verify uses a distinct icon shape per state.
- **Buttons**: one primary per section. `variant="outline"` is secondary, `ghost` is
  tertiary, `destructive` is danger. Icon-only actions use `IconButton`, which always has
  an `aria-label` and a tooltip.
- **More menus**: secondary and rare actions (`MoreMenu`). The menu role, arrow keys and
  focus return come from Radix.
- **Popovers**: for technical detail on demand, such as the connection details on My TRDs.
- **Dialogs**: native `<dialog>` with `showModal()`. Inert page behind, Tab trapped,
  Escape closes, focus returns to the opener (`Dialog`, Settings, Import).
- **Empty / error / loading**: `EmptyState` (tinted, no dashed box), `ErrorState`
  (`role="alert"`, never hidden), `LoadingState` (`role="status"`).
- **Lists**: quiet dividers (`divide-border/60`) instead of boxed tables, plus hover
  backgrounds and no vertical borders.
- **Motion**: subtle, and switched off under `prefers-reduced-motion` (globals.css).

## Task workspace (V2.3, conversation first)

Opening or resuming a task (`/tasks/[id]`) shows one full-height workspace. The page
itself never scrolls; each region scrolls on its own.

- **Header** (`workspace-header.tsx`), two lines. The first is *project / TRD ID / branch*.
  A branch that needs attention (the base branch, another task's branch, or a different
  branch) is an amber chip, and its popover explains why. The second line is the title,
  without the TRD number repeated, then the source status and *n/m verified*. On the right
  are the views, the terminal dock toggle, Details, and **More**: Open TRD page, Open in
  WE-ADP, Copy TRD ID, Copy branch name, Refresh requirements, Requirement, View workflow.
- **Views** (`?view=`): Agent (default), Terminal, Changes, Verify. Alt+1–4 switch views.
  Old links still work: `code` opens Changes and `review` opens Verify. Agent stays
  mounted, so drafts and a running stream survive a view change.
- **Details drawer** (`task-inspector.tsx`, id `task-details`): Overview, Review and Context.
  From 1280 px it sits beside the view, resizable from 300 to 560 px, and its open state
  and width are remembered. Below 1280 px it is an overlay, closed by default, that Escape
  closes. Context holds the lifecycle (*step n of 12*), the one friendly next action
  (*Load task context*, *Start investigating*…) and the copy-only AI actions.
- **Agent** (`session-workspace.tsx`): a toolbar (assistant · mode · activity, session
  picker, New session, More), the conversation in a 880 px reading column with *Jump to
  latest*, and a sticky composer. An empty task asks *How would you like to work on this
  task?* and offers Understand, Plan, Implement and Verify. Each one attaches a procedure
  as a removable context chip, and *Preview what is sent* shows the exact text. Implement
  is offered only in the implement phase and still needs the approval checkbox. Drafts are
  kept per session. *Generate summary* (formerly *Produce result*) is in More.
- **Activity words**: Running (blue), Waiting for your reply (amber), Response ready
  (green), Last turn failed (red), Stopped (grey), Reconnecting…. They come from the
  session record only; progress is never estimated.
- **Terminal** (`terminal-panel.tsx`): one container shown either as the Terminal view or
  docked under the conversation (Ctrl+\`). Moving between the two never restarts a shell.
  An empty panel has a single *New terminal*. With a terminal open, the toolbar has tabs,
  New terminal, Side by side, Maximize and More. The footer shows the folder, the branch
  and the state.
- **Source labels** (`lib/work/view.ts`): *WE-ADP*, *Demo data*, *Manual task*. A manual
  import shows no official status and is never attributed to WE-ADP, in the page or in
  the AI context.
- **Sidebar**: a task titled with a TRD number shows two lines, the title and then
  *TRD-ID · state*, with the full title as a tooltip.

## Connection status wording

`connectionSummary()` (components/work/connection-status.tsx) gives one sentence, never
two that contradict: *Connected · Synced 2 min ago*, *Demo data · Synced …*,
*Offline · Showing cached data*, *Connection failed*, *Needs authorization*,
*Connecting…*, *Never synced*, *Never connected*. An idle relay with cached data reads
*Synced …*, because Axio starts the relay only on Refresh or Test.
