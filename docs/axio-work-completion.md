# Axio work completion — navigation, reconcile, checks in Verify, test reports

Status: **Implemented** on `feature/axio-work-completion` (local, not pushed). Builds on
the quiet workspace (`docs/axio-quiet-workspace.md`). No visual redesign: the sidebar,
the compact workspace header, the conversation-first layout, project detection and the
Work/Personal separation are unchanged.

All tests and measurements here use synthetic data: the Demo source (no WE-ADP server
is contacted) and temporary repositories whose Gradle wrapper is a few lines of script.
No real build tool or company project was run.

## 1. Navigation reliability

Reproduced first, in a browser test, before anything changed:

| Problem | Reproduced | Change |
| --- | --- | --- |
| A full page load in Work mode rendered the page a second time: the mode hook's server snapshot always said Personal, so hydration disagreed and asked the server again. | Yes: one extra RSC request per load. | The layout passes the rendered mode to `ModeProvider`; `useMode` uses it as its server snapshot. Measured 1 → 0 extra renders. |
| A lost sign-in (Axio restarted with a new token) replaced the app with one line of plain text on the next navigation, and the launcher link then always landed on Home. | Yes. | A signed-out page that says why and what to do (no script), and a one-time, httpOnly return cookie: the launcher link returns to the page the person was on. Only a document load sets it, never a prefetch; the path is checked by `safeReturnPath`. |
| Another tab switching mode made this tab show the other-mode page. | Yes. | By design (one mode per browser). The page now says another tab switched, that nothing was closed, and offers "Switch back", which returns to the same task and view. |
| "Controls disappeared and the browser returned to Home." | **Not reproduced.** None of the flows below moved the page. The two causes above (sign-in loss, another tab's mode switch) produce a page without the workspace controls and are now explained. | Covered by regression tests; not claimed fixed beyond them. |

Regression flows (`e2e/navigation.spec.ts`): Home → Review → Completed → Active;
Home → existing TRD → Agent → Verify; Verify → Changes → Agent → Terminal with Back and
Forward; Workspace → Settings → Close; Refresh restores view, drawer section and draft;
two tabs with different tasks; background TRD loading during navigation; sign-in ended
and the return path; zero extra renders on a full load.

## 2. Official status and local progress

`lib/work/reconcile.ts` keeps both sources of truth side by side. A TRD that WE-ADP
reports DONE while local evidence is incomplete shows **Completed in WE-ADP** and
**Local verification evidence incomplete: X of N criteria verified locally**, with
Review evidence, Continue local verification and Archive locally. It no longer offers
"Implement and verify" or "Resume workspace" as the next step. Archive is a local flag
(`archivedAt`): WE-ADP's status is never changed, criteria are never marked verified,
and a clean working tree is never treated as evidence.

The Review filter overlaps Active and Completed (a TRD is listed while its review needs
attention, whatever its status); the list now says so with the counts. An archived TRD
leaves Review and Continue working.

## 3. Project checks in Verify

Verify runs the project's detected checks itself (`components/verify-checks.tsx`):
one check, the selected ones, or all enabled ones (one after another, never at once);
Stop, Retry, the output (followed while running), View failure, Attach evidence and Ask
AI to investigate (a draft in the Agent message box; nothing is sent). It reuses Project
actions' approvals and runner (`/api/services`), so there is one execution system.

Gradle multi-module builds are read statically from `settings.gradle(.kts)`: each
module gets its own test and build check (`gradlew.bat :orders:test`), with a module
filter. Nothing is hardcoded to a project. Enabling a check shows the exact command,
the folder and where it came from; the approval is stored in Axio's data home, never in
the repository. Without `.ax/project.yaml` the panel opens with "Project checks
detected. Choose which checks to enable."; the declaration message is under Advanced.

A run is evidence only when the person attaches it. The server keeps every rule:
a code-level result (unit, API, build) never satisfies a criterion that asks for the
browser, a local result never satisfies a production one, and a local check is stamped
with the working tree and goes stale when the code changes.

Work tasks now use the Work Verify layout (acceptance criteria and evidence first);
before this change every task with a project used the Personal layout.

## 4. Test reports

"Find test reports" (`lib/server/work/test-reports.ts`) reads JUnit XML that a build
already wrote, only in `build/test-results/<task>/`, `target/surefire-reports` and
`target/failsafe-reports` of the root build and of the modules the project's own build
files name. No recursive walk, no link or junction, nothing outside the root, nothing
run; at most 200 files of 5 MB. Each report shows class, module, passed, failed,
skipped, duration, time written and status. A report does not record its revision, so
none is called current: one written before the last commit or checkout is marked
"Older than the last commit", the rest "Revision unknown". Mapping a test to a criterion
is still explicit, and the evidence text keeps where the report came from and its age.
History is kept: recording a new result adds evidence and does not delete the old.

## 5. Empty and error states

My TRDs distinguishes loading, not configured, sign-in needed, unreachable, failed,
empty, no search matches and **You're all caught up** (no active TRDs, with the review
count and View review items, Refresh TRDs and Recent work). No charts.

## 6. AI responses

Each finished turn that used tools gets a folded **Summary** built only from the events
Claude Code reported: files read or changed, commands run, failed steps, whether the turn ended with an error, and
actions read-only mode refused. Nothing is taken from the reply's prose and no AI is
asked; a turn without tools gets no summary. "Remaining work" and "next action" are not
shown, because no structured event carries them. Replies over 2,400 characters or 40
lines are folded with "Show the full reply"; the full text stays on the page, in Copy
and in Raw output. Tool calls were already grouped.

Already present and kept: inline issue grouping, the Settings dialog, the command
palette, terminal persistence, provider selection, keyboard navigation of views and
draft restoration (now covered by the refresh test).

## 7. Measured performance

Production builds (`next start`) of 6240fc8 (before) and this branch (after), three
rounds each, alternating, on one Windows machine with about 2 GB free memory; medians
of 7 runs per round, in ms. Playwright's own latency is included in every figure.

| Measure | Before (3 rounds) | After (3 rounds) |
| --- | --- | --- |
| Server listening after start | 953 / 1099 / 1172 | 854 / 1072 / 843 |
| Personal task, first load | 796 / 857 / 792 | 798 / 831 / 802 |
| Personal task, warm load | 715 / 716 / 703 | 699 / 720 / 702 |
| Agent ↔ Verify switch | 164 / 165 / 161 | 152 / 177 / 151 |
| Command palette open | 13 / 11 / 10 | 12 / 15 / 11 |
| Home | 634 / 628 / 614 | 621 / 633 / 617 |
| My TRDs (Work Home) | 630 / 670 / 625 | 623 / 609 / 609 |
| Demo TRD sync (no MCP) | 20 / 23 / 23 | 28 / 26 / 22 |
| **Work workspace resume** | **719 / 750 / 718** | **671 / 658 / 668** |
| **Extra renders on that load** | **1 / 1 / 1** | **0 / 0 / 0** |

Only the Work workspace resume changed beyond the noise: about 60–80 ms faster, from the
removed second render. The rest is within run-to-run variation. Work Verify switch times
are not compared: after the layout fix the two builds render different content there.
Idle browser heap (14–25 MB) and the server's working set varied more between rounds of
the same build than between builds, so no claim is made about them.

Development server, this branch, one round: listening 2,552 ms; first task load
9,860 ms (compiling on demand); warm task load 1,226 ms; Agent ↔ Verify 322 ms; Work
resume 1,073 ms. Production is roughly 1.6–1.8× faster for warm loads. Use
`npm run workbench` (production) for everyday work. The real MCP relay, Git status on a
large repository and terminal rendering were not measured here: the relay needs the
company network, and the synthetic repositories are tiny.

## Also fixed

- The shared Button's hover colour (`hover:bg-primary/80`) gave white text 4.19:1
  contrast, below WCAG's 4.5:1. It is now `/90` (about 5.1:1). Found because the
  accessibility test measured the Add project error state while the pointer still rested
  on the button; the test now waits for the settled state, so it catches this every time
  instead of by timing.

## Limitations

- A found report's revision is unknown; Axio does not read Git objects to date it.
- Archive is per TRD and local; it is not a WE-ADP state.
- Checks run one at a time; two Gradle builds at once would contend for the same locks.
- The conversation summary only covers what Claude Code reports as events.
