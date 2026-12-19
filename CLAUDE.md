# AX Engineering Harness — Claude Code entrypoint

@AGENTS.md

This is an adapter entrypoint. The shared, vendor-neutral rules live in AGENTS.md and
the canonical procedures in `harness/` (skills in `harness/skills/`, workflows in
`harness/core/workflow-commands/`). This file only adds what is specific to Claude Code.

- Current state: `docs/workbench.md` (Axio) and the `docs/axio-*.md` page for the area
  you touch. Read them only when the task needs them; they are not imported here.
- `docs/claude-handoff.md` and `docs/phase-*-handoff.md` are history, not instructions.
- Workflows: `/ax-task`, `/ax-debug`, `/ax-review`, `/ax-verify`, `/ax-ui-review`,
  `/ax-doc`, `/ax-finish` (see `.claude/skills/`). `docs/axio-workflows.md` explains them.
- Respect nested `AGENTS.md` files (for example `apps/workbench/AGENTS.md`).
