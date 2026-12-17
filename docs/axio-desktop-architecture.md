# Axio desktop: architecture (V2.5, Experimental)

> **Until Rust and the C++ Build Tools are installed**, use the temporary Edge app-window
> launcher instead: see [axio-desktop-edge.md](axio-desktop-edge.md) (`npm run desktop:shortcut`).
> On macOS, use the Chrome app-window launcher: see [axio-desktop-mac.md](axio-desktop-mac.md)
> (`npm run desktop:mac:app`).

Status: **Implemented, not yet built or run.** The source is in `apps/desktop`.
This computer has no Rust toolchain and no Microsoft C++ Build Tools, so nothing in
`src-tauri` has been compiled, and no claim here rests on running it. See
[setup](axio-desktop-setup.md) and [testing](axio-desktop-testing.md).

## Decision

A **Tauri 2 window that starts and owns Axio's existing server**. The window shows
Axio's real pages from `http://127.0.0.1:<port>`. There is one frontend and one
backend: the Next.js application in `apps/workbench`, unchanged.

Rejected:

- **Static export inside Tauri.** Axio needs its server: route handlers, the session
  store, node-pty terminals, the Claude Code runner, the WE-ADP relay, SSE streams and the
  cookie gate in `proxy.ts`. A static export would mean rewriting all of it.
- **Re-implementing logic in Rust.** Rust here only manages the window, the server's
  lifecycle, the single instance, the tray and native dialogs.
- **Attaching to an Axio already running on 4317.** The window would have to send a
  secret to whatever answers on that port. RexDesk does this, and it is the main thing
  this design avoids. Port 4317 is also RexDesk's default.

```
 double-click
     │
 ┌───▼──────────────────────── axio.exe (Tauri, Rust) ─────────────────────────┐
 │ single-instance ─ a second launch only focuses this window                   │
 │ window "main" ── bundled loading page ──(ready)──► http://127.0.0.1:<port>   │
 │ tray: Open · My TRDs · Terminals · Settings · Keep running · Quit            │
 │ Job object (Windows): KILL_ON_JOB_CLOSE ─┐                                   │
 └──────────────────────────────────────────┼───────────────────────────────────┘
                                            │ owns
            ┌───────────────────────────────▼──────────────────────────────┐
            │ node next start --hostname 127.0.0.1 --port <free port>      │
            │ env: AX_WORKBENCH_TOKEN=<fresh 32-byte secret>, fresh PATH   │
            │   ├─ node-pty terminals (PowerShell)                         │
            │   ├─ claude (read-only argument vector, as today)            │
            │   └─ mcp-remote relay (WE-ADP, read-only, as today)          │
            └──────────────────────────────────────────────────────────────┘
                      records: %LOCALAPPDATA%\ax-workbench (unchanged)
```

## Startup, step by step (`src-tauri/src/main.rs`, `backend.rs`)

1. The single-instance plugin runs first. A second launch focuses the existing
   window (restoring it if minimised) and starts nothing.
2. The window opens on the bundled loading page, with its remembered size and position.
   If that position would be off every monitor, it is centred instead.
3. PATH is rebuilt from the registry (machine, then user, then the inherited entries).
   That way a shortcut launch finds Git, Node, Claude Code and PowerShell the way a new
   terminal would. Missing tools are listed on the loading page and never installed.
4. A free loopback port is chosen, and a fresh secret comes from the OS random source.
   The secret exists only in this process's memory and the child's environment. It is
   never written to a file, a log or the window title.
5. The runtime is found:
   - **packaged**: `payload/node` and Next's standalone `server.js`;
   - **checkout**: `AXIO_REPO`, or the repository this was built from, with Node on PATH.
   It then starts `next start` (or `next dev` in `desktop:dev`) with the same arguments
   as `scripts/launch.mjs`.
6. On Windows the child goes into a **Job object** with `KILL_ON_JOB_CLOSE` straight
   away, before it has started anything of its own.
7. **Readiness and ownership.** The shell asks `/unlock` *without* the secret. It
   requires Axio's own 403 refusal, **and** that every process listening on the port is
   in our job (`GetExtendedTcpTable` + `IsProcessInJob`). Only then is the secret used.
8. The window navigates once to `/unlock?token=…`. `proxy.ts` answers 303 to `/` with
   the httpOnly, SameSite=Strict cookie, so the secret is neither in the address nor in
   the history. The window has no visible address bar.
9. The loading page reports failure with the last lines of the server log, a Try again
   button and a Quit button. A server that later stops shows the same page, saying what
   ended. It is not restarted in a loop.

## Security

- **No IPC for Axio's pages.** The only capability (`capabilities/loading.json`) is
  `local` and grants three commands: `backend_status`, `restart_backend` and `quit_app`.
  Those reach the bundled loading page alone. `build.rs` declares exactly those commands.
  No plugin permission (dialog, shell, fs) is granted to any page.
- **Native actions through a caught pop-up.** Axio's page asks for a folder picker with
  `window.open('https://axio.desktop/pick-folder?request=<id>')`. `on_new_window` catches
  it, checks that the main window is on our own origin, runs the native dialog in Rust,
  and returns the path as a DOM event. Nothing else is accepted. Any script on that
  origin could ask, and the worst outcome is an unwanted dialog.
- **Navigation is pinned.** The window may show the loading page and our server's
  origin only. Outside http(s) links open in the default browser through
  `rundll32 url.dll,FileProtocolHandler` with one parsed argument, never a shell
  command line.
- **The existing gates stay.** The loopback bind, the cookie gate, the Host and Origin
  checks and the per-run secret are Axio's own, unchanged and still enforced. The shell
  calls the API only to count running work before quitting, with the same cookie and
  Origin a page would send.
- **Owned processes only.** Quitting, or the window crashing, closes the job handle,
  which ends exactly the server's tree. No PID file or `taskkill` by number is used, and
  nothing on a port is ever killed.
- **Remaining risk.** The secret is in the child's environment, readable by programs
  running as the same Windows user. That is the same as the browser launcher today, and
  same-user access is outside Axio's threat model (a terminal runs as the person anyway).

## Lifecycle

| Action | Effect |
| --- | --- |
| Minimise | Native minimise; everything keeps running. |
| Close window (default) | Same as Quit: confirms first if terminals or assistant turns are running. |
| Close window, "Keep running when the window is closed" on (tray) | Window hides; server, terminals and turns keep running; tray *Open Axio* brings it back. |
| Quit Axio (tray) | Counts running terminals and Claude Code turns in Work **and** Personal. If any, asks "Quit and stop them / Keep working". Then saves window geometry and ends the owned tree. |
| Window process crashes | Windows closes the job handle and ends the owned tree: no orphans. |

History (sessions, tasks, records) is on disk and survives. Terminals and running turns
do **not** come back after a full quit, and the dialog says so.

## Desktop and browser

| | Browser (`npm run axio`) | Desktop |
| --- | --- | --- |
| Start | Terminal, then copy a link | Double-click |
| Port | 4317 (or `AX_WORKBENCH_PORT`) | A free port per launch |
| Secret | Printed once in the terminal | Never shown |
| Records | `%LOCALAPPDATA%\ax-workbench` | The same folder (no migration) |
| Folder picker | Browse dialog (folder names via `/api/folders`) | Same, plus a native picker once the adapter lands |
| Tray, single window | — | Yes |

The two modes share records. Running both at once means two servers writing the same
files, so the desktop window warns when an Axio answers on 4317. A proper cross-process
lock for the data home is planned (below).

## Storage

- **Records:** unchanged (`lib/server/home.ts`). `AX_WORKBENCH_HOME` is honoured when
  set in the environment. Nothing is migrated or copied.
- **Desktop settings:** `%APPDATA%\dev.axio.desktop\desktop.json` (`keepRunningInBackground`).
- **Window geometry:** window-state plugin, under the app config folder.
- **Server log:** `%LOCALAPPDATA%\dev.axio.desktop\logs\server.log`, rotated at 5 MB.
  It holds Next.js output only; Next does not print its environment.
- **WebView2 profile:** `%LOCALAPPDATA%\dev.axio.desktop\EBWebView`. It is separate from
  Chrome, and the access cookie is a session cookie.
- **The installer carries none of these.** No records, TRDs, endpoints, tokens, logs or
  project paths.

## What RexDesk does, and what this does differently

Studied read-only (MIT); no code or assets copied.

| | RexDesk | Axio desktop |
| --- | --- | --- |
| Port | Fixed 4317 | Free port per launch |
| Trusting a server | Any `HTTP/` reply on the port, then sends its key | Axio's own refusal **and** the listener's PID in our job, before any secret |
| Secret | Long-lived key file in the data folder | Per-launch, memory and child env only |
| Child cleanup | Breakaway from job; `taskkill /T` by PID file | Job object with kill-on-close; no PID file |
| Quit | Two tray entries, no confirmation | One Quit, confirmation when work is running |
| Window state | Always maximised | Remembered, off-screen recovery |
| Native actions | `window.open` URLs, several | Same technique, one action (folder picker) |
| PATH | Fixed per command in the server | Fixed once for the whole server tree |

Also checked: **opcode** (AGPL-3.0, Tauri + React Claude Code GUI; ideas only — its
`~/.claude` transcript reading is not allowed in Axio) and **Jan** (Apache-2.0, Tauri,
per-platform engine variants; a model for node-pty prebuilds per architecture).

## Planned

- **Native folder picker in the Add project and Connect repository dialogs.** Needs a
  small platform adapter in `apps/workbench`, for example `lib/platform.ts` using
  `window.__AXIO_DESKTOP__?.pickFolder()`, with the manual path kept. Waiting for the
  V2.3 owner to hand over that folder.
- **One-time unlock ticket in `proxy.ts`.** A ticket valid once instead of the run
  secret, so even the redirect hop carries nothing reusable.
- **Data-home lock**, so a browser Axio and a desktop Axio cannot both write the same
  records.
- **Packaged runtime:** Next `output: 'standalone'`, a bundled `node.exe`, and node-pty's
  `win32-x64` prebuild (present in `node_modules/node-pty/prebuilds`). See
  [setup](axio-desktop-setup.md#production-build).
- **Notifications, editor actions** (VS Code / IntelliJ / Explorer on registered roots
  only, fixed argument vectors). Not started.
