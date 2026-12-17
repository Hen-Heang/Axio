# Axio desktop: testing

Status labels: **Tested** = actually run, with the result quoted. **Blocked** = could
not run, with the reason. **Planned** = not written yet.

## Run so far (2026-12-17)

| Check | Status | Result |
| --- | --- | --- |
| `npm run desktop:check` | Tested | Exit 1: Rust, Cargo, C++ Build Tools, Windows SDK and the Tauri CLI are missing; Node, WebView2, Git, Claude Code, PowerShell and the production build are present. |
| `npm --prefix apps/desktop test` (checker unit tests) | Tested | 2 passed, 0 failed. |
| `node apps/desktop/scripts/make-icon.mjs` | Tested | Wrote a valid 1024×1024 PNG (inspected). |
| `cargo check` / `cargo test` (`env.rs` has a unit test) | **Blocked** | No Rust toolchain. |
| Every desktop scenario below | **Blocked** | The shell cannot be compiled here. |
| Memory measurements | **Blocked** | No desktop build to measure. Browser-mode figures are being taken by the V2.3 session; they are not repeated here. |

Nothing in the table claims the window works. The Rust code has not been compiled.

## Desktop scenarios (run once the prerequisites are installed)

Use synthetic data: set `AX_WORKBENCH_HOME` to a scratch folder seeded with demo
records (`DEMO-000000-00x`, `TRD-000000-1xx`) and fake repositories. Never use real
WE-ADP actions; the official status is never changed.

1. Launch: the loading page appears, then Axio, with no link to copy.
2. Second launch: the first window comes to the front (also when minimised); Task
   Manager shows one `axio.exe` and one server tree.
3. My TRDs, Work mode: lists from the demo source. With a real WE-ADP connection it is
   read-only (`list_my_trds`, `get_trd`, `get_trd_review` only).
4. Personal mode: no Work records shown; Work again: no Personal ones.
5. Open a conversation; open the details drawer; the composer stays on screen. This
   depends on the V2.3 drawer fix in `apps/workbench`.
6. Add project → native folder picker. Planned: it needs the platform adapter.
7. A terminal: `echo axio-desktop`; Korean input (한글 입력 테스트) through the
   Microsoft IME; switch Agent ↔ Terminal, and the output is still there.
8. Minimise, restore, maximise, resize, fullscreen (F11 is not bound; use Win+↑).
   Move to a second monitor, quit, unplug it, relaunch: the window is on screen.
9. Quit with a terminal open: the confirmation appears. Keep working, then Quit and
   stop them. Afterwards no `node.exe`, `conpty`, `powershell.exe` or `claude` from this
   run remains (Task Manager, or `Get-CimInstance Win32_Process` filtered by parent).
10. Kill `axio.exe` from Task Manager: the server tree ends with it (job kill-on-close).
11. Relaunch: tasks and session history are there.
12. `npm run axio` in a terminal still works; while it runs, the desktop window warns
    about the second Axio.

## Memory, to measure (not claimed)

Measure each with the same synthetic data, idle 60 s, via `Get-Process` working set
summed over the tree:

- browser mode: the `next start` tree + one Chrome tab;
- desktop: `axio.exe` + WebView2 processes + the server tree;
- with one terminal, with four, after closing them, after hiding to the tray;
- processes left after Quit: the expectation is none.

Do not call the desktop app lighter until these numbers exist.
