# Axio UI audit (V2.2)

Date: 2026-12-17. Method: the working tree of `feature/axio-v2-trd-workspace`
(uncommitted changes included), run with `next dev` against a scratch data home with
**synthetic data only**: the Demo source, `DEMO-000000-00x` TRDs, and the fake Claude and
shell from `tests/fixtures`. No WE-ADP server was contacted and no paid AI session
was started. Screenshots were kept outside the repository.

Scope note: the V2 TRD-first workspace redesign ran **at the same time** in another
session on the same tree. By agreement, that session owns the TRD page, Verify (it built
on the checklist started here), Review, Summary, AI context, the task workspace (Agent
view) and `e2e/work.spec.ts`. This document covers the rest and says where the two meet.

## Problems found (baseline)

| Area | Problem |
| --- | --- |
| Whole app | Tokens came only from the theme shared with the showcase. Dark surfaces were close in value, borders did the grouping, and buttons and inputs were 32 px. |
| Layout | Every page used its own `max-w-*`. My TRDs was capped at 72 rem (about 1104 px) on a 1920 px screen while Korean titles were cut off. |
| Headers | Top-level pages showed their name twice: the 52 px bar ("My TRDs") and an H1 below it. |
| My TRDs | Five controls in the toolbar (search, sort, Import, Refresh primary, filters on a second row). Zero counts such as "Completed 0". Bordered status badges. "Not started locally" repeated on every row. The sync line could say "Last synced 13:09 · Not connected yet". |
| TRD page | A full-width Connect repository form was always open when unmapped, above the requirement. The action buttons sat apart from the title. *(Now owned by the TRD redesign.)* |
| Verify | A 6-column table with a Record button on every row, plus Given/Expected labels in every cell. *(Rewritten here as a checklist; now owned by the TRD redesign.)* |
| Agent view | A seven-step lifecycle, a large Next step card, the requirement and checks were all above the conversation. *(TRD redesign.)* |
| Terminal | The task picker said **"No projects yet" while a project existed** (it fell back to that text whenever no task was chosen). Five layout buttons always visible. |
| Sidebar | The project filter was always shown, even with one project. Metadata at 11 px. Idle rows at 85 % opacity. |
| Settings | Every group was a bordered box. Connections listed status, source, endpoint, cache, last sync and raw capability names at the same level. |
| History | A flat list of bordered cards. Template ids and lifecycle names were the main metadata. No grouping or filters. |

## What changed

- **Tokens and primitives**: see [axio-design-system.md](axio-design-system.md).
  `globals.css` (Axio only), `page.tsx`, `fields.tsx`, new `icon-button.tsx`,
  `dialog.tsx`, and reference `dropdown-menu` / `popover` / `tooltip`. The tooltip,
  dropdown and popover wrap the `radix-ui` package the reference already depended on;
  no new dependency.
- **Shell**: sidebar 228 px with 34 px rows. Quieter New session and mode switch.
  `TooltipProvider` at the root.
- **Sidebar tree**: filter only from 4 projects, 12 px minimum metadata, full-contrast
  idle rows.
- **My TRDs**: one header bar with "My TRDs", the connection status (popover with
  details), an icon Refresh, and More (Import manually, Connection settings). A toolbar
  with search, view tabs (counts only when non-zero) and sort. A full-width table:
  title two lines, `keep-all`, columns hidden progressively (Project and Local progress
  from 1280 px, Due from 1536 px, their content moved into the title's second line),
  dot status, dash for untouched work, up/down arrow keys between titles. The Active /
  Review / Completed semantics and "Show all N completed" are kept.
- **Connection status**: one combined sentence (`connectionSummary`).
- **Settings**: unboxed rows with dividers. Connections has a single WE-ADP summary
  (state · Read-only, Test connection, Configure), the endpoint behind Configure (open
  by itself when none is set), a disk-cache toggle, **Clear cached TRDs** (server route
  by the TRD redesign), Disconnect, and capability names under Details.
- **History**: header-as-title, Today / Yesterday / Previous 7 days / Older,
  project and assistant filters (links, so bookmarkable), and a dot status.
- **Terminal toolbar**: the picker bug fixed. Single and Side by side in the toolbar;
  Stacked, Main + side and Grid under More layouts (a chosen rare layout stays visible
  and pressed).
- **Personal Home**: reading width, quieter lists.

## Hidden or consolidated, nothing removed

| Function | Where it is now |
| --- | --- |
| Import a TRD (My TRDs) | More menu; still a button in the disconnected empty state |
| Refresh TRDs | Icon button with tooltip "Refresh TRDs" |
| Sync time, connection message, last error | Connection popover; errors also as an alert with Retry |
| Stacked / Main + side / Grid layouts | More layouts menu |
| MCP endpoint form | Settings → Connections → Configure |
| Read capabilities, last sync | Settings → Connections → Details |
| Sidebar filter | Appears from 4 projects, or while a filter is typed |

## Verification (what was actually run)

| Check | Result |
| --- | --- |
| `tsc --noEmit` (workbench) | passed after every change |
| `tsc --noEmit` (reference) | passed |
| ESLint on every file changed here | 0 errors |
| `tsx --test` boundary + presentation tests | 14 passed |
| reference package tests | 33 passed |
| Standalone Chromium script (synthetic data): My TRDs at 1920×855, 1440×900, 1366×768, 1170×900, 1024×768, 958×800, 768×1024 | no sideways scroll at any size |
| Same script: More menu opens, Escape returns focus to its trigger; tooltip on keyboard focus; Settings closes back to the Settings link | passed |
| Contrast of every token text/surface pair, both themes (computed) | all ≥ 4.5:1 after darkening light success |
| Full `npm run check`, production build, full Playwright suite | **not run by this session.** The TRD redesign session ran build + e2e on port 4318 to avoid two builds racing on `.next`; see its report. An axe failure it found (sidebar row contrast) is fixed. |

## Remaining problems

- The task workspace (Agent view), Verify, TRD page and the Work e2e are the TRD
  redesign's. Check them against this system once both land.
- Home composer, Projects, Tasks and Prompts pages still use their own widths and some
  bordered cards. They pick up the tokens but were not restyled.
- Many older components still use raw `amber-*` / `emerald-*` / `sky-*` classes instead
  of `text-warning` / `text-success` tokens.
- Search (⌘K palette) was not changed. Its TRD-number and document search across
  modes needs its own pass.
- During the audit, extra fake-shell terminals ("Test shell 2", "Test shell 3") appeared
  on the scratch server, and a shared Playwright MCP tab navigated by itself. The code
  shows no automatic terminal start. The cause was not found.

## Recommended next

1. Replace the remaining raw palette classes with semantic tokens (mechanical; lint rule).
2. Apply `PageHeader title` + `PageBody width` to Projects, Tasks and Prompts.
3. Bottom terminal panel and right drawer on the task page, using `Dialog`/Sheet.
4. Command palette: group results by type and keep Work/Personal results apart.
5. An axe + responsive pass over every route in both themes as one Playwright spec.

## V2.3 — conversation-first task workspace (2026-12-17)

Same method: the working tree, `next dev`, the synthetic demo home (`DEMO-`/`TRD-000000-1xx`
records, fake Claude and fake shell). No WE-ADP server contacted, no paid AI session, no
official status changed. The layout is described in
[the design system](axio-design-system.md#task-workspace-v23-conversation-first).

Consolidated or removed: the seven-stage lifecycle bar and *Requirement (1 of 12)* (now one
line in Details → Context), the Next step card (one friendly action in Context), the TRD bar
(merged into the two-line header), *Code* and *Review* views (now *Changes* and *Verify*;
old links redirect), the duplicate *New terminal* buttons (one in each empty state),
*Produce result* (now *Generate summary* in the session's More menu), the *WE-ADP: Unknown*
label on manual tasks (now *Manual task*, never attributed to WE-ADP).
`phase-stepper.tsx` and `context-toggle.tsx` were deleted as unused. `work/trd-bar.tsx` is
unused but kept.

Verified: typecheck; eslint on `app components lib`; the unit suite (244 tests: 241 passed, 0 failed, 3 not run), including the new
`splitTaskTitle` test; scripted browser checks A–F on the demo at 1920×1080, 1920×855,
1440×900, 1366×768, 1170×900, 1024×768 and 958×800 (no page scroll, no sideways scroll,
composer in view, the drawer an overlay below 1280 px that closes on Escape, terminals
survive view changes and a reload, Work and Personal kept apart).

Not verified: the Playwright e2e suite. Several specs still name the old controls, and a
dev-server run was stopped after 7 of 94 tests because the machine ran out of memory. The
production build was not run, because the person's Axio on port 4317 serves from `.next`.

### V2.3 finishing pass (2026-12-17)

Production build (`next build`, then `next start` on 4318 with a scratch data home, the fake
Claude and the fake shell), Playwright with one worker. Synthetic data only; no paid AI
session, no WE-ADP call, no official status changed.

Bugs found and fixed while updating the specs:

- The Open buttons on the evidence and decision cards still targeted the removed side-panel
  tabs. They now open the Changes or Verify view and focus the section. The wording is now
  *Open Verify*.
- A Plan-phase task without a session showed no *Approve the plan* card: the decision cards
  now show beside the composer too, and *Set up the implementation session* chooses Implement.
- The reason Claude Code is unavailable was hidden once Manual was selected.
- Split view could open a session from the other mode (Work or Personal) through `?beside=`.
  Beside options and the beside pane are now limited to the current mode. When there is no
  room, a note says so and links to the session on its own.
- The terminal layout entries in the panel's More menu are menuitemradio with aria-checked.
- `scripts/launch.mjs` did not recognise a running Axio (the refusal text changed). Reported by
  the parallel session.

Results: unit 710 (707 passed, 0 failed, 3 skipped: POSIX-only node-pty permission tests);
e2e desktop 96/96, wide and laptop-1280 22/22, laptop, tablet and mobile 33/33.
`accessibility` *every engineering page (dark)* at 390 px failed once (axe target-size on
the documentation nav), then passed in two reruns, so it is flaky, not fixed.

Measured on an isolated production server (one run; Windows, one sample each, not averages):
startup 643–866 ms to the first answer; server tree 137 MB idle, 219 MB with a task page
open, 243 MB with 1 terminal, 515 MB with 4 (each is PowerShell plus OpenConsole), 176 MB
after closing them (no shell processes left); 205 MB after 80 view switches and 20 mode
switches, unchanged after the browser closed. The task page made no requests in 30 idle
seconds. Browser: listeners 387 → 400 after 80 view switches (+13, far fewer than one per switch; growth per round not measured), back to
387 after a reload. No orphaned node or shell processes after the server stopped.

## V2.6 — simplified business workflow and repository matching (2026-12-17)

Problems found:

- A TRD needed two manual refreshes (the list, then the TRD) before its criteria showed.
- Five tabs (Requirements, Review, Verify, Summary, AI context) with no hint of what to
  do next.
- Connecting a repository meant knowing which local folder a TRD belonged to; the form was
  shown in full by default.
- My TRDs did not show which TRDs still had no repository.
- After a requirement change, saving *Passed* again re-used the old evidence (a business
  logic bug, fixed in [verification](axio-verification.md)).

What changed:

- One contextual primary button on the TRD page (Connect / Confirm repository, Review
  requirements, Open / Resume workspace, Review feedback, Verify changes, Generate review
  summary). No new stepper.
- Four views: Overview, Workspace, Verify, Report. Old tab names still work in `?view=`;
  the last view per TRD is remembered in the browser.
- A compact repository panel with a suggestion and its reasons; the full form is one click
  away. Projects became repository management (Connected, Available, Needs attention,
  Discover). No new sidebar item.
- My TRDs: a small folder mark per row (Connected, Suggested, Needs selection, Missing),
  a *Needs repository* view, and unfinished work always above completed work.
- Details load on their own when a TRD is opened; the list refreshes once in the
  background on entering Work mode when it is stale.
- Branch notice wording: *Current branch may belong to another task.*

Verified at 1920×1080, 1920×855, 1440×900, 1366×768, 1170×900, 1024×768 and 958×800 (no
horizontal scroll on the TRD page and Projects; `e2e/workflow-repositories.spec.ts`).
Screenshots are written by the E2E run to its scratch folder and are not committed: the
Discover panel shows the tester's local folder paths.
