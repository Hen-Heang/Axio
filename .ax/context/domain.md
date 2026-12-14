# Domain — ax-engineering-harness

The subject matter here is AI-assisted engineering itself. The "entities" are the
concepts the harness defines, each backed by a JSON Schema in `harness/schemas/`
and by definition data checked into `harness/`. Written from the repository on
2026-09-23.

## What discovery found

- Nothing. `ax init` looked for `domain/`, `src/domain/`, `docs/domain.md`,
  `GLOSSARY.md`, `docs/glossary.md` — none exist. The vocabulary below was read out
  of the schemas and definitions instead.

## The vocabulary

- **Project declaration** — a `.ax/project.yaml` describing one repository: name,
  mode, profile, context references, commands, tools, permissions, quality gates,
  limits. `project.schema.json`. `mode` is `single-repo`; multi-repo is not
  supported and must not be claimed.
- **Profile** — stack knowledge as data: which manifests identify it, which runner
  and command forms it supplies, its architecture assumptions and its limitations.
  `profile.schema.json`. Two exist: `nextjs-react` and `harness-tooling`.
- **Build system** — what a manifest is evidence *of* (`node`, `maven`, `gradle`).
  Detection is a filename lookup. It never proves a framework is installed, a
  wrapper exists, or a build succeeds. Ambiguity fails rather than picking one.
- **Agent** — a *role*, never a running process. Eight: `investigator`, `planner`,
  `backend-engineer`, `frontend-engineer`, `database-reviewer`, `security-reviewer`,
  `qa-reviewer`, `integration-reviewer`.
- **Skill** — a *procedure*. Ten: `investigate`, `plan-feature`,
  `implement-feature`, `debug`, `backend-review`, `frontend-review`, `sql-review`,
  `security-review`, `test`, `handoff`. Agent ≠ skill; this distinction is load-
  bearing and the engineering reference states it explicitly.
- **Adapter** — a vendor translation of shared instructions into vendor files.
  Two: `claude`, `codex`. Adapters are catalog data to core, never behaviour.
- **Capability** — a named permission in the policy matrix. Granted:
  `read_code`, `read_docs`, `github_read`, `database_metadata`, `run_tests`,
  `edit_worktree`, `create_branch`, `comment_issue_or_pr`, `create_pull_request`.
  Denied to every role: `database_write`, `direct_main_push`, `force_push`,
  `production_deploy`, `secrets_access`.
- **Quality gate / stage** — one step of the pipeline: `build`, `lint`, `typecheck`,
  `unit_tests`, `integration_tests`, `security`, `review`, `eval`,
  `human_approval`. A gate is *available*, *unavailable*, *disabled*, *manual*,
  passed, or failed — and unavailable is never reported as passed.
- **Workflow state** — a lifecycle position: `requirement`, `load-context`,
  `investigate`, `plan`, `implement`, `verify`, `review`, `evaluate`,
  `human-approval`, `pull-request`, `handoff`, `feedback`, with bounded retries and
  explicit failure paths.
- **Eval** — an assessment of agent *behaviour*, distinct from a test, which assesses
  software. One definition exists: `cancellation-support`.
- **Run record** — evidence of one execution: id, task, agent, profile, tools, files,
  duration, retries, gate results, eval result, status. Cost and tokens are optional
  and currently unmeasured. Stored under `.ax/runs/`, which is gitignored because
  runs are local evidence, not repository content.
- **Handoff** — a resumable summary: goal, completed work, status, changed files,
  decisions, blockers, failed attempts, next steps, validation.

## Rules that are easy to get wrong

- A definition existing does not mean anything runs. Validation, resolution, and
  `doctor` execute nothing.
- Configuration validation does not authorize command execution or tool access.
- Status labels are load-bearing: **Implemented**, **Experimental**, **Planned**.
  Runs, metrics, costs, evaluations, and production adoption are never invented, and
  static examples say "Demo" or "Example".
- "Backend-first learning, experimentation, and validation" is the honest framing of
  this project. Experimental areas are not described as established expertise.

## Unknown

- Distribution licensing beyond the checked-in MIT `LICENSE` and `NOTICE` —
  **partly unknown**; the original audit recorded the question as undecided and the
  preserved `projects/` trees were never relicensed. Ask before publishing.
