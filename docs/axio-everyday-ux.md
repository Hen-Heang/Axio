# Axio everyday UX: Home, sidebar, Settings, terminal appearance and status

Status: **Implemented** (Home, sidebar, Settings dialog, terminal appearance, status
marks, conversation status and Jump to latest) · **Proposal** (Claude Code hooks,
quick terminals, direct CLI launch, cross-provider handoff, worktrees, WE-ADP).
Date: 2026-12-16. Branch: `feature/axio-phase-4-sessions`, not committed.

The aim is less time and effort for everyday development. Nothing here changes what
the server may run: no new route starts a process, the terminal rules in
[axio-phase-3-terminal.md](axio-phase-3-terminal.md) are unchanged, and no client
settings (such as `~/.claude`) are read or written.

## Audit (before)

| Area | Finding |
| --- | --- |
| Home | The composer showed kind of work, template, its blanks, a prompt preview and two start buttons at once; at 1440×900 Needs you and Continue sat below the fold. Recent conversations repeated tasks already in Continue. 414 DOM nodes. |
| Sidebar | Four groups (Workspace, Projects, Active sessions, Engineering) plus History, Settings and a theme toggle. A running terminal appeared both under Active sessions and on its task. Terminal navigation forgot the task. |
| Settings | A full page that unmounted the screen behind it, so opening it from a terminal dropped the terminal's view. No terminal appearance settings. |
| Terminal | Fixed theme, 13 px font and padding; layout buttons repeated their text; a running shell read *Running*, as if work were happening. |
| Status | Each list drew its own dot; colour alone told states apart; no reduced-motion rule for every mark. |
| Conversation | Markdown, code with copy, grouped tool steps, failures and raw output already existed (V0.3–V0.4). No way back to the latest output while a turn streamed off-screen. |

## What changed

**Home.** Three parts. *Quick Start*: describe the task, project, assistant,
**Advanced options**, Start (⌘/Ctrl+Enter). The kind of work, template and its blanks,
the exact prompt (still editable and recorded as edited), the Prompt Library and
**Create task only** sit behind Advanced, which opens by itself when a template was
chosen in the Prompt Library; when a blank is missing, **Fill it in** opens it. Implementation still starts only on the task
page after approval. *Needs attention* appears only when something waits, ordered
review → awaiting your reply → failed turn → blocked, each with its status in words
and a direct link. *Continue working* lists up to five open tasks, each as its latest
conversation (or the task when it has none), never repeating Needs attention, with
**View all**. Intro text and decorative cards are gone.

**Sidebar.** New session and Search; Home, Workspace, Tasks; the Projects tree with
each task's AI sessions *and* running terminals (each listed once); terminals of
tasks outside the tree just below it; **Recently stopped** collapsed; History and
Settings at the foot. Workspace reopens the current page's task or the last one used.
Engineering moved to Search and Settings → About (its pages gained a section row);
the Prompt Library to Search and Quick Start; the theme to Settings.

**Settings dialog.** Native `<dialog>` (modal: focus stays inside, Escape and a click
outside close, focus returns). 860 px wide, at most 80 vh, a 190 px tab list; full
screen below 768 px. ⌘, / Ctrl+, (not while a terminal has focus: its keys belong to
the shell), the sidebar, and the palette (*Settings: Terminal* etc.) open it.
`/settings?section=…` remains a page for direct links. Sections: General, Appearance,
Terminal, AI Providers, Shortcuts, About. Notifications and Connections are **not**
shown: Axio has no setting for either yet, and an empty section would be noise.
Terminal changes are a draft: Save, Revert, Restore defaults; closing with unsaved
changes asks *Keep editing / Discard / Save and close*.

**Terminal appearance.** Font (JetBrains Mono, Cascadia, Fira Code, Consolas, system
— installed fonts only, nothing downloaded), size 10–24 (default 14), line height
1.0–2.0 (1.4), cursor style and blinking, theme (Axio dark, Graphite, Light),
scrollback (1k–25k, default 5k), padding 0–24 (12). Saved settings reach open
terminals in place through xterm.js options; the process, its output and its slot
are untouched (an e2e test checks the terminal list is identical before and after).
Layout buttons are icons with names and tooltips.

**Status.** One `SessionStatusIndicator` (`lib/session-status.ts`) for sidebar rows,
terminal tabs and headers, Home and conversation turns. Each state has its own shape
as well as colour (dot, spinning ring, diamond, ping, check, cross, dashed ring,
square, triangle) and its name in text or for screen readers. Animation is CSS only
and `motion-safe`, so reduced motion holds every mark still (tested). States come
only from records: a turn's process, a task's phase or status, a terminal's process.
A running terminal reads **Shell running**, never *Running*; an exited one
**Exited · code N** — neither says anything about whether work was done.

**Conversation.** Turn marks use the same indicator; while a turn streams and the end
is out of view, **Jump to latest** scrolls there (an IntersectionObserver, nothing per
frame). Syntax highlighting is **not** added: it needs a highlighter dependency, which
is your call (Shiki is the usual choice; it would run on the client on an already
sanitised string).

## Claude Code hooks (investigation, not implemented)

From the official hooks reference (code.claude.com/docs/en/hooks) and settings page,
read 2026-12-16; field names should be checked against the page again before any code.

- Events exist for SessionStart, UserPromptSubmit, PreToolUse, PostToolUse,
  Notification (types include `permission_prompt` and `idle_prompt`), PermissionRequest,
  Stop (per turn, not per session; not on user interrupt), SessionEnd (1.5 s budget),
  SubagentStop and PreCompact. Each receives JSON on stdin with `session_id`, `cwd`,
  `hook_event_name` and event fields.
- Several can **block or change** behaviour (exit 2 or JSON output): PreToolUse,
  PermissionRequest, UserPromptSubmit, Stop, SubagentStop, PreCompact. An observer must
  always exit 0 and print nothing. Notification's exit code is ignored.
- `permission_prompt` notifications come only after about six seconds of waiting.
- Hooks are configured in user, project or local settings files, plugins, managed
  policy, or per invocation with `claude --settings <file|json>` (precedence: managed >
  command line > local > project > user). That hooks are accepted through `--settings`
  is implied by the docs, not stated. Managed policy can forbid non-managed hooks
  (`allowManagedHooksOnly`), and `disableAllHooks` turns them off.
- Behaviour in `claude -p` / stream-json is not stated in general.

**Recommendation.** Not now. Axio's AI sessions already get real lifecycle events from
stream-json (tool use and results, permission denials, result), which is what the
status marks use. Hooks would add value only for Claude typed by the person into a
task terminal, and that needs either a change to the person's settings files (refused
by the architecture) or Axio adding `--settings` to a command it does not run (Axio
never starts Claude in a terminal). If wanted later, the least invasive design is: an
opt-in, per-terminal, copyable command the person types themselves, whose hook only
POSTs `{event, session_id, notification_type}` to a token- and origin-checked local
route, always exits 0, sends no tool input or prompt text, and maps
`permission_prompt` → Approval, `idle_prompt`/Stop → Waiting, SessionEnd → Stopped.
Even then a Stop is not proof the work is complete. **Needs your decision.**

## Proposals (Phase 7, not implemented)

| Proposal | Shape | Risk / open question |
| --- | --- | --- |
| Quick project terminal | A terminal on a project without a task, from the project row. | The terminal rules tie every terminal to a task's checked root; needs a rule change. |
| Direct provider CLI launch | A button that types `claude` into a terminal. | Forbidden today: the server types nothing but the ConPTY answer, and never starts Claude in a terminal. Copy-to-clipboard already covers it. |
| Cross-provider handoff | Export a task's handoff (already recorded) as a prompt for Codex or Gemini to copy. | Low; copy only, no launch. Recommended first. |
| Git worktrees | One worktree per task so terminals and sessions don't share a working tree. | Writes to the repository (`git worktree add`); the workbench never writes project files. Needs a decision like the Git-writes research. |
| WE-ADP integration | Read an ADP project's state as context. | Design only in `axio-terminal-workspace.md`; needs the ADP adapter contract first. |

## Decisions needing the owner

1. Global design tokens (the suggested #0D0F12 palette) for the whole app: deferred,
   because `packages/reference` theme tokens are shared with the public showcase. The
   status colours and the *Graphite* terminal theme use them already.
2. Syntax highlighting dependency (Shiki or none).
3. Claude Code hooks: stay out, or the opt-in copyable design above.
4. Which Phase 7 proposal, if any, to build first (recommended: cross-provider handoff).
5. Notifications and Connections sections: add only with a real setting behind them.

## Limitations

- Ctrl+, does nothing while a terminal has focus (by design).
- Terminal settings are per browser, like the other layout preferences.
- Only English is active (there is no language preference yet); most new text is written in the components, not the catalogue.
- Measured on one Windows machine in Chromium with the fake shell; see the report.
