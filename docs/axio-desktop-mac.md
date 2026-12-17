# Axio desktop: Chrome app-window launcher (macOS)

Status: **Implemented, Experimental.** Tested on one Mac against real Axio (see Testing).
It is the macOS counterpart of the [Edge launcher](axio-desktop-edge.md) for Windows, and,
like it, a stand-in while the native Tauri shell (`apps/desktop/src-tauri`, written but not
yet compiled; see [architecture](axio-desktop-architecture.md)) is unfinished.

## Use

```sh
npm run desktop:mac:app      # once: ~/Applications/Axio.app and ~/Applications/Stop Axio.app
```

Then open **Axio** from Launchpad, Spotlight or `~/Applications`. A window opens on a
loading page, then Axio itself, already signed in. There is no terminal and no link to copy.
It needs Google Chrome (or Microsoft Edge, or Chromium).

| | |
| --- | --- |
| Open again while it runs | The window opens again (a new one if one is already open). No second server. |
| Close the window (red button) | Axio keeps running, as apps on macOS do; open Axio to get the window back. |
| Quit the window (Cmd+Q), nothing running | Axio stops: server, launcher, everything it started. |
| Quit with terminals or assistant turns running | A dialog asks: **Yes** stops them and quits; **No** keeps Axio running in the background. |
| **Stop Axio** (app) | Same question if work is running; then Axio and its window close. |
| `npm run axio` | Unchanged; still the browser way. |
| `npm run desktop:mac` / `desktop:mac:stop` | The launcher from a terminal. |

Run `npm run desktop:mac:app` again after moving the repository or switching Node; the apps
hold those two paths. `node apps/desktop/mac/install-app.mjs --remove` deletes them.

## How it works

```
 Axio.app ── sh ── node axio-launcher-mac.mjs &   (the app quits; the launcher stays while Axio runs)
                     │  Unix socket $TMPDIR/axio-launcher-<user+records hash>.sock
                     │
                     ├─ node launch.mjs start --build-if-needed --no-open   (own process group)
                     │     └─ next start on 127.0.0.1:<AX_WORKBENCH_PORT>
                     │
                     ├─ handoff server on 127.0.0.1:<free port>  (shared with the Edge launcher)
                     │
                     └─ Chrome --app=http://127.0.0.1:<handoff>/w/<one-time code>
                               --user-data-dir=~/Library/Application Support/ax-workbench-desktop/browser-profile
```

- **One launcher.** The first click becomes the resident launcher and listens on a per-user
  socket. A later click is a new process (macOS does not start a running app again, so the
  app always quits at once) that asks the resident launcher to open the window, then exits.
  A socket left by a launcher that crashed is replaced.
- **The person's settings.** An app opened from Finder gets launchd's bare environment.
  The launcher asks the login shell once for `PATH`, `AX_WORKBENCH_*` and the locale, and
  takes nothing else from it, so `AX_WORKBENCH_PORT` in `~/.zshrc` is honoured.
- **The secret** is read from `launch.mjs`'s output and is never logged, written, or put
  in a command line or URL. Chrome receives only a one-time handoff code, exactly as with
  the Edge launcher (`apps/desktop/edge/lib.mjs`, `createHandoff`).
- **Ownership.** Axio counts as ready only when every listener on the port (`lsof`) is the
  launcher's own child or its descendant (`ps`). A stranger on the port is never trusted,
  and nothing it runs is stopped.
- **Stopping** sends SIGTERM to the server's process group, so Axio ends its terminals, and
  SIGKILL after 10 seconds if it has not exited.
- **Chrome** runs with its own profile, separate from the person's own Chrome. Its Dock icon
  is Chrome's.
- **Dialogs** use `osascript`, with the text passed as an argument, never inside a script.

Log: `~/Library/Application Support/ax-workbench-desktop/launcher.log` (secrets redacted).

## Testing

`node --test apps/desktop/mac/*.test.mjs` (also part of `npm --prefix apps/desktop test`) covers the pure parts: reading the login shell's environment,
`lsof` and `ps` output, the browser list, the app script (only quoted paths, unsafe paths
refused), `Info.plist` and dialog answers.

Run by hand on macOS (Apple silicon, Node 24, Chrome), against real Axio:

- Installing the apps; `plutil -lint` accepts `Info.plist`; the icon is built.
- Opening Axio.app: ready in about a second with an up-to-date build, on the port from
  `~/.zshrc`; the window's history shows loading page → handoff → Axio home.
- The log contains no secret; Chrome's command line has only the one-time code.
- Opening Axio.app again: the window opens; still one launcher and one server.
- Stop Axio.app: launcher, server, the app's Chrome and the socket are all gone.
- Quitting the app's Chrome: the launcher stops Axio.

Not tested: the dialogs shown while terminals or assistant turns run, a first start that
has to build, a Mac without Chrome, Intel Macs, and other macOS versions.
