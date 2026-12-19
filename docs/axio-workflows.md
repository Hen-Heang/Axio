# Axio workflows (Experimental)

Reusable engineering workflows: describe a task once, start it with a named workflow
(`/ax-task`, `/ax-debug` …), see what it will do before it starts, and get a result
that says what was verified. Implemented on 2026-12-18 on
`feature/axio-reusable-workflows`. This page also records the audit that came first.

## Daily use

1. **Home → composer.** Type `/` to list the workflows, or a few letters (`/deb`,
   `/ax-fi`). Up/Down move, Enter or Tab chooses, Escape closes.
2. **Write the task after the command**: `/ax-debug The order test fails since this morning`.
   The first line after the command is the task's name; more lines are its details.
3. **Read the workflow card** under the composer. It shows the project, the access
   (read-only, your own client edits, or approved commands), the context it wants, what
   you approve, and the steps. Advanced shows the exact prompt.
4. **Start.** Read-only workflows start Claude Code read-only (or a manual session).
   `/ax-task` creates the task and opens its implementation setup, where you approve
   the change and your own Claude edits in a task terminal.
5. **Tomorrow**: Home's *Continue working* and the project's Continue card show where
   the task stands (conversation, branch, changed files, whether checks are current).
   A follow-up continues the exact recorded conversation.
6. **Before review**: `/ax-finish` on the same project prepares status, unverified
   requirements, a commit message, an optional PR description and a handoff. It commits
   nothing.

Search (⌘K / Ctrl+K) also lists every workflow as *Workflow: …*; choosing one opens
Home with the command typed. In a Claude Code terminal, the same names are slash
commands in this repository (`.claude/skills/`).

| Command | Label | Follows skill | Axio mode | Access |
| --- | --- | --- | --- | --- |
| `/ax-init` | Set up project | `investigate` | Ask | read-only |
| `/ax-task` (alias `ax-dev`) | Build feature | `implement-feature` | Build | your own client edits, after approval |
| `/ax-debug` | Investigate bug | `debug` | Ask | read-only; the fix is a separate Build |
| `/ax-review` | Review changes | `backend-review` | Review | read-only |
| `/ax-test` (alias `ax-verify`) | Test project | `test` | Verify | runs only commands approved in Verify |
| `/ax-ui` (alias `ax-ui-review`) | Improve UI | `frontend-review` | Review | read-only |
| `/ax-doc` | Update documentation | `document` (new) | Handoff | your own client edits, after approval |
| `/ax-finish` | Finish task | `handoff` | Handoff | read-only; never commits, pushes or merges |

Examples: `/ax-task Improve the login page`, `/ax-review Review my current changes`,
`/ax-ui Check mobile responsiveness of the settings page`, `/ax-test Run the tests for
the payment module`, `/ax-finish Prepare this task for review`.

## What Axio actually sends

Axio runs Claude Code as `claude -p` with `--permission-mode plan`, `--tools Read,Grep,Glob`
and `--strict-mcp-config` (`lib/server/providers/claude-code.ts`). A workflow does not
change that. Axio resolves the workflow itself: the prompt is the canonical skill's
built-in template, filled from the task, plus a short block naming the workflow and
its own steps. The workflow card says so: *Claude Code's own /ax-… command is not run*.

Claude Code's documentation says user-invoked skills work in `-p` when the prompt
starts with `/skill-name`. Axio does not rely on that: the skill would only exist in a
project that has the generated `.claude/skills/`, and whether a skill expands while
`--tools` excludes the Skill tool was not verified. A test checks that the prompt Axio
sends never starts with `/`.

## Single source of truth

| Layer | Where | Holds |
| --- | --- | --- |
| Shared rules | `AGENTS.md` | Engineering and safety rules for every client |
| Claude adapter | `CLAUDE.md` | Imports `AGENTS.md`; Claude-specific notes only |
| Procedures | `harness/skills/<id>/skill.json` | Steps, outputs, verification, escalation |
| Workflows | `harness/core/workflow-commands/catalog.ts` | Name, aliases, label, skill, mode, access, approvals, context |
| Axio prompts | `skillTemplate()` in `harness/core/prompts/template.ts` | Built-in templates derived from the skills |
| Claude commands | `harness/adapters/claude/skills.ts` | `.claude/skills/*`; `ax-doc` and `ax-finish` are generated from the catalog |
| Axio UI | `components/home-composer.tsx`, `components/workflow-command.tsx`, `lib/palette.ts` | Selection and preview, fed by the server |
| Execution | existing `SessionManager`, `ServiceManager`, quality runs | Unchanged |
| Evidence | existing verification records | Unchanged |

Consistency tests (`harness/tests/workflow-commands.test.ts`,
`apps/workbench/tests/workflow-commands.test.ts`) check that every workflow follows a
registered skill, that its steps include the skill's procedure, that every Claude
command it names is generated, that this repository's generated `ax-doc` and
`ax-finish` match the generator, and that `CLAUDE.md` imports nothing from `docs/`.

## Audit (2026-12-18)

**Instructions.** `CLAUDE.md` imported `@docs/claude-handoff.md` (a 2026-09 Codex→Claude
handoff that itself says it is superseded) and told every session that "Phase 3 was
interrupted". Both were removed; the handoff file is kept as history. An import loads whenever the
file that imports it loads, so the handoff was read at every session start.

| Loaded at session start | Before | After |
| --- | --- | --- |
| `CLAUDE.md` | 491 bytes | 831 bytes |
| `docs/claude-handoff.md` (imported) | 20,230 bytes | not loaded |
| `AGENTS.md` (imported) | 14,604 bytes | 14,604 bytes |
| **Total** | **35,325 bytes** | **15,435 bytes** |

These are file sizes measured with `wc -c`, not tokens; no token count was measured.

**Reused, not rebuilt.**

- Procedures: the 10 harness skills already fed Axio's built-in templates (`skillTemplate`).
- Composer modes (Ask, Plan, Build, Verify, Review) and Build's approval path.
- Session continuity: `--resume` with the exact recorded conversation id, the Continue
  card (`lib/resume.ts`) and `suggestNext`.
- Duplicate prevention: one Claude Code turn at a time (`SessionManager.running()`),
  a service already running or starting is refused with the existing one to attach to
  (`ServiceManager`, 409 with `existing`), one quality run at a time (`quality-run.ts`).
- Targeted verification and evidence currency: Verify's approved commands, results
  stamped with the working tree they ran against ("Checks need a recheck" when the code
  changed), and production/browser criteria that local or unit results never satisfy.

**Duplication found.**

- Procedure text existed twice: `harness/skills/*.json` (used by Axio) and hand-written
  bodies in `harness/adapters/claude/skills.ts` (used by Claude Code). The two new
  commands are generated from the catalog and skills. The eight existing bodies were
  left as they are, because migration recognises generated files by their exact content.
- The repository's own `.claude/skills/` predates the generator: `ax-task` lacks the
  Delivery/Next sections, and `ax-git`, `ax-pr`, `ax-deploy` are absent. `ax migrate`
  would add the missing ones; that was not run here.

**Other findings, not changed.**

- In `-p` mode Claude Code runs the hooks of the project's `.claude/settings.json`
  (headless docs). Axio does not pass `--bare`, so a registered project's hooks run
  during an Axio turn. That is the person's own project configuration, but it is worth
  knowing.
- Hooks were not added. Axio's own session, service and quality records already capture
  start, tool use, exit codes and results; adding Claude hooks would process the same
  events twice, and installing them needs your approval.

## Session recovery

When the conversation a session continues no longer exists, Claude Code reports
`resume_target_not_found` ("No conversation found with session ID …", checked against
Claude Code 2.1.346). Axio now records the turn as failed with a plain explanation, says
it did not continue a different conversation, and points to starting a new session on
the task (the task's details, acceptance checks and last accepted result carry over).
Axio never uses `--continue`, and a test asserts it.

## Official sources consulted

- https://code.claude.com/docs/en/skills — frontmatter fields (`disable-model-invocation`,
  `argument-hint`, …), `$ARGUMENTS`; commands merged into skills.
- https://code.claude.com/docs/en/headless — skills in `-p` start with `/name`;
  `--resume <id>`; project hooks run in `-p` unless `--bare`.
- https://code.claude.com/docs/en/memory — `@` imports load with the importing file, up
  to four hops; keep each CLAUDE.md under about 200 lines.
- https://code.claude.com/docs/en/hooks — the event list (SessionStart, PreToolUse,
  PostToolUse, Stop, SessionEnd …).
- Installed version: `claude --version` → 2.1.346.

The other pages in the brief (best practices, sub-agents, MCP, CLI reference, settings
and the GitHub repositories) were not read in this change. Nothing was installed and no
repository content was sent anywhere.

## Not done (remaining limitations)

- **P1/P2 not built**: task-specific context selection with hashes and a context
  preview, a local handoff file, workflow history, productivity metrics, subagents and
  worktree isolation. The workflow card names the context kinds a workflow wants; Axio
  still attaches what it attached before (task, project instructions, previous result).
- **No measured time savings.** No baseline was recorded, so none is claimed.
- `/ax-init` in Axio is a read-only inspection; the Claude command of that name is the
  global skill `ax claude-skill --write` installs.
- The generated `.claude/CLAUDE.md` command table in adopted projects does not list
  `/ax-doc` and `/ax-finish` yet; the commands are still invocable.
- A missing conversation is explained, but Axio does not yet offer a one-click
  "start a new session with a handoff" on that turn.
