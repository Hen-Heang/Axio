# Axio desktop: Edge app-window launcher (temporary, Windows)

Status: **Implemented, Experimental.** Tested end to end with a stand-in server; the
run against real Axio is listed under Testing. This is the temporary desktop
experience while the native Tauri shell (`apps/desktop/src-tauri`, written but not yet
compiled; see [architecture](axio-desktop-architecture.md)) waits for Rust and the C++
Build Tools.

## Use

```powershell
npm run desktop:shortcut     # once: Desktop "Axio", Start menu "Axio" and "Stop Axio"
```

Then double-click **Axio**. A window titled Axio opens with a loading page, then Axio
itself, already signed in. There is no terminal and no link to copy.

| | |
| --- | --- |
| Open again while it runs | The existing window comes to the front (or a new window opens if none is open). No second server. |
| Close the window, nothing running | Axio stops: server, launcher, everything it started. |
| Close the window with terminals or assistant turns running | A box asks: **Yes** stops them and quits; **No** keeps Axio running in the background (open the shortcut to return). |
| **Stop Axio** (Start menu) | Same question if work is running; then Axio and its window close. |
| `npm run axio` | Unchanged; still the browser way. |
| `npm run desktop:open` / `desktop:stop` | The launcher from a terminal. |

The first start after an update builds Axio first (`--build-if-needed`, exactly as
`npm run axio`). This usually takes a minute or two. The loading page shows a spinner, an
elapsed-time counter, and a progress bar that follows the real build steps (compiling,
checking types, preparing pages, starting the server). The bar is a guide to the usual
proportions, not a promise of time left. With reduced motion turned on in Windows, the page
does not animate.

## How it works

```
 Axio.lnk ── conhost --headless ── node axio-launcher.mjs  (hidden, stays while Axio runs)
                                     │  named pipe \\.\pipe\axio-launcher-<user+records hash>
                                     │
                                     ├─ node launch.mjs start --build-if-needed --no-open
                                     │    └─ next start 127.0.0.1:4317 ── terminals, claude, mcp-remote
                                     │       (secret read from this child's output, kept in memory)
                                     │
                                     ├─ handoff server 127.0.0.1:<free port>
                                     │    /w/<code>  loading page      /s/<code>  status
                                     │    /h/<code>  sets ax_workbench cookie once, 303 → Axio
                                     │
                                     └─ msedge --app=http://127.0.0.1:<p>/w/<code>
                                              --user-data-dir=%LOCALAPPDATA%\ax-workbench-desktop\edge-profile
```

1. **One launcher per records folder.** The launcher listens on a named pipe whose name
   is derived from the Windows user and the records folder. A second click finds it,
   asks it to focus the window, and exits. Two clicks at once settle the race on the
   pipe. This is also the records lock for launcher-started servers.
2. **Never two servers.** Before starting, `/unlock` on the port is asked *without* a
   secret:
   - **Axio's refusal:** an Axio is already running (for example from `npm run axio`).
     The launcher says so and starts nothing.
   - **Another answer:** another program holds the port. The launcher says so; nothing
     is stopped.
3. **Starting.** The unchanged `npm run axio` launcher starts with `--no-open` and the
   PATH re-read from the registry, so tools installed since sign-in are found. Its
   output goes to the launcher log, except the one line with the secret, which is read
   and never written anywhere.
4. **Ready.** Axio is ready when the port answers with Axio's refusal **and** the
   listening process is a descendant of the launcher's own child (`netstat` plus the
   process tree). A process that merely holds the port is never sent the secret.
5. **Signing in without a secret in any URL.** Edge starts on the handoff server's
   `/w/<code>`, a one-time code with no secret in it. When Axio is ready, the page goes
   to `/h/<code>`, which answers with `Set-Cookie: ax_workbench=…; HttpOnly;
   SameSite=Strict; Path=/` and `303 → http://127.0.0.1:4317/`.
   - The cookie reaches Axio because cookies are scoped to the host, not the port
     (RFC 6265). The redirect stays same-site, since ports do not change the site.
   - The code is then spent. Codes expire after 10 minutes. Other host names are
     refused (DNS rebinding), and the page has a strict CSP.
6. **Edge profile.** Edge uses its own profile folder, so the window does not mix with
   your everyday Edge: separate cookies, separate history. Axio's Work/Personal choice
   (`axio_mode` cookie) is remembered there, as in a browser.

## Security

- **Where the secret is never found:** a shortcut, a command line (Edge's or anyone
  else's), a URL, Edge history or the launcher log. The log is redacted, and the tests
  assert all of these.
- **What is unchanged:** Axio's own checks — the loopback bind, the cookie gate, Host
  and Origin checks, the per-run secret and Work/Personal filtering. WE-ADP access is
  unchanged too: the same read-only relay and the same three tools.
- **Owned processes only.** Stopping uses `taskkill /T` on the launcher's own child,
  which is still running. The Edge window is closed only for the launcher's own Edge
  profile. Nothing is ever killed because it holds a port.
- **Same-user boundary.** Programs running as you can read the server's environment and
  the Edge process's command line (which holds only the one-time code). That is the
  same boundary as `npm run axio`.
- **No security setting changed.** `--no-first-run` and `--no-default-browser-check`
  only skip Edge's welcome screens. DevTools is enabled only in tests
  (`AXIO_LAUNCHER_TEST=1`).

## Files

| Path | What |
| --- | --- |
| `apps/desktop/edge/axio-launcher.mjs` | The launcher |
| `apps/desktop/edge/lib.mjs` | Handoff server, secret handling, PATH, ownership (unit tested) |
| `apps/desktop/edge/install-shortcut.mjs` | Creates or `--remove`s the shortcuts |
| `apps/desktop/edge/axio.ico` | Icon (generated by `apps/desktop/scripts/make-icon.mjs`) |
| `apps/desktop/edge/fixtures/fake-launch.mjs` | Test stand-in for `launch.mjs` |
| `%LOCALAPPDATA%\ax-workbench-desktop\launcher.log` | Log (secrets removed, rotated at 2 MB) |
| `%LOCALAPPDATA%\ax-workbench-desktop\edge-profile` | The window's Edge profile |

Records stay in `%LOCALAPPDATA%\ax-workbench`. Nothing is migrated.

## Limitations

- **Taskbar.** The window is Edge's. It is grouped under Edge on the taskbar, shows
  Axio's tab icon (or Edge's), and has no tray icon. Stop Axio lives in the Start menu.
- **Focus.** A second click activates the existing window. If it was minimised, Windows
  may only flash it on the taskbar.
- **An Axio started with `npm run axio`** is detected, but the launcher cannot sign in
  to it (it does not know that run's secret) and starts nothing. Use that terminal's
  link, or stop it and use the shortcut.
- **Different ports.** `npm run axio` does not know about the launcher's pipe. They
  exclude each other because both use port 4317. With different `AX_WORKBENCH_PORT`
  values on the same records, nothing stops two servers. A records-folder lock inside
  Axio is planned (it needs an `apps/workbench` change).
- **Restart after a full quit.** Live terminals and running turns are not restored.
  Records and session history are.
- **Requirements.** Windows 10 1809 or later (`conhost --headless`), Edge, and Node
  from the PATH that was active when the shortcut was created.

## Testing

Unit tests: `node --test apps/desktop/edge/` (8 tests, including the build-step
parsing from recorded build output: secret parsing and redaction,
Axio's refusal text, PATH rebuild, listener ownership, handoff single use, expiry,
Host check). Result on 2026-12-17: 8 passed, 0 failed.

End-to-end, with the stand-in server `edge/fixtures/fake-launch.mjs` (synthetic, port
4321, scratch records, scratch Edge profile, launched exactly as the shortcut does via
`conhost --headless`), 16 checks, all passed on 2026-12-17:

| # | Check | Result |
| --- | --- | --- |
| 1 | Window lands on Axio by itself, no link copied | Pass |
| 2 | Signed in through the one-time handoff (about 2.5 s with the stand-in) | Pass |
| 2b | Address is Axio home, no secret in it | Pass |
| 3 | No 64-hex secret or `token=` on any process command line | Pass |
| 3b | No secret in the launcher log | Pass |
| 3c | No unlock address in the Edge profile history | Pass |
| 4 | Launcher has no visible window | Pass |
| 5 | Second click: no second server or launcher | Pass |
| 5b | `--status` reports one Axio, no secret | Pass |
| 6 | Second Axio on the same port refused, nothing stopped | Pass |
| 7 | Window closed with a running terminal: asks; No keeps Axio | Pass |
| 8 | Reopening reaches the same server, signed in again | Pass |
| 9 | Stop Axio ends server, child process and launcher; no orphans | Pass |
| 9b | Port free again | Pass |
| 10 | A fresh run opens signed in | Pass |
| 11 | Closing the last window with no work stops everything | Pass |

Message boxes are answered from a file in tests (`AXIO_LAUNCHER_TEST=1`); the real box
was not clicked by a test.

Against **real Axio** (production build, `next start`) through the launcher in test mode, on
port 4320 with the synthetic demo records and a scratch Edge profile, 13 checks, all passed
on 2026-12-17:

- opens signed in (4–7 s with an existing build);
- repository access: projects listed, project files read from Git's list;
- a terminal opens in a task and a typed command's output comes back;
- the shell runs under the launcher-owned server;
- closing the window with that terminal running asks; No keeps server and shell;
- reopening: signed in again, same terminal still running, its output redrawn, no second
  server or launcher;
- closing again and answering Yes ends server, shell and launcher; port free; no secret
  in the log.

The real shortcut was also opened on this computer (port 4317, real records): ready about
5 s after the click with no rebuild, a second click started nothing, no secret on any
command line or in the log. Its close prompt was not clicked by a test.

Not tested: the WE-ADP relay through the launcher (it is unchanged Axio code, and the
test does not touch real WE-ADP configuration), the first-start build path, and a real
message-box click.

## Towards a self-contained Windows installer (Tauri)

The Tauri shell in `apps/desktop/src-tauri` is written but never compiled (see
[setup](axio-desktop-setup.md) and [testing](axio-desktop-testing.md)). Remaining:

1. Install the toolchain: Rust 1.94 or later (rustup, MSVC target), Visual Studio
   Build Tools with "Desktop development with C++" and a Windows 10/11 SDK. WebView2
   is already present on Windows 11.
2. `npm --prefix apps/desktop install`, then `npm run icon` (generates the Tauri icon
   set from `src-tauri/app-icon.png`), then `npm run desktop:check`, then
   `npm run desktop:dev`. Fix compile errors. The plugin APIs (single-instance, dialog
   `blocking_pick_folder`, window-state) were written from documentation and not yet
   checked by a compiler.
3. **Standalone server.** Add `output: 'standalone'` to `apps/workbench/next.config.ts`
   and confirm that `@ax-harness/core` and `node-pty` (a native module, already in
   `serverExternalPackages`) are traced into `.next/standalone`.
4. **Stage a payload.** Write a script that copies `.next/standalone`, `.next/static`,
   a pinned `node.exe` (Node 24 LTS) and node-pty's `win32-x64` prebuild into
   `src-tauri/payload`, and list it under `bundle.resources`. `Runtime::Bundled` in
   `backend.rs` already expects `node` plus `server.js`.
5. **WE-ADP relay.** It runs npm's `npx-cli.js` next to `node.exe`. Either bundle npm
   with the payload, or pre-install the pinned `mcp-remote` and point the relay at
   it. Without one of these, Work mode cannot reach WE-ADP from the installed app.
6. **Axio changes** (in `apps/workbench`, after the current redesign lands):
   - one-time unlock exchange in `proxy.ts`, so the shell never puts the long-lived
     secret in a URL;
   - a lock file in the records folder, so any two servers (launcher, `npm run axio`,
     Tauri) refuse to share records;
   - a folder-picker hook for Add project.
7. **Package.** `npm run desktop:build` (NSIS, per-user install). Code signing needs a
   certificate; unsigned builds trigger SmartScreen. Publishing an installer is a
   distribution step and needs the owner's approval.
8. **Test** on a clean Windows user: install, first run, the 12 scenarios in
   `docs/axio-desktop-testing.md`, uninstall (records stay).
