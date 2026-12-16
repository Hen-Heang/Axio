# Axio Phase 4C — architecture proposals

Status: **Proposal only. Nothing here is implemented, and nothing here may be built
until the owner approves the specific proposal.** Each one is written against the
boundaries in the repository's `AGENTS.md` (task terminals, the manual `claude` turn,
project files) and says which boundary it would change, if any.

Ground rules carried into every proposal:

- A request never chooses a program, its arguments, a folder or the environment.
- Nothing starts without a click by the person, and nothing loops.
- API keys and the workbench token are withheld from every child process.
- Terminal output stays in memory, is never written to disk and is never sent to a model.
- No state claims success, completion or progress that Axio did not observe from a
  provider's own structured report. An idle prompt or a zero exit code proves nothing.
- Localhost only, token and origin checks, registered project roots checked again.

---

## 1. Quick project session without a formal task

**Problem.** Every terminal belongs to a task, so a quick look at a project means
creating a task first.

**Proposal.** A *scratch task* per project, created on demand rather than a new kind of
terminal owner:

- **Project page and workspace action:** *Open a terminal in this project*.
- **The scratch task:** created on first use, titled *Scratch — {project}*, phase
  `investigate`, marked `scratch: true`.
- **Where it appears:** hidden from task lists by default; shown in the sidebar's Sessions
  under its project.
- **What doesn't change:** the existing TerminalManager, limits (4 per task, 12 in all),
  folder check, environment filter and SSE stream. Only the store gains a flag.
- **Clean-up:** the scratch task can be archived or turned into a real task (rename, add
  acceptance checks) in one step.

**Why not task-less terminals:** keying terminals by project would duplicate the
limits, the feed and the folder check, and would need a second ownership path in
`lib/server/terminals.ts`. A flagged task reuses all of it.

**Boundary impact:** none. It's still a click, still the person's shell, still the
registered root.

**Decision needed:** whether a scratch task counts in task lists and the Home feed.

---

## 2. Direct Claude Code launch

**Today.** Axio starts `claude` itself only for the manual, read-only conversation turn:
a fixed argument vector, the prompt on stdin, keys withheld. In terminals, Claude Code
is listed as a command the person copies and types. `AGENTS.md`: *Claude is not started
in a terminal by the workbench.*

**Proposal (requires changing that sentence).** A *Launch in terminal* item that opens a
**new** task terminal whose program is fixed by the server:

- **Program and arguments:** the server resolves the program from `PATH`, as it resolves
  the shell today. The arguments are a constant, `[]` (interactive), with no flags at all.
  In particular no `--dangerously-skip-permissions`, `--permission-mode`, `bypassPermissions`
  or `acceptEdits`. Claude Code's own permission prompts then appear in the terminal and
  the person answers them.
- **Environment:** the existing filter (keys and token withheld) plus `AXIO_TERMINAL=1`.
  The person's own Claude login is used, so no credentials pass through Axio.
- **Request:** the request body is `{ taskId, kind: 'claude' }`. `kind` is checked against
  a fixed allowlist, so it chooses an entry and never a string that becomes a command.
- **What Axio doesn't do:** it never types into the terminal, never sends a prompt and
  never restarts on exit.
- **Display:** the session is labelled *Claude Code* with the process states only
  (*Running*, *Exited · code N*, *Exited · stopped*). No activity state (see §5).
- **Settings:** a per-installation switch, **off by default**, so turning it on is a
  visible decision.

**Risk.** An interactive agent runs as the person, with the person's permissions, in
the project root. This is the same exposure as the person typing `claude` in the shell,
but one click easier to reach. That is why the switch is off by default.

**Decision needed:** the `AGENTS.md` change itself, and whether the switch is per project.

---

## 3. Direct Codex CLI launch

The same design as §2, with program `codex` and arguments `[]`:

- **Approval mode:** none of `--full-auto`, `--dangerously-bypass-approvals-and-sandbox`
  or `-a never`, so Codex's own default approval mode and sandbox apply.
- **Version check:** if an installed version's default would skip approvals, Axio refuses
  to launch and says why. It checks `codex --version` against a known-safe list kept in
  profile data, not code.

**Decision needed:** the same as §2, plus who maintains the version list.

---

## 4. Direct Gemini CLI launch

The same design as §2, with program `gemini` and arguments `[]`:

- **Approval mode:** never `--yolo` or `--approval-mode=yolo`, so Gemini CLI's own
  confirmation prompts apply.
- **Credentials:** Gemini CLI reads `GEMINI_API_KEY` from the environment. That key is
  withheld like every other key, so the person signs in with Gemini CLI's own login
  instead. If they rely on the key, the launch fails visibly. Axio does not pass it
  through.

**Decision needed:** the same as §2, plus whether to allow a key passthrough at all
(recommendation: no).

---

## 5. AI activity and approval indicators

**Constraint.** Axio does not read terminal output and must not guess from it. Shell
inactivity, a prompt character or an exit code are not evidence of *waiting*, *needs
approval* or *done*.

**What can be shown honestly, by source:**

| Source | Signal | Shown as |
| --- | --- | --- |
| Terminal process (today) | running, exited with code, stopped | *Running*, *Exited · code N*, *Exited · stopped* |
| Axio's own manual `claude` turn (today) | the session record: running, idle, failed, cancelled | *Responding*, *Response finished* (never *Task complete*) |
| Task lifecycle (today) | phase `approval` recorded by the person's action | *Needs your approval* |
| A provider's documented, structured event stream | e.g. a JSON event that names a permission request | *Waiting for permission*, labelled with the provider |

**Proposal.**

- **Today's sources:** keep the first three rows. A parallel effort on one status
  vocabulary (`lib/session-status.ts`) already follows these rules: a shell process shows
  as *Shell running*, never as an agent working. The terminal labels should be unified
  with it before either merges.
- **Provider events (fourth row):** only through a launch that Axio itself starts (§2–4)
  **and** a provider interface documented to emit structured events, read from a separate
  machine channel, never parsed from the terminal's screen text.
- **Unsupported providers:** if a provider offers no such channel, its session shows
  process states only. Nothing is inferred.
- **Look:** an indicator always has a text label and a shape, never colour alone.
  *Waiting for permission* is the only amber state, so it stands out.

**Decision needed:** whether provider event channels are acceptable at all. Reading a
structured event stream is reading the agent's output, even if not the screen.

---

## 6. Provider-supported conversation resume

**Today.** Axio's manual turns keep their own records. It never reads a client's
transcript or credential files (`AGENTS.md`).

**Proposal.** Resume only through the provider's documented resume interface, with an
identifier Axio itself received:

- **Claude Code:** Axio's manual turn already receives a session id in its structured
  result. A *Resume in terminal* action (only with §2 approved) would launch
  `claude --resume <id>`, where `<id>` is that recorded id, validated against its
  documented format. Axio never lists or opens `~/.claude` to find sessions.
- **Codex and Gemini:** the same pattern if and when their documented interfaces return a
  resumable id to the launcher. Otherwise there is no resume, and the person types the
  provider's own resume command in a shell.
- **The id:** recorded in the session record, never in a URL query.

**Decision needed:** whether resume adds enough over the person typing `claude --resume`
themselves.

---

## 7. Git worktree isolation

**Problem.** Several terminals or agent sessions on one task share one working tree.
Parallel changes collide, as happens when two sessions edit the same repository.

**Proposal.** An optional *isolated worktree* per task:

- **Creation:** one click, *Isolate this task*. The server runs a fixed command,
  `git worktree add <root>/.axio-worktrees/<taskId> -b axio/<taskId>`. The task id is
  validated and the path stays inside the project root after a realpath check.
- **Registration:** the worktree becomes the task's root for terminals and the Code
  view. The registered project root stays the boundary that is checked.
- **Git ignore:** `.axio-worktrees/` is added to `.git/info/exclude` (local, not
  committed) so worktrees never show as untracked files.
- **Removal:** an explicit *Remove worktree* runs `git worktree remove` without `--force`,
  so uncommitted work blocks removal and the person decides.
- **Not included:** no automatic merge, rebase, commit or push. Review and integration
  stay where they are today (copied commands, the person's own client).

**Boundary impact.** This is a Git write by the workbench. `AGENTS.md` today says it
*never stages, commits, pushes or edits project files*; a worktree add edits `.git`.
That needs an explicit change. It's the same class of decision as the Git writes
researched in PR #52.

**Decision needed:** approve Git worktree writes, and where worktrees live (inside the
root as proposed, or a sibling folder).

---

## 8. Future WE-ADP task adapter

Refines the Phase 7 design in [axio-terminal-workspace.md](axio-terminal-workspace.md).

- **Interface:** read only, behind a `TaskSource` interface: `list`, `get`, `search`.
  There are no write methods, so changing an external status is not expressible.
- **Tasks:** external tasks are copied into Axio as ordinary tasks with an
  `external: { source, id, url }` reference, so terminals, limits and project roots work
  unchanged. Opening a terminal never requires the adapter (a manual task always works).
- **Authentication:** the person's own token in the person's own configuration outside
  the repository, never in Axio records, never sent to a model. Until approved, only
  a synthetic fixture source exists.
- **Endpoints:** no connection to company systems or private MCP endpoints from this
  personal installation.
- **Guided orchestration (Phase 8):**
  - Axio proposes the next step from the task's own records.
  - The person runs it, in a terminal they opened or a manual turn.
  - Axio records what the person reports.
  - Every external status change stays a manual action in the external system, with
    Axio showing the text to paste.

**Decision needed:** the external system, its read API, and where the person's
credential lives.

---

## Suggested order

1. §1 scratch task: no boundary change.
2. §5 today's sources: no boundary change; unify with `lib/session-status.ts`.
3. §7 worktrees: the boundary change is narrow and solves a real collision.
4. §2–4 launch, each behind its own off-by-default switch. Then §6 resume for Claude only.
5. §8 only with a named external system and approved credentials.
