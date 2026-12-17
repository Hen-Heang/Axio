# Axio terminal-first workspace

> **Status (2026-12-16).** Phases 1–6 are **Implemented (Experimental)** on Windows only:
> a full-size Terminal workspace (`/terminals`), session rename, pin, stop and close,
> five resizable layouts, focus mode, Alt+1–4 switching, honest session states and the
> sidebar's Active sessions. Phases 7 (task adapter) and 8 (guided orchestration) are
> **Planned**: design only, below. Nothing here is committed, pushed or deployed.

This evolves the task terminals of [axio-phase-3-terminal.md](axio-phase-3-terminal.md)
in place. It reuses the same TerminalManager, node-pty, xterm.js and SSE stream; it adds
no listener, no port, no WebSocket, no new process kind and no new execution privilege.

## 1. Audit of what existed (before this change)

Inspected: `AGENTS.md`, `docs/workbench.md`, `docs/axio-phase-3-terminal.md`,
`lib/server/terminals.ts`, `app/api/terminals/**`, `components/terminal-panel.tsx`,
`components/terminal-view.tsx`, the shell and sidebar, the task page, the measurement
scripts in `perf/`, and the unit and browser tests for terminals.

| Area | State before | Notes |
| --- | --- | --- |
| Shell per task, in the registered root | **Existing** | PowerShell 7 → Windows PowerShell; `$SHELL -l` elsewhere. Fixed argv; root re-checked; token and API keys withheld. |
| Limits | **Existing** | 4 per task, 12 in all, reserved before the async start so racing requests cannot exceed them. |
| Transport | **Existing** | One SSE stream per task page, POST per input batch and resize; 1 MB slow-reader cut-off; redraw allowed on top. |
| Refresh recovery | **Existing** | Server keeps 512 KB per terminal in memory and redraws it on every reconnect. |
| Lifecycle | **Existing** | Close = process-tree kill (`taskkill /T /F` on Windows, process group elsewhere) + forget. `closeAll` on process exit. Windows ConPTY handle leak worked around. |
| Layout | **Partial** | Single / Split / Grid under the conversation, fixed heights, not resizable. |
| States | **Partial** | `running` / `exited` only. No *starting*, *error* or *disconnected*; a lost stream looked like a running terminal. |
| Session switching | **Partial** | Click a tab button. No keyboard switching between terminals. |
| Full-size terminal | **Missing** | Terminals only lived under the chat. |
| Rename, pin | **Missing** | Titles fixed (`PowerShell 1`). |
| Stop without losing output | **Missing** | The only action was *Stop and close*. |
| Cross-task view | **Missing** | No way to see terminals of other tasks; `GET /api/terminals` required a task. |
| Sidebar sessions | **Missing** | The sidebar listed AI sessions only. |
| Idle timeout | **Missing** (still) | A terminal lasts until closed, exited or Axio stops. |
| Survive a server restart | **Not possible by design** | Output is never written to disk, so a restart ends every terminal. |
| AI CLIs in a terminal | **Prohibited** | AGENTS.md: the workbench never starts Claude in a terminal; Codex and Gemini have no integration at all. |

**Duplicates.** None in code. One naming overlap: the sidebar's *New session* means a
new AI session (the Home composer), while the workspace's *New session* menu opens a
terminal. They are in different places and kept, but worth renaming one day.

**Architecture limits found.** Next.js route handlers cannot upgrade to WebSocket, which
is why the transport is SSE + POST; measured typing and switching are well within need
(below), so there is no measured reason to change it. A browser allows about six
HTTP/1.1 connections per site across tabs, which is why a page holds one stream per task
and the sidebar holds none. Terminals are memory-only and end with the server.

**Memory before.** Real Windows PowerShell: about 80 MB working set per idle terminal
(PowerShell ≈ 70 MB + OpenConsole ≈ 10 MB). Page: 1.6 MB of JS heap for the first
terminal, ≈ 13.6 MB with four full terminals. Full tables in §6.

## 2. What was built (phases 2–6)

| Requirement | Result |
| --- | --- |
| Dedicated full-size Terminal workspace, conversation preserved | `/terminals`; the task page and its terminal panel are unchanged apart from an *Open in the Terminal workspace* button. A *Conversation* link goes back. |
| Select project, start in its directory | Breadcrumb picker (*project / task*, searchable); *System shell* starts in the task's registered root (server-chosen). |
| Multiple independent shells | Up to 4 per task (unchanged limit). |
| Switch tasks | Breadcrumb picker, sidebar *Active sessions*, *Running elsewhere* in the New session menu. |
| Rename / Pin / Focus / Stop / Close | From each tab's menu (× closes; double-click renames). Rename (server label, cleaned, ≤ 60 chars, runs nothing); pin (per-browser); focus mode (covers the window); stop (kills the tree, keeps output); close (kills and forgets). |
| Restore layout, return after refresh | Layout, split size, pins, focus, last task in `localStorage`; task and active terminal in the URL; output redrawn by the existing SSE replay. |
| Sidebar: Workspace, Projects, Tasks, Active Sessions, History, Engineering, Settings | Workspace (Home, **Terminal**, Tasks, Prompt Library) · Projects tree · **Active sessions** · **History** (AI Sessions) · Engineering · Settings. *Tasks* sits in Workspace (and per project in the tree) rather than a one-item group. |
| New Session menu | Split button at the end of the tabs: *+ Shell* starts one; the caret lists System shell (launches). Claude Code, Codex CLI, Gemini CLI: *Start it yourself* with a copy button; Axio does not start them (AGENTS.md). *Running elsewhere*: running terminals of other tasks. |
| Layouts: vertical, horizontal, focus, main + secondary, resizable | Single, Side by side, Stacked, Main and side, Grid; drag or arrow-key splitter (20–80 %); focus mode. Every terminal stays mounted when hidden, so switching never redraws from the server. |
| Empty panels start nothing | An empty panel shows *Start a shell in this panel*; a browser test asserts the server count stays unchanged. |
| States | Starting, Running, Exited · code N, Exited · stopped, Error, Disconnected. No provider states: nothing reads output, so *working / waiting / approval / completed* would be fabricated. A unit test forbids such words in labels. |
| Keyboard | Alt+1–4 focus a session (also from inside a terminal); splitter arrows; Escape closes the menu and returns focus. |

### Visual design (second pass)

After the first version, the owner judged the UI weak. A second pass took *patterns*
(no code or assets) from three local references, the owner's RexDesk design notes, Agent
Cockpit and the ADP IDE v5 session prototype, which converge on the same shape:

| Pattern | Applied as |
| --- | --- |
| Sessions as tabs, not a side list | A 40 px tab strip: state dot, name, menu, ×; the 256 px rail is gone, so the terminals get the width. |
| Terminals always dark | One palette (`--term-*` tokens, 16 ANSI colours) in both themes, in the workspace and the task panel. |
| Where you are, compactly | A breadcrumb *project / task ▾* with search, instead of two native selects. |
| Split *New* button | *+ Shell* starts one; the caret lists the other kinds. |
| Quiet panes | No header in Single (the tab names it); a 28 px header in split layouts; the active pane gets an accent top line. |
| Status bar | 24 px: connection, n/4, active folder, Alt+1–4, *Runs as you* with the safety note as a tooltip. |
| Layout stability | Fixed heights; hover-only actions keep their space; emphasis by colour, never weight. |
| Focus covers the app | Focus mode is a full-window overlay, sidebar included. |

Nothing new runs and no state was added: the second pass is presentation only.

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser · 127.0.0.1"]
    SB["Sidebar<br/>Active sessions<br/>(GET, no stream)"]
    TP["Task page<br/>Terminal panel"]
    WS["/terminals<br/>Terminal workspace"]
    HOOK["useTaskTerminals<br/>one SSE per task"]
    XT["xterm.js screens<br/>(mounted, hidden when not shown)"]
  end
  subgraph Server["Axio server · Next.js · 127.0.0.1"]
    GATE["Access check<br/>token cookie · Host · Origin"]
    API["/api/terminals<br/>GET list · POST create<br/>/[id]/input · resize · stop · rename · close<br/>/events (SSE)"]
    TM["TerminalManager<br/>4 per task · 12 total<br/>512 KB kept in memory"]
  end
  subgraph Machine["Your machine"]
    PTY["node-pty · ConPTY / forkpty"]
    SH["Your shell<br/>in the registered root"]
  end
  TP --> HOOK
  WS --> HOOK
  HOOK --> XT
  SB -->|names + states| GATE
  HOOK -->|SSE + small POSTs| GATE --> API --> TM --> PTY --> SH
```

Session lifecycle (what each state means, and who moves it):

```mermaid
stateDiagram-v2
  [*] --> Starting: person clicks System shell / empty panel
  Starting --> Running: server spawned the shell
  Starting --> Error: no shell, root unavailable, or limit reached
  Running --> Exited_code: the shell exited by itself
  Running --> Exited_stopped: person clicked Stop (process tree ended)
  Running --> Disconnected: page lost its stream
  Disconnected --> Running: stream reconnected, server redraws
  Exited_code --> [*]: Close
  Exited_stopped --> [*]: Close
  Running --> [*]: Close (tree ended, output forgotten)
```

Files: `lib/terminal-session.ts` (pure rules: states, layouts, pins, shortcuts, session
kinds), `components/use-task-terminals.ts` (stream and actions, shared by panel and
workspace), `components/terminal-workspace.tsx`, `app/terminals/page.tsx`,
`components/shell/active-sessions.tsx`; server additions `stop`, `rename`, `listAll` in
`lib/server/terminals.ts` and the routes.

## 4. Security (phase 10): what is preserved

- Localhost only, the token cookie, Host and Origin checks: every new route path (`stop`,
  `rename`, list-all) goes through the same `refused()` check; route tests assert 403
  without the cookie and cross-origin.
- Registered-root check at start, environment filtering, fixed argv: unchanged code path.
- Human-controlled creation: nothing starts on page load, task change, layout change or
  empty panel (browser-tested).
- No AI CLI is launched in a terminal; *Start it yourself* only copies text on a click.
  The server still types nothing into a terminal except the ConPTY startup answer.
- Rename is a label: control characters stripped, length bounded, never written to the
  shell (unit-tested).
- No terminal content is written to disk or put into prompts. The list-all endpoint
  returns names and states, never output (route-tested).

## 5. Phase 7: provider-independent task adapter

> **Implemented (Experimental) on 2026-12-17** as Work mode, with the owner's approval
> of a read-only WE-ADP MCP source. The shipped design differs from the sketch below;
> see [axio-we-adp-work-mode.md](axio-we-adp-work-mode.md). The sketch is kept as history.

Design only at the time of writing. Goal: a future, separately approved integration
(for example a TRD system) can feed tasks into Axio without the UI knowing the provider.

```ts
// lib/tasks/adapter.ts (proposed) — no UI imports, no network in the interface itself.
export interface ExternalTaskRef { provider: string; id: string }        // e.g. { provider: 'synthetic', id: 'TRD-0001' }
export interface ExternalTask {
  ref: ExternalTaskRef;
  trdId?: string;                       // optional: ordinary work needs none
  title: string;
  requirements: string;                 // plain text / Markdown, untrusted
  acceptanceCriteria: string[];
  repository?: string;                  // matched to a registered project root by the person, never auto-registered
  branch?: string;
  status: 'open' | 'in-progress' | 'review' | 'done' | 'unknown';   // read-only mirror
  relatedSessions: string[];            // Axio AI session ids and terminal titles, linked locally
  verification: { checkId: string; runId?: string; outcome: 'passed' | 'failed' | 'unrun' }[];
}
export interface TaskSource {
  readonly provider: string;
  list(query: { assignedToMe?: boolean }): Promise<ExternalTask[]>;
  get(ref: ExternalTaskRef): Promise<ExternalTask | null>;
  // Deliberately absent: updateStatus, comment, assign. Writes need a separate decision.
}
```

- **Synthetic first.** A `SyntheticTaskSource` reading fixtures under `tests/fixtures/` is
  the only implementation until approval; it is what tests and the demo use.
- **Separation.** UI components receive `ExternalTask` objects through a server
  function; they never import a source. A source lives under `lib/server/task-sources/`.
- **Import, not sync.** The person imports an external task into an Axio task (copying
  title, requirements and criteria into the existing record); Axio never writes back.
- **Not connected:** no company system, corporate credentials or private MCP endpoint is
  read by personal Axio. A real source needs the owner's explicit approval, its own
  threat review, credentials kept outside Axio's records, and an AGENTS.md line.

## 6. Performance (phase 9)

All on this machine: Windows 11, Node 26.12.1, Chromium from Playwright at 1920×1080,
production build (`next start`). Browser figures use the **test shell** (no real shell);
real-shell figures come from `npm run measure:shells`. Before = `main` at 178df61;
after = this change. Nothing here is estimated.

**Task panel under the conversation (`perf/terminals.measure.ts`)** — same scenario
before and after, to check the refactor did not regress it:

| Scenario | Before heap (MB) / nodes | After heap (MB) / nodes |
| --- | ---: | ---: |
| Task page, no terminal | 4.6 / 948 | 4.7 / 994 |
| 1 terminal | 6.2 / 1022 | 6.2 / 1077 |
| 4 terminals, grid | 7.0 / 1225 | 7.1 / 1310 |
| 4 terminals, each 40,000 lines | 13.6 / 1305 | 13.7 / 1390 |
| After closing all | 6.8 / 956 | 6.9 / 1002 |

The ≈ +45–85 DOM nodes on every task page are the sidebar's new *Workspace* entry,
*Active sessions* and *History* group.

**Terminal workspace (`perf/terminal-workspace.measure.ts`, new; no "before" exists):**

| Measure | Result |
| --- | ---: |
| Open the workspace, no terminal (median of 5) | 95 ms |
| Start a shell: click to first output (median of 4, test shell) | 291 ms |
| Switch session with Alt+1–4, single layout (median of 20) | 12 ms |
| Refresh with 4 terminals until all redrawn (median of 3) | 209 ms |
| Refresh with 4 full terminals (512 KB kept each) until redrawn | 386 ms |
| Terminals left on the server after closing all and 10 open/close cycles | 0 |

| Scenario | JS heap (MB) | DOM nodes | Listeners |
| --- | ---: | ---: | ---: |
| Workspace, no terminal | 4.6 | 607 | 392 |
| 1 terminal | 6.2 | 740 | 436 |
| 2 terminals | 6.5 | 882 | 477 |
| 4 terminals, single layout | 7.2 | 1166 | 559 |
| 4 terminals, grid | 7.4 | 1069 | 559 |
| 4 terminals, each printed 40,000 lines | 13.3 | 1237 | 559 |
| After closing all | 6.3 | 601 | 396 |
| After 10 more open/close cycles | 7.1 | 605 | 396 |

DOM nodes and listeners return to their empty-page level after closing, so screens are
not leaked. The heap after cycles (+0.8 MB over "after closing all") was not
investigated further; it is within GC noise for one sample and should be re-checked
with more cycles before claiming either way.

**Real shells (`npm run measure:shells`, Windows PowerShell 5.1, through the same
TerminalManager).** Processes = every process the terminals started, summed; Node =
growth of the measuring process.

| Scenario | Before: working set / private (MB) | After: working set / private (MB) | Node RSS + (before → after) |
| --- | ---: | ---: | ---: |
| 1 terminal, idle | 79.9 / 58.1 | 80.1 / 57.9 | 15.0 → 17.5 |
| 4 terminals, idle | 319.6 / 232.4 | 318.9 / 232.1 | 48.6 → 48.3 |
| 4 terminals, each printed 20,000 lines | 339.1 / 248.2 | 338.4 / 248.1 | 43.4 → 43.7 |
| After closing all | 0 / 0, no process left | 0 / 0, no process left | 11.5 → 13.5 |

As expected, no change: the server keeps one more boolean and a title per terminal.

**Not measured:** real PowerShell start-up time in the browser, server process RSS while
the browser tests run, macOS and Linux, Firefox and Safari.

## 7. Phase 8 (Planned): guided orchestration

Design only. A human-controlled checklist that links the existing task lifecycle to
sessions; it never acts on its own.

```mermaid
flowchart LR
  R[Requirements] --> A[Analysis] --> P[Implementation plan] --> H1{{Human approval}}
  H1 --> D[Development] --> T[Testing] --> IR[Independent review] --> AV[Acceptance verification] --> H2{{Human approval}}
  H1 -. rejected .-> P
  IR -. findings .-> D
  AV -. failed check .-> D
```

| Step | What Axio offers | What only the person does |
| --- | --- | --- |
| Requirements / Analysis | The task record; an *Investigate* AI session in the conversation (existing). | Writes and accepts the requirement. |
| Plan | A *Plan* template session; the plan is recorded as a result (unverified). | Reads it. |
| Human approval | The existing implementation-session approval and working-tree baseline. | Approves or rejects. |
| Development | A terminal in the root (System shell); the person may start their own AI CLI there. | Types every command. |
| Testing | The existing digest-pinned quality-gate run. | Clicks Run on the exact reviewed plan. |
| Independent review | A *Review* session in a separate conversation; findings recorded. | Decides each finding. |
| Acceptance verification | Checks count only from a current recorded run (existing rule). | Marks acceptance. |
| Human approval | The existing review decision and handoff. | Commits, pushes, opens the PR, updates any external status by hand. |

Never, in any step: sending keystrokes to a terminal, executing AI-generated commands,
broadcasting a command to several terminals, committing, pushing, or changing an
external task's status. A step's "done" is a person's recorded decision, never an idle
terminal or a zero exit code.

## 8. Remaining limitations

- Windows 11 only. macOS and Linux code paths exist but were not run.
- Terminals end when Axio stops; there is no persistent history by design.
- No idle timeout; a forgotten terminal runs until closed or Axio stops.
- Pins are per browser, not per machine; a pinned id disappears with its terminal.
- No provider-specific states, and no launching of Claude Code, Codex or Gemini.
- Terminals are scoped to a task: a project-only terminal (no task) would need an
  AGENTS.md change (today: "a task may open up to four terminals").
- The sidebar's *Active sessions* updates on navigation, focus and this window's own
  actions; a terminal exiting in another window shows on the next of those.

## 9. January 8 demonstration checklist

1. Start Axio (`npm run dev` / `start`); show it binds 127.0.0.1 and asks for the token.
2. Register a project, create a task (ordinary work, no TRD).
3. Sidebar → **Terminal**: empty workspace; point out nothing started (status bar says 0/4).
4. **+ Shell** (or **New session ▾ → System shell**): PowerShell in the project folder (`pwd`).
5. Start a second shell from an empty panel in **Side by side**; drag the splitter.
6. Double-click a tab to rename it *API server*; pin the other from its menu; show the order change.
7. **Alt+1 / Alt+2** to switch; **Focus mode** and back.
8. Run something long in one (`npm test` or a dev server); **Stop** it, show the output
   kept and *Exited · stopped*; then **Close**.
9. Refresh the browser: same terminals, same output, same active terminal.
10. Open the task page: the same terminals under the conversation; the conversation
    still works; back via the expand button.
11. Open **New session** and show Claude Code / Codex / Gemini as *Start it yourself*:
    explain the AGENTS.md boundary; copy `claude` and type it yourself.
12. Show the sidebar's **Active sessions** across two tasks.
13. Close everything; show `Get-Process powershell` has no leftovers.
14. Walk through §5 and §7 as the plan for approved ADP integration.

## 10. Decisions for the owner

1. Allow **project-level terminals** without a task? (AGENTS.md change.)
2. Any **AI CLI launch** in a terminal stays prohibited unless you decide otherwise; if
   you do, it needs a fixed argv, a per-provider allowlist and a threat review.
3. An **idle timeout** for forgotten terminals, and its default.
4. Approve a real **task source** (phase 7) only with a named system, its credentials
   model and a review.
