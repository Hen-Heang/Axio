# Axio Phase 3: interactive terminal research

> **Status (2026-12-15).** The owner chose **A**, and a variant of it is **Implemented
> (Experimental)**: task terminals under the conversation (xterm.js and node-pty), with
> the AGENTS.md rule changed by that decision. See [what was built](#what-was-built). C's
> button was built first, tried, and removed before it was committed: a separate window
> was not what the owner wanted. B is not started. The research below is kept as it was
> written, so it still says "nothing here is implemented".

This is research only. It compares three ways Axio could give a developer a terminal
next to a task, against the boundaries in [AGENTS.md](../AGENTS.md). Nothing here is
implemented, and nothing here authorizes shell execution. Today the workbench starts
exactly two kinds of process, both on a click: the person's own `claude` with a fixed
read-only argument vector, and a project's declared quality gates through AX Core's
executor. AGENTS.md says "Never add shell execution". Every option below except the
first step of C needs that rule changed first, by the owner's explicit decision.

Version facts were checked in December 2026 and should be checked again before pinning:

- xterm.js publishes as `@xterm/xterm`; 6.0 is the current stable line.
- `@xterm/addon-fit` and `@xterm/addon-webgl` are maintained alongside it.
- Microsoft's `node-pty` supports Windows only through ConPTY (Windows 10 1809 and later); winpty support was removed. Prebuilt forks exist (`@lydell/node-pty`).
- For Tauri 2 there is an early `tauri-plugin-pty` (0.2.x, described by its author as in development) and the widely used Rust crate `portable-pty`.

## What a terminal would need, whichever option

| Concern | Finding |
| --- | --- |
| **Rendering** | xterm.js is the de facto web terminal (VS Code and many others use it). It renders to canvas, and the WebGL addon is faster but must handle context loss. Its memory grows with scrollback times columns, per terminal. Keep scrollback bounded (for example 1,000–5,000 lines) and measure. |
| **PTY** | A real terminal needs a pseudoterminal, not `child_process` pipes, or interactive programs (prompts, colour, `vim`, `git add -p`) break. Windows uses ConPTY; macOS and Linux use `forkpty`. `node-pty` (Node, native module) and `portable-pty` (Rust) wrap both. |
| **Windows PowerShell** | Prefer PowerShell 7 (`pwsh.exe`) when installed, otherwise Windows PowerShell 5.1 (`powershell.exe`). The `-NoLogo` flag is harmless. Ctrl+C reaches the process through ConPTY. Killing must take the whole tree: ConPTY close plus a job object, or `taskkill /T` as the workbench already does for `claude`. ConPTY needs Windows 10 1809 or later. |
| **macOS shells** | The login shell from the account (`$SHELL`, `zsh` by default) started as a login shell (`-l`), so `PATH` from the person's profile (Homebrew, version managers) applies. Not tested: only Windows has been exercised in this repository. |
| **Multiple terminals** | Each terminal is one PTY with one process tree and its own id, scoped to one registered project. Cap the count (for example 4 per project, 8 in all) so a forgotten tab cannot pile up shells. |
| **Lifecycle and cleanup** | Stop on: the person closing it, the shell exiting, the workbench stopping, and an idle timeout. Close the PTY, then kill the tree. Unlike today's sessions, a terminal's state cannot be stored and resumed: a reload can reattach to a live PTY, but a server restart ends it. The process manager must survive a page reload and must not be duplicated by the dev server's module reloads (the same `globalThis` pattern as `SessionManager`). |
| **Memory** | Not measured. Each terminal adds an xterm.js instance in the page and a shell process on the machine. Measure with `npm run measure:memory` extended to terminals before choosing limits, and do not quote figures until then. |
| **Project isolation** | Starting in the project root is a convenience, not isolation: a shell can `cd` anywhere and run anything the account can. Isolation would need an OS sandbox (a container, a restricted user, or Windows AppContainer), which none of the options provide. The environment should still withhold `AX_WORKBENCH_TOKEN` and API keys, as the AI client launch does. |
| **User permissions** | The shell runs as the person, with all their rights. AX permissions such as `run_tests` only describe intent: an interactive shell cannot be held to them, and the docs must say so plainly. |
| **Local-only security** | A browser-reachable terminal makes any request that reaches the server equivalent to code execution. That needs everything the workbench has (127.0.0.1 only, Host and Origin checks against DNS rebinding, the token cookie) applied on every terminal connection, including WebSocket upgrades, plus a per-terminal secret and no terminal output in logs. |
| **Tauri compatibility** | Tauri talks to its webview over IPC, not HTTP. A terminal designed around a small transport-neutral interface (start, write, resize, stop, output and exit events) can move from WebSocket to Tauri events without changing the UI. |

## The three approaches

### A. The existing web workspace with a local terminal service

xterm.js in the page, and a PTY host (`node-pty`) on the machine, connected over a
WebSocket on 127.0.0.1.

- **Advantages:**
  - Embedded beside the task and the conversation, which matches the three-view workspace.
  - Reuses the existing app, authentication and project registry.
  - No new runtime.
- **Disadvantages:**
  - Next.js route handlers cannot accept WebSocket upgrades, so this needs either a custom server or a second local process on another port. Each is another listener to secure.
  - `node-pty` is a native module, so installation can fail where prebuilds are missing (a new Node major, an unusual CPU). This repository runs Node 26.
- **Security:**
  - The largest new attack surface of the three: a long-lived channel that executes whatever is typed, reachable from the browser.
  - It must reject cross-origin and rebinding attempts on the upgrade itself, use a per-terminal secret, and never accept a command line from a request: the shell is chosen by the server, and the request supplies only keystrokes.
  - Needs the AGENTS.md rule changed.
- **Complexity:** medium to high. Process manager, transport, reconnect, limits, tests on Windows and macOS.
- **Migration cost:** low now, and moderate later. The UI and the interface carry over to Tauri; the `node-pty` host would be replaced by Rust.

### B. A desktop application using Tauri

xterm.js in the Tauri webview and a Rust PTY (`portable-pty`, or `tauri-plugin-pty`)
behind Tauri commands and events.

- **Advantages:**
  - No network listener for the terminal at all: IPC reaches only the app's own webview.
  - Tauri's capability files restrict which commands a window may call.
  - The Rust PTY crates are mature.
  - Native menus, a tray and a file picker would end the typed-path limitation.
- **Disadvantages:**
  - The workbench is a server-rendered Next.js app: server components, route handlers, a server-side store and the session manager. A Tauri webview serves static files.
  - Moving means either bundling Node as a sidecar, which brings back a local server and adds packaging, or rewriting the server half as Rust commands, which is most of the application.
  - Adds a Rust toolchain, code signing and an updater per platform.
  - The measured page memory (about 5 MB of JavaScript heap) gives no reason to leave the browser.
- **Security:** the best shape for a terminal: no port and narrow IPC. A whole desktop app has its own surface, though (updater, deep links, file system scopes), and the shell still runs with the person's rights.
- **Complexity:** high.
- **Migration cost:** high. It is a re-platforming of the whole app, not a feature. The brief says not to migrate to Tauri now.

### C. The existing web workspace with external terminal integration

Axio opens the person's own terminal application in the registered project root, on a
click, and stays out of the shell.

- **On Windows:** `wt.exe -d <root>`, falling back to `pwsh`/`powershell` in a new console with the root as its working directory.
- **On macOS:** `open -a Terminal <root>`, or the person's chosen app.

Alongside it:

- **Copy command:** copy buttons for the project's declared gate commands and for the Git commands a handoff suggests.
- **Existing run path:** the approved-plan quality run continues as before.

- **Advantages:**
  - No PTY, no native module, no WebSocket, no new listener.
  - The workbench never sees keystrokes or output.
  - The person's own terminal keeps its profiles, fonts, tabs and history.
  - Almost no memory cost to Axio.
  - Works the same later from Tauri (`tauri-plugin-shell` can open an app).
- **Disadvantages:**
  - Not embedded: switching windows.
  - Output is not captured or linked to the task.
  - Only one action per click.
- **Security:**
  - The launch uses a fixed program and fixed arguments, the working directory must be a registered and checked root, and no request-supplied text reaches it. That is the same model as the `claude` launch today.
  - The terminal itself is an ordinary shell the person opened, so the workbench gains no execution capability.
  - It still starts a process, so it needs an explicit decision and a line in AGENTS.md. It does not need the "no shell execution" rule lifted.
- **Complexity:** low. One route, one button, per-platform launch tables and tests with a fake launcher.
- **Migration cost:** none. It carries over to Tauri unchanged in behaviour.

## Comparison

| | A. Web + terminal service | B. Tauri | C. External terminal |
| --- | --- | --- | --- |
| Embedded in the task page | Yes | Yes | No |
| New listener or attack surface | WebSocket executing input | None for the terminal; the app itself | None |
| Native dependency | `node-pty` | Rust toolchain | None |
| Needs "no shell execution" lifted | Yes | Yes | No (a launch rule only) |
| Development effort | Medium–high | High (re-platform) | Low |
| Migration cost later | Moderate (swap the host) | — | None |
| Fits the measured needs | Partly | Not yet justified | Yes |

## Recommendation

**Build C first. Design the interface for A without building A, and do not start B.**

1. **C, now** (after approval): an **Open terminal here** button on the task and project pages, plus copy buttons for declared commands. This answers the everyday need with no new execution surface.
2. **A terminal interface, on paper:** start, write, resize, stop, and output and exit events, owned by a registered project, with limits and an idle timeout. A future embedded terminal is then a host behind that interface: a `node-pty` service for the web app, or Rust for Tauri.
3. **Revisit A** only with evidence that switching windows is the real cost, and only after the owner changes the AGENTS.md rule. Ship it behind a setting that is off by default, like Claude Code is today.
4. **Revisit B** only if a native need appears that the browser cannot meet (a folder picker, tray, offline packaging) or measured memory says otherwise.

```mermaid
flowchart LR
  subgraph Browser["Browser · 127.0.0.1"]
    UI["Task page<br/>Code · Agent · Review"]
    BTN["Open terminal here<br/>(C, recommended)"]
    XT["xterm.js panel<br/>(A, later, off by default)"]
  end
  subgraph Server["Axio server · Next.js · 127.0.0.1"]
    GATE["Access check<br/>Host · Origin · token"]
    LAUNCH["Launcher<br/>fixed program + args<br/>cwd = registered root"]
    TI["Terminal interface<br/>start · write · resize · stop"]
    HOST["PTY host · node-pty<br/>(A only)"]
  end
  subgraph Machine["Your machine"]
    EXT["Your terminal app<br/>Windows Terminal · Terminal.app"]
    SH["Shell<br/>pwsh · zsh"]
  end
  BTN -->|POST, no command text| GATE --> LAUNCH -->|spawn, no shell string| EXT --> SH
  XT -.->|WebSocket + per-terminal secret| GATE -.-> TI -.-> HOST -.->|ConPTY / forkpty| SH
  TI -. "same interface, Tauri IPC (B, not planned)" .- RUST["Rust PTY · portable-pty"]
```

Solid lines are the recommended step. Dotted lines are designed but not built.

## What was built

The owner's answers on 2026-12-15, after a review of three other local agent workspaces'
terminal designs: build an embedded terminal (tabs, Split and Grid, under the chat, in
the project folder, 127.0.0.1 only with the token checks, at most four per task, closed
when Axio stops); keep Claude in the conversation rather than in a terminal; remove the
*Open terminal here* button.

> **Changed 2026-12-19.** By the person's later decision, in Personal mode an approved
> implementation session may open one task terminal that runs their own interactive
> `claude` instead of a shell: the same resolved program, the checked project root, the
> token and API keys withheld, exactly one argument (the implementation prompt the
> server renders) and no permission flag. Axio's own Claude Code sessions stay
> read-only and in the conversation. See
> [Build in a terminal](axio-personal-workspace.md#build-in-a-terminal-decision-of-2026-12-19).

It differs from A as written above in four ways, each to keep the existing boundaries:

- **No WebSocket and no second port.** Output streams as server-sent events, and
  keystrokes and resizes are small POSTs, through the same Next.js server and the same
  access check (token cookie, Host, Origin) as every other route. The latency is fine
  for typing; the per-terminal secret the research suggested is unnecessary because
  there is no separate channel to protect.
- **Per task, not per project.** Four per task and twelve in all; a terminal starts in
  the task's project root, checked again at the click.
- **No idle timeout yet, and no setting.** A terminal lasts until it is closed, its
  shell exits or Axio stops. The panel shows on the Agent view; it starts nothing until
  **New terminal** is clicked.
- **The Windows ConPTY that node-pty ships** (`useConptyDll`) rather than the one in
  Windows. With Windows' own, a shell that exits by itself left its console host
  running and closing one ran a helper that fails on Node 26. The shipped one asks the
  terminal to identify itself before drawing, so the server answers that one query.

Memory was measured on 2026-12-15: about 80 MB of operating-system memory per idle
Windows PowerShell terminal, and 1.6 MB of page memory per full terminal; see
[workbench.md](workbench.md#memory). Details are in
[workbench.md](workbench.md#task-terminals) and its security boundaries.

## Decisions for the owner (as asked before the choice)

1. **Allow C?** May Axio open the person's terminal app in a registered project root on a click? That needs a new AGENTS.md line: "The workbench may launch the person's terminal application with a fixed argument vector in a registered root; it never passes a command to it."
2. **Which terminal on each platform?** Windows Terminal first, then PowerShell 7, then Windows PowerShell 5.1. On macOS, Terminal.app, or a setting.
3. **Keep the AGENTS.md rule against shell execution** (the recommendation), or open a separate decision for A with its own threat review?
4. **Copy-command buttons:** are declared gate commands and suggested Git commands acceptable to show and copy? They are already visible in the run plan.
5. **Tauri:** confirm it stays out of scope until a measured or native need appears.
