# Axio desktop: setup

> **Until Rust and the C++ Build Tools are installed**, use the temporary Edge app-window
> launcher instead: see [axio-desktop-edge.md](axio-desktop-edge.md) (`npm run desktop:shortcut`).

Experimental. The browser mode is unchanged: `npm run axio`.

## Check this computer

```powershell
npm run desktop:check
```

This lists what is present and what is missing, with how to fix each. It installs
nothing. On 2026-12-17 the development PC reported:

| Item | Result |
| --- | --- |
| Node.js 24+ | ok (v26.12.1) |
| WebView2 Runtime | ok (159.0.4402.55) |
| Git | ok (2.55.0.windows.3) |
| Claude Code | ok (`%APPDATA%\npm\claude.cmd`) |
| PowerShell | Windows PowerShell 5.1 (pwsh 7 not installed; optional) |
| **Rust 1.94+ / Cargo** | **missing** |
| **Microsoft C++ Build Tools (Desktop development with C++)** | **missing** |
| **Windows 10/11 SDK** | **missing** |
| **Tauri CLI** | **not installed** (`npm install --prefix apps/desktop`) |

## Install the missing pieces (Windows)

These are system-level installs. Do them yourself, or through IT if company policy
requires it. Axio never installs them.

1. **Build Tools for Visual Studio** with the **Desktop development with C++** workload.
   It includes MSVC and the Windows SDK, and needs an administrator.
2. **Rust**: `winget install --id Rustlang.Rustup`, then `rustup default stable-msvc`,
   in a new terminal.
3. **Tauri CLI**, from the repository: `npm install --prefix apps/desktop`. This writes
   `apps/desktop/package-lock.json` only; the root lockfile is not touched, because
   `apps/desktop` is not an npm workspace.
4. Run `npm run desktop:check` again: every required line should be `ok`.

## Run

```powershell
npm run desktop:dev      # window + `next dev` on its own free port (hot reload)
npm run desktop:build    # builds the installer prototype (NSIS, current user)
```

- `desktop:dev` compiles the Rust shell the first time (several minutes). Next.js
  allows only **one** `next dev` per app folder, so stop any other `next dev` in
  `apps/workbench` first. A `next start` on 4317 is fine.
- The start mode uses the existing production build. If there is none, the loading
  page says so: run `npm run axio` once, which builds when needed.
- The window uses your usual records (`%LOCALAPPDATA%\ax-workbench`). To try it on
  synthetic data instead, set `AX_WORKBENCH_HOME` to a scratch folder before starting.

## Production build

Planned, not done. Until it is, an installed `axio.exe` runs Axio from the repository
it was built from (or `AXIO_REPO`) with the Node on PATH. That is fine on the
development PC, but it is not yet a self-contained app. The packaged layout is
prepared in `backend.rs`:

```
<install dir>/payload/node/node.exe
<install dir>/payload/app/apps/workbench/server.js   (Next output: 'standalone')
<install dir>/payload/app/apps/workbench/.next/static, public
<install dir>/payload/app/node_modules/node-pty/prebuilds/win32-x64/…
```

Still needed:

- a `stage.mjs` that builds the standalone output and copies it with `node.exe` and the
  node-pty prebuild;
- `output: 'standalone'` in `apps/workbench/next.config.ts` (an `apps/workbench` change);
- an asset check;
- payload resources in `tauri.conf.json`.

## Troubleshooting

| What you see | Why / what to do |
| --- | --- |
| "Axio has no production build yet" | Run `npm run axio` once, or use `desktop:dev`. |
| "Node.js was not found on PATH" | Install Node 24 LTS; then open Axio again (PATH is re-read from the registry each launch). |
| "Axio's server stopped while starting" + log lines | The last lines of `%LOCALAPPDATA%\dev.axio.desktop\logs\server.log` are shown; the full log is there. |
| "Axio is also running in a browser (port 4317)" | Close one of them, so the same records are not written by two servers. |
| Claude Code / Git / PowerShell listed under "Things to check" | Install the tool, or ignore it if you do not need that feature. |
| A second Axio window does not appear | By design: the first window is focused instead. |
