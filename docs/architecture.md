# AX Engineering Harness architecture (v1)

Status: experimental learning project. Phases 1–16 of
[the implementation plan](implementation-plan.md) are implemented.

**Implemented:** the contracts, and the code that reads them — schemas and generated
types, configuration loading and validation, profile resolution and build-system
detection, the capability and database policies, quality planning, quality
*execution*, workflow, evals, run records, handoff checks, the `ax` CLI, the Claude
and Codex adapters, and the console.

**Not implemented:** agent execution, MCP connection, and policy enforcement at the
point of access. The only thing in this repository that runs a command is
`executeQualityPlan`, reached through `ax quality --execute`. Everything else —
validating, resolving, planning, deciding — is computation over declarations.

The Harness is a vendor-neutral engineering layer. Its lifecycle is:

Requirement → Load instructions → Retrieve context → Investigate → Plan →
Implement → Verify → Review → Evaluate → Human approval → PR / CI → Handoff →
Feedback.

## Packages

Four npm workspaces. The dependency direction is the architecture:

```text
                    @ax-harness/core            harness/
                  (schemas, profiles, policies,
                   quality, workflow, evals, runs)
                            ▲
        ┌───────────────────┼────────────────────┐
 @ax-harness/cli    @ax-harness/reference          │
 (the ax command)   (engineering reference:        │
  packages/cli       catalog, views, UI; pure)     │
                    packages/reference             │
                            ▲                      │
                            └──────────┬───────────┘
                              @ax-harness/workbench
                              (Axio, local only)
                                apps/workbench
```

Core depends on neither. Both depend on core. A vendor surface reaches core as an
argument the CLI passes, never as an import core makes.

## Boundaries inside the core

| Area | Owns | State |
| --- | --- | --- |
| `harness/schemas` | 13 portable, versioned JSON Schemas. Authoritative. | Implemented |
| `harness/config` | Bounded YAML loading, declaration and post-resolution validation, generated types. No execution, no provider dependency. | Implemented |
| `harness/core/context` | Reference existence, regular-file and project-root containment checks. Metadata only; contents are never read. | Implemented |
| `harness/core/profiles` | Registry, resolution, composition, confirmation signals, affected-area analysis. | Implemented |
| `harness/core/buildsystem` | Manifest detection, runner and wrapper selection, platform command forms. | Implemented |
| `harness/core/permissions` | Capability vocabulary, role matrix, authorization decisions. | Implemented (decisions only) |
| `harness/core/database` | The five-operation, four-environment safety matrix; the tool-call boundary. | Implemented (decisions only) |
| `harness/core/quality` | Pipeline planning, and the one execution path. | Implemented |
| `harness/core/workflow` | The twelve lifecycle states, transitions, bounded retries, failure paths. | Implemented |
| `harness/core/evals` | Eval definitions and scoring. | Implemented |
| `harness/core/observability` | Run records and their local persistence. | Implemented |
| `harness/core/handoff` | The handoff contract and its checker. | Implemented |
| `harness/core/init`, `inventory`, `doctor`, `manifest`, `capability`, `execution` | Adoption planning, layout discovery, diagnosis, manifest reading, command parsing and running. | Implemented |

Definition data sits beside the code it describes, under `harness/profiles/`,
`agents/`, `skills/`, `adapters/`, `policies/`, `evals/`, `quality/`, `workflow/`,
`architecture/` and `runs/`. It is schema-validated when its registry loads, so a
malformed definition fails at import rather than resolving into a project.

## The adapter boundary

```text
AX Harness Core → Codex adapter  → AGENTS.md
                → Claude adapter → CLAUDE.md, .claude/, /ax-init
```

The line is between data and code. `adapters/<id>/adapter.json` is catalog data,
exactly like a profile: core's registry loads it so the console and the policy checks
can see it. `adapters/claude/pack.ts` is behaviour — the text of somebody's workspace
and the rules it carries — and core importing that would mean the module owning the
vendor-neutral declaration also decided which assistant a project uses. That choice
belongs to whoever composes the two, which is the CLI.

## The execution boundary

This is the boundary most easily overstated, so it is stated exactly.

- **Quality gates run.** `executeQualityPlan` spawns the commands a project declares,
  after `authorizeExecution` spends the `run_tests` capability. It is reached only
  through `ax quality --execute`.
- **Delivery runs, through two process boundaries only.** `core/execution/program.ts`
  starts `git` or `gh`, and nothing else, with an argument vector and never a shell.
  Git operations come from a closed union in `core/git/argv.ts`, which has no
  force, delete, reset, rebase or amend. `ax git`, `ax pr`, `ax ci` and `ax deploy`
  each rebuild their plan at execution time, compare its digest with the one the
  preview printed, and decide every action with `authorize`. The GitHub host and the
  GitHub Actions deployment provider are adapters under `harness/adapters/github/`,
  which core defines interfaces for and never imports. Production deployment is
  denied and has no execution path. See [delivery](delivery.md).
- **Validation is not authorization.** Validating a declaration is not resolving a
  profile, passing a gate, authorizing a tool, executing an agent, or approving a
  deployment. `ax validate`, `ax doctor` and `ax init` execute nothing; detection
  reads manifests as text and never evaluates them.
- **Agents do not run.** Eight roles and eleven procedures exist as definitions. A role
  is a role. Defining several implies no parallel execution and provides none.
- **The database contract has no connector behind it.** The matrix, the
  metadata-only ceiling and the tool-call boundary all decide; none of them opens a
  connection, reads a credential, builds a statement or starts a process, and a test
  asserts against the source that they import nothing that could. The harness has no
  MCP client and sits in no client's call path, so the boundary constrains a caller
  that asks it, and the adapter check fails a command rather than stopping a call.
- **Policy is a boundary only inside AX.** The capability matrix is enforced where
  an AX command acts: `ax quality --execute` and the delivery commands. It does not
  reach a tool used outside AX; `git push` in a shell is unaffected. Every other row
  describes intent, and enforcement for those is planned.

A gate that is unavailable, disabled, or unrun is reported as such, never as passed.

## Engineering reference boundary

`packages/reference/src/lib/catalog.ts` is an explicit allowlist. A definition not turned into
an entry there cannot reach the browser. Displayed source is serialized from the loaded
definition rather than read from a path, so there is no file path a request could
influence. The engineering reference performs no filesystem access at request time and
exposes no server action that could read arbitrary repository files. It sits behind
Axio's local access guard; there is no public deployment. The public console that
first rendered this catalog (`apps/web`) was retired on 2026-11-30 and is kept as the
tag `archive/web-console-v0.3.0`.

The harness reaches the filesystem in its loader, resolver and detection helpers, so
a client component importing it would drag `node:fs` into the browser bundle.
Scanning for direct references would miss that, because the offending import can be
two modules away. A test in Axio therefore walks its `app/`, `lib/` and
`components/` and the reference package's `src/`, follows local and
`@ax-harness/reference/…` imports transitively, and asserts that no client component
can reach the harness, `lib/server` or a Node built-in — even through another module.
Type-only imports are ignored, because TypeScript erases them. The reference package's
own test asserts that nothing in it references a filesystem API.

Legacy configuration, environment files, credentials and local run artifacts are
outside the catalog by construction. Recorded runs persist to `.ax/runs/`, which is
gitignored; only `kind: "example"` records may ship in the built-in catalog, and the
registry refuses a recorded one.

## Reuse

The TypeScript core has no Spring, React, Next.js, or model-provider dependency.
Stack-specific concepts belong to profile definitions. Agent roles represent workers;
skills represent procedures. Multiple roles do not imply parallel workers.

Configuration and schemas are vendor-neutral even though this tooling implementation
uses Node.js. The Java/Spring learning projects that once lived under
`projects/` were moved out of the repository on 2026-11-30.

Resolution writes only into `commands`; every other section is copied verbatim, which
makes "a profile cannot relax policy" structural rather than a convention.

## How these rules hold

They are checked, not asserted. A comment saying core is vendor-neutral is not
evidence that it still is, and an import added two modules away breaks a rule
silently while the build keeps working.

- `harness/tests/boundaries.test.ts` — core imports adapter definitions, never
  adapter behaviour, and names no vendor directory.
- `packages/cli/tests/boundaries.test.ts` — the CLI/core direction.
- `apps/workbench/tests/boundary.test.ts` and `catalog.test.ts` — the local-only and
  engineering reference boundaries, including that no public deployment returns.
- `harness/tests/schema-types.test.ts` — generated types must not drift from the
  schemas. Regenerate with
  `npm run generate:types --workspace @ax-harness/core`; never edit
  `harness/config/*.generated.ts` by hand.
- `harness/tests/agents.test.ts` — the registry refuses definitions that contradict
  each other, and the five denied capabilities match the five permissions the project
  schema forces to `false`.

## Verification

`npm run check` runs the whole sequence: build core → build CLI → typecheck → lint →
test → build web → Playwright. It takes roughly twenty minutes; run it unpiped, since
piping hides the exit code. Browser coverage is Chromium only, at desktop, tablet,
428px and narrower widths; Firefox and WebKit are unverified. Legacy projects are
excluded from workspace builds and tests, and their builds have never been shown to
pass.
