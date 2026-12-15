# Axio: Git writes from the workbench (research)

> **Status (2026-12-15).** Research only. Nothing here is implemented, and nothing here
> changes a rule. Today [AGENTS.md](../AGENTS.md) says the workbench "never stages,
> commits, pushes or edits project files", and AX Core gives the workbench's actor only
> `read_code`, `read_docs` and `run_tests`. Every option below except C needs the owner's
> explicit decision first.

This is step 3 of the Axio build order ("Git writes"), reviewed on its own before any
code, as note 07 asks. It answers: can a person finish a task in Axio — branch, commit,
push, pull request — and what would that cost in authority and risk?

## What already exists

Axio would not need a new Git engine. AX Core already delivers changes, for the CLI
(`ax git`, `ax pr`; see [delivery.md](delivery.md)):

| Piece | Where | What it does |
| --- | --- | --- |
| Allowlisted Git | `harness/core/git/argv.ts` | A closed union of operations. The only writes are `switch-create`, `add` (exact paths), `commit` (message on stdin) and `push` (one `refs/heads/<b>:refs/heads/<b>`). No force, lease-force, delete, reset, rebase, checkout of a path, or amend can be built. |
| Plan | `planGitDelivery` (`harness/core/git/delivery.ts`) | Checks the root is the top level, no merge/rebase in progress, no conflicts, the default branch from evidence (never assumed `main`), a valid new working branch with an allowed prefix and not reserved, every file relative, inside the repo, not secret, ≤ 20 MiB, no private-key block, actually changed, and nothing else staged. Returns blockers and a **digest** of the plan. |
| Authorize | `harness/core/permissions/authorize.ts` | `create_branch`, `commit_worktree`, `push_working_branch` are each decided here. `direct_main_push` and `force_push` are evaluated on every plan and denied. |
| Execute | `executeGitDelivery` | Re-plans from the repository as it is now and refuses unless the digest matches, then switches, checks HEAD, stages exactly the selection, confirms the staged set, commits, confirms the commit holds exactly the selection, pushes, and confirms the remote ref. Nothing is rolled back; it reports the step it stopped at. |
| Pull request | `planPullRequest` / `executePullRequest` + GitHub adapter (`gh api`) | Needs `github_read` and `create_pull_request`, which requires a human approval bound to a digest of repository, head, base, commit, title and body. **AX has no merge operation.** |
| Records | `.ax/runs/delivery/` | Schema-checked records: operation, actor, digest, approval, branch, SHAs, paths, per-step status, PR number. No token, URL or absolute path. |

Two facts limit reuse as it stands:

- **The workbench's actor cannot deliver.** `WORKBENCH_CAPABILITIES` is
  `['read_code', 'read_docs', 'run_tests']`; the CLI's actor (`human-cli`) holds the
  delivery capabilities. Granting them to `human-workbench` is a core change and the
  rule change this review is about.
- **Delivery needs a project declaration.** `GitDeliveryRequest` takes a parsed
  `.ax/project.yaml` (`project`). A registered project without one — like a plain
  repository added to Axio — cannot be planned until it is adopted.

Axio already has the pattern this needs: quality gates run only on a click that carries
the digest of the exact plan the person reviewed. Delivery's plan → digest → re-plan →
execute is the same shape.

## Options

### A. Deliver from the Review view through AX Core

Review gets a **Deliver** section: the changed files (pre-selected from the changes
since the task's baseline), a branch name (suggested from the task, editable), a commit
message (suggested from the handoff, editable), and **Preview**. Preview calls
`planGitDelivery` and shows exactly what will happen, its blockers and the denied
capabilities. **Commit and push** sends the digest; the server re-plans and runs
`executeGitDelivery` as `human-workbench`, then writes the delivery record. A second,
separate approval opens the pull request.

- **Gains:** a task really ends in Axio. Every check the CLI has, plus the workbench's
  token, Host and Origin checks, with no new Git code.
- **Costs:** `human-workbench` gains `create_branch`, `commit_worktree`,
  `push_working_branch` (and later `create_pull_request`). The AGENTS.md sentence "never
  stages, commits, pushes" changes. Push uses the person's own Git credentials;
  a pull request needs `gh auth login`.
- **Risk:** a click in a local page now changes a remote. The digest stops a stale or
  altered plan, not a mistaken one. An assistant cannot reach the routes (the token is
  withheld from Claude sessions and terminals), but software already running as the
  person could, as with everything in Axio.
- **Effort:** medium. Routes, one Review section, tests with scratch repositories and a
  bare remote (the core tests already build those).

### B. Prepare the command, run it in a task terminal

Review shows the same selection and builds the exact `ax git` preview command (branch,
message and `--file` per path), with a copy button. The person pastes it into a task
terminal, reads the CLI's plan, and runs `--execute --plan …` themselves; then `ax pr`.

- **Gains:** no new authority at all: Axio only writes text into the clipboard. Uses the
  CLI's existing path and records.
- **Costs:** two copy-paste steps. The message must survive shell quoting (PowerShell
  and POSIX quote differently), so Axio must quote for the person's shell or write the
  message to a file. The CLI actor is `human-cli`, so the record does not say it came
  from Axio.
- **Effort:** low.

### C. Leave Git to the person's own tools

Status quo: the person commits in their editor or a task terminal. Axio already shows
changes, evidence and the handoff.

- **Gains:** nothing to build, nothing to secure.
- **Costs:** the task does not end in Axio, and none of AX's delivery checks apply to
  what is typed by hand.

### Compared

| | A. Deliver from Review | B. Copy the `ax git` command | C. Own tools |
| --- | --- | --- | --- |
| Ends a task inside Axio | Yes | Almost (one paste per step) | No |
| New authority for Axio | Branch, commit, push (later PR) | None | None |
| AGENTS.md change | Yes | No (copy is text) | No |
| Core change | Grant capabilities to `human-workbench` | None | None |
| AX checks applied | All | All | None |
| Needs a declaration | Yes | Yes | No |
| Effort | Medium | Low | None |

## Recommendation

1. **B now.** It needs no rule change, reuses the CLI exactly, and the task terminals
   make pasting cheap. It also shows, with real use, whether the selection, branch and
   message Axio proposes are right before Axio is trusted to act on them.
2. **A later, by decision,** in two steps: first **Preview only** (`planGitDelivery`
   only reads, but it also authorizes each action, so until the capabilities are granted
   the preview shows a `capability` blocker beside the real plan and its other blockers);
   then **Commit and push** once the owner grants the capabilities. The pull request comes
   last, as its own approval.
3. **Never:** merge, push to the default branch, force push, amend, or delivery started
   by an AI turn. These are denied by core today and must stay so.

```mermaid
flowchart LR
  R[Review: files since baseline] --> S[Selection, branch, message]
  S --> B1["B: copy ax git command"] --> T[Task terminal] --> CLI["ax git → plan → --execute"]
  S -.-> P["A1: Preview (planGitDelivery, reads only)"]
  P -.->|digest| X["A2: Commit and push (decision needed)"] -.-> PR["Pull request (separate approval)"]
```

## Decisions for the owner

- **Which option:** B now and A later (recommended), A directly, or C.
- **For A:** grant `human-workbench` `create_branch`, `commit_worktree` and
  `push_working_branch`, and change the AGENTS.md sentence. Separately: `create_pull_request`.
- **Projects without a declaration:** offer adoption first (`ax init`), or keep delivery
  for adopted projects only.
- **Branch and message defaults:** branch from the task (`feat/<task-slug>`), message
  from the handoff summary; both always editable.
- **Shell quoting for B:** quote for the person's shell, or write the message to a file
  in the data home and pass the file (the CLI would need `--message-file`).
