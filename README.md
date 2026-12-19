# AX Engineering Harness

A reusable engineering layer for reliable AI-assisted software development.

Context · Agents · Skills · MCP · Guardrails · Quality Gates · Evals

**Experimental / Learning Project — Foundation v1 + controlled local execution implemented.**

This backend-first project explores how human direction, context, reusable
procedures, controlled tools, verification, and evaluation improve AI-assisted
engineering. It builds on Java, Spring Boot, SQL, and PostgreSQL while learning
and validating agent harnesses, MCP, evaluation, and delivery practices.

## What works today

- Versioned JSON Schemas with generated TypeScript types for projects, profiles,
  agents, skills, policies, adapters, pipelines, workflows, evals, runs and handoffs.
- YAML validation, required gate-command checks, and explicit high-impact denials.
- Context-reference checks including missing files and symlink escape.
- Profile resolution against a built-in registry; unknown profiles fail.
- Composed multi-area profiles, supporting-evidence reporting, and affected-area
  analysis that decides which roles a change involves.
- Maven/Gradle/Node build detection at one explicit root, with Windows and POSIX
  wrapper forms. Ambiguous evidence fails instead of guessing.
- Eight roles, eleven procedures, a capability vocabulary, and two vendor adapters,
  with cross-definition checks that keep them coherent.
- Quality pipeline planning that keeps passed, failed, unavailable and unrun
  distinct, a lifecycle with bounded retries, eval scoring, and handoff checking.
- An installable `ax` command with `--help`, `--version`, and a usage exit code for
  anything it does not recognise, published from its own package so the library Axio
  consumes carries no CLI code.
- `ax init` creates a complete starter surface for Claude Code: entrypoint,
  conservative settings, project metadata, rules, ten `ax-` prefixed commands,
  seven role prompts, and a documentation index, while preserving existing files.
- `ax migrate` renames a workspace generated before the commands were namespaced,
  moving only files it can prove it wrote and preserving any that were edited, and
  adds the delivery commands to a workspace generated before they existed.
- **Controlled delivery.** `ax git` branches, commits exactly the named files and
  pushes that branch; `ax pr` opens a pull request under an approval bound to one
  repository, head, base and commit; `ax ci` reads checks for one exact commit;
  `ax deploy` starts a declared preview or approved staging deployment of a pushed,
  verified commit. Each previews by default and executes only a plan whose
  identifier matches a fresh re-plan. Force push, default-branch push, merge and
  production deployment have no execution path. See [delivery](docs/delivery.md).
- A global `/ax-init` skill for Claude Code, installed by `ax claude-skill --write`
  from a single repository-owned source, so no copy of it can drift.
- Profile confirmation for build systems that more than one profile could serve: a
  `package.json` alone no longer selects a stack, and an unconfirmed root says what
  it looked for instead of guessing.
- A read-only **engineering reference** inside Axio, under `/engineering`: an
  overview whose status labels come from the definitions, architecture and workflow
  diagrams with a full text alternative, pages for every building block, a
  configuration explorer, quality, evals, example runs, adoption with a stack
  simulator, and docs. It renders an allowlisted catalog, and tests assert it can reach
  no repository file. It replaced the public AX Engineering Console, retired on
  2026-11-30 (kept as the tag `archive/web-console-v0.3.0`).
- Browser verification of every Axio screen and engineering page at six widths, with
  automated accessibility checks in light and dark, run as part of `npm run check`.
- **Axio (Experimental, formerly Axweft and AX Workbench).** `npm run axio` starts a local-only AI
  development workspace on `127.0.0.1` and opens it. Capture a task, start a session
  from a prompt template generated from the harness skills (or your own), and talk to
  your installed Claude Code about it in read-only plan mode. You can also copy the
  prompt to any assistant and paste the reply back. Conversations, raw output and
  structured results, shown as unverified claims, stay with the task in a per-user
  data directory outside any repository. Claude Code is off until you turn it on. The
  workbench does not edit code, run checks or write to Git yet. See
  [Axio](docs/workbench.md).
- **Axio Work mode (Experimental).** A Work / Personal switch. Work's Home is *My TRDs*:
  WE-ADP tasks read through the WE-ADP MCP server, read-only and off by default, or
  imported by hand. Each TRD maps to a registered repository, opens as an ordinary
  Axio task, and has an acceptance-criteria verification table (tool, human and AI
  evidence kept apart; an AI statement never counts) and a Korean or English progress
  draft built only from recorded evidence. Evidence is bound to the requirement version
  it was recorded for, so a changed criterion needs fresh evidence. V2.6 adds local
  repository discovery in folders you choose and deterministic, reason-based repository
  suggestions for each TRD (you confirm every mapping), and one contextual next step per
  TRD. Tested with synthetic data only; the live connection has not been tested. See
  [Work mode](docs/axio-we-adp-work-mode.md), [the business workflow](docs/axio-business-workflow.md)
  and [repository matching](docs/axio-repository-matching.md).

The harness **runs the quality gates a project declares** through
`ax quality --execute`, and **carries out Git, pull request and deployment plans** a
person previewed through `ax git`, `ax pr` and `ax deploy`, each checking its
capability first. Those are the things it executes. Defining a role still starts no agent, no evaluation runs, no MCP
tool is connected, and the engineering reference itself runs nothing. Reporting is the default:
`ax quality` without `--execute` changes nothing. No production maturity or live
metrics are claimed.

## Architecture

```text
Human → AX Harness Core → Agent roles → Controlled tools → Software
                  ↑                                  ↓
                  └──── Feedback ← Verification ─────┘
```

Core owns the contracts and depends on nothing above it:

```text
            @ax-harness/core
          (schemas, profiles, policies,
           quality, workflow, evals, runs)
                    ▲
        ┌───────────┴───────────┐
   @ax-harness/cli       @ax-harness/workbench
      (the ax command)      (Axio, local only)
```

Adapters translate the neutral contracts for one client and are never the source of
truth for them:

```text
AX Harness Core → Codex adapter  → AGENTS.md
                → Claude adapter → CLAUDE.md, .claude/, /ax-init
```

Core contracts are vendor-neutral. Profiles describe stack conventions; agents
are roles; skills are procedures; tools provide capabilities; policies bound
access. Tests evaluate software; evals evaluate agent behavior.

`harness/core/**` imports nothing from `harness/adapters/**`. Which client workspace
an adoption writes is chosen by the CLI and passed to `planInit`, so a vendor pack
goes through the same planning — and the same refusal to overwrite — as every other
generated file.

## Installation

There is no npm release yet. Both installers build the CLI from source and link it,
and neither carries a credential of any kind.

```powershell
irm https://raw.githubusercontent.com/Hen-Heang/ax-engineering-harness/main/install.ps1 | iex
```

```sh
curl -fsSL https://raw.githubusercontent.com/Hen-Heang/ax-engineering-harness/main/install.sh | bash
```

They need Node 24 or newer, npm, and (when there is no local clone) git. Each one
checks its prerequisites, builds `@ax-harness/core` and `@ax-harness/cli`, links the
`ax` command, verifies `ax --version`, and installs the global `/ax-init` skill.
Running either again is safe: an existing skill file whose contents differ is
reported rather than replaced, and `--force` / `-Force` is what replaces it.

To develop the harness itself, see [development installation](#development-installation).

## Quick start

```sh
cd my-project
ax init            # propose an adoption; writes nothing
ax init --write    # create the files it listed
ax doctor          # what is declared, what exists, what could run
ax validate        # resolve the declaration and its context references
```

Then, from any repository:

```sh
claude
```

and inside Claude Code:

```text
/ax-init
```

The skill walks Claude through inspecting the repository, previewing the adoption,
initializing it, running `doctor` and `validate`, and writing project context from
evidence it can actually point at.

Once a project is initialized it has its own commands, all under the `ax-` prefix:

```text
/ax-task        Complete AX development cycle
/ax-plan        Create a bounded implementation plan
/ax-dev         Implement a requested change
/ax-debug       Diagnose and fix a bug
/ax-review      Review a code diff
/ax-ui-review   Review frontend/UI changes
/ax-verify      Run AX quality verification
```

### Every command

```sh
ax --help                 # the command list
ax --version              # from the package manifest
ax init [--write] [--profile <id>] [--name <name>] [directory]
ax doctor [path/to/.ax/project.yaml]
ax migrate [--write] [directory]
ax validate [path/to/.ax/project.yaml]
ax quality [path/to/.ax/project.yaml]
ax quality --execute      # the only command that runs a project's own commands
ax policy                 # the capability matrix, and which part is enforced
ax git --branch <b> --message <m> --file <path>... [--no-push] [--execute --plan <id>]
ax pr --title <t> [--body <b>] [--base <b>] [--execute --plan <id> --approved-by <person>]
ax ci [--commit <sha> | --branch <b>]
ax deploy [--target <id>] [--execute --plan <id> [--approved-by <person>]]
ax claude-skill [--write] [--force] [--config-dir <path>]
```

An unknown command or flag prints help on stderr and exits 2. A command that ran and
reported a failure exits 1.

## Development installation

Use Node.js 24 LTS and npm. Existing Java projects retain their own toolchains.
Run `npx playwright install chromium` once before the browser tests can run.

```sh
git clone https://github.com/Hen-Heang/ax-engineering-harness
cd ax-engineering-harness
npm ci
npm run build                 # core, CLI, and Axio
npm link --workspace @ax-harness/cli
```

`ax` is then the code in this checkout. Rebuild after editing it:

```sh
npm run build --workspace @ax-harness/cli
```

Test it from somewhere else:

```sh
cd ../some-other-project
ax --version
ax init
```

Remove or reinstate it:

```sh
npm rm -g @ax-harness/cli                  # uninstall
npm link --workspace @ax-harness/cli       # reinstall
```

Without linking, the CLI still runs from source in this checkout:

```sh
npm run ax -- init          # equivalent to `ax init`
npm run ax -- doctor
```

Run it that way and the CLI notices, and spells its own advice `npm run ax -- …`
rather than telling you to type a command you have not installed.

Repository verification:

```sh
npm run axio                # build if needed, start Axio on 127.0.0.1 and open it
npm run dev                 # develop Axio locally
npm run build               # core, CLI, Axio and the static showcase
npm test                    # core, CLI and Axio unit tests
npm run typecheck
npm run lint
npm run e2e                 # Axio and showcase browser tests, with accessibility checks
npm run showcase            # export the static showcase to apps/showcase/out/
npm run showcase:publish    # upload it to production (a deployment: approve each time)
npm run check               # build, typecheck, lint, test, e2e, in that order
```

`npm run axweft` and `npm run workbench` still work and are the same as `npm run axio`.

`check` runs the Harness typecheck, tests, and build, not legacy Java builds.

## Applying to another project

`ax init` proposes a starting point. It reads manifest names at the project root,
recommends a profile, and shows exactly what it would create — writing nothing until
you ask again with `--write`:

```sh
ax init /path/to/your-project
ax init --write /path/to/your-project
```

The directory is optional; without one it adopts the current directory, which is the
normal use: `cd my-project && ax init`.

`ax init` first inventories the project: which areas it has — frontend, backend,
database, tests, deployment, and the shape of the repository itself — with the paths
behind every finding, and an explicit `unknown` plus what it looked for where it
found nothing. Discovery is bounded to known manifest and configuration names at the
build roots it lists. It scans nothing recursively, reads no source file, excludes
environment and credential files outright, and runs nothing. What it reports is
evidence of layout, never a claim to have understood the codebase or what it is for.
See [the project inventory](docs/project-inventory.md).

The generated adoption includes the Harness declaration and context under `.ax/`,
the vendor-neutral `AGENTS.md`, and a conservative Claude Code starter pack under
`.claude/`: an entrypoint, settings, project metadata, four rules, seven `ax-`
prefixed commands, seven role prompts, and a documentation index. These are generic foundations
modelled on a mature team workspace; they do not invent the project's domain rules,
connect tools, start agents, or grant database access. Existing files are never
replaced, so an established `.claude/` workspace is preserved file by file.

It enables a gate where either the chosen profile or the project's own manifest
supplies a command for it, so the generated declaration describes the project and
validates immediately. A command read from the project — an npm script, a Maven
wrapper goal — is declared explicitly and wins over the profile default. Existing
files are never replaced: an `AGENTS.md` already present is left exactly as it is
and a template is written beside it for you to merge by hand.

Context starters follow the same evidence. `architecture`, `domain` and `database`
are always proposed; the other areas only where something was found, because a
frontend document for a project with no frontend is a file people learn to skip.
Each starter arrives carrying what discovery found and the paths behind it, then
the questions it could not answer — which you complete with verified project facts.
Every reference is optional, nothing reads them automatically, and `--write`
creates only the files that are missing.

It refuses rather than guesses in three cases. Two build systems in one root need
`--profile`. A directory name that cannot be a project name needs `--name`. And a
build system that more than one profile could serve needs something that actually
distinguishes them — for Node that is a declared dependency or a framework config
file, so a plain Express API is not adopted as a Next.js application. Each refusal
names what was looked for. An explicitly chosen profile is always honoured; where
nothing confirms it, that is reported rather than acted on.

### Generated Claude Code commands

Every AX command carries the `ax-` prefix. Slash commands share one flat namespace
with the client's own and with anything else installed, so a generic name is a name
AX does not own: it can collide, and where it does not, a developer still cannot tell
which of them answered. `/ax-something` says where the behaviour came from.

| Command | Purpose |
| --- | --- |
| `/ax-task` | Complete AX development cycle |
| `/ax-plan` | Create a bounded implementation plan |
| `/ax-dev` | Implement a requested change |
| `/ax-debug` | Diagnose and fix a bug |
| `/ax-review` | Review a code diff |
| `/ax-ui-review` | Review frontend/UI changes |
| `/ax-verify` | Run AX quality verification |
| `/ax-git` | Branch, commit and push safely |
| `/ax-pr` | Prepare and create a pull request |
| `/ax-deploy` | Plan and start a permitted deployment |

`/ax-task` never delivers anything: its hand-off ends at "Delivery: not executed" and
recommends `/ax-git`. The three delivery commands call the `ax` CLI rather than raw
git, gh or a provider CLI, and act only on a plan the person approved.

`/ax-task` is the default; it runs the whole cycle in order for one complete piece of
work, and the others are single stages of it for when that is all you want. It is a
staged procedure, not an autonomous loop: each stage finishes before the next begins,
and none of them runs in parallel with another.

Future AX commands follow the same convention — `ax-<purpose>`.

### Migrating a project adopted by an older version

`ax migrate` adds `/ax-git`, `/ax-pr` and `/ax-deploy` to a workspace generated by
0.2.0, updates its `/ax-task` and entrypoint if they are unedited, and never replaces
a file already at one of those paths.

Adoptions written by 0.1.0 carry the generic names `/dev-plan`, `/develop`,
`/debug`, `/code-review`, `/ui-review` and `/verify`.

```sh
cd my-project
ax migrate            # what would move; writes and removes nothing
ax migrate --write    # apply it
```

A skill moves only when its contents are a version AX generated, which is checked by
hashing the file rather than by trusting its name. One you edited is preserved
exactly as it is and reported as needing a person; nothing is replaced or removed on
the strength of living at a path AX once used. `ax doctor` mentions legacy commands
when it finds them, and does not fail the project over them — the declaration is
fine, and the client workspace is what is out of date.

To write the declaration yourself instead, use the
[current declaration](.ax/project.yaml) as a structural example, replacing commands
and context references with your own. Validate it from this checkout:

```sh
ax validate /path/to/your-project/.ax/project.yaml
ax doctor /path/to/your-project/.ax/project.yaml
```

`doctor` reports what is declared, what resolves on disk, and which gates could run,
then lists what is missing. It executes no project command, so it is safe to point at
a repository before you trust it.

`project.profile` must name a built-in profile. A profile may fill in commands the
declaration omits; commands you declare always win. Set `project.build_system`
when several build manifests sit in one root. See the
[configuration documentation](docs/project-configuration.md) for fields and limits,
[the project inventory](docs/project-inventory.md) for what discovery does and does
not do, and [profiles](docs/profiles.md) for the profile contract.

## Target profiles

| Profile | Status |
| --- | --- |
| `harness-tooling` — this repository's Node workspace | Implemented |
| `nextjs-react` — Next.js App Router on Node | Experimental |
| Multi-repository execution | Planned; rejected by current schema |

Profiles supply only commands a project reliably has. `nextjs-react` supplies only
build and security, because a Next.js linter is optional, no typecheck or test
script is scaffolded, and Playwright is never assumed. It has not been validated
against real Next.js projects. The `java-spring` and `fullstack` profiles were
removed on 2026-12-14, when the project's focus moved from Java to AI agent tooling;
see [profiles](docs/profiles.md).

## Roles, procedures and permissions

Eight roles (Investigator, Planner, Backend Engineer, Frontend Engineer, Database
Reviewer, Security Reviewer, QA Reviewer, Integration Reviewer) follow ten
procedures (investigate, plan-feature, implement-feature, debug, backend-review,
frontend-review, sql-review, security-review, test, handoff).

Two of the eight roles may change a file. None may write a database, push to the
default branch, force push, deploy to production, or read a secret. Opening a pull
request and deploying to staging require human approval, bound to the exact plan. Run `ax policy` to print the matrix
from the definitions themselves.

See [agents and skills](docs/agents-and-skills.md), [policies](docs/policies.md),
and [adapters](docs/adapters.md).

## Quality, workflow and evaluation

Gate outcomes keep **passed, failed, unavailable and unrun distinct**; a gate
nobody could run and a gate nobody did run have not passed, and a pipeline that
gates nothing does not report success. The lifecycle permits only declared
transitions, and a failure path is bounded by the project's declared retry limit.
Evals assess agent behavior rather than software: a missing criterion scores zero,
and forbidden behavior is disqualifying rather than a deduction. Run records must
declare whether they are an example or a real execution, and an unmeasured value is
absent rather than zero.

See [quality gates and evals](docs/quality-and-evals.md),
[workflow and handoff](docs/workflow.md), and
[the visualizations](docs/visualizations.md).

## Repository structure

```text
.ax/                  Repository configuration declaration
install.ps1           Windows installer: build, link `ax`, install /ax-init
install.sh            macOS and Linux installer, same responsibilities
harness/              Schemas, validation, resolution, registries, tests
harness/profiles/     Built-in profile definitions
harness/agents/       Role definitions
harness/skills/       Procedure definitions
harness/policies/     Capability vocabulary
harness/adapters/     Vendor entrypoint definitions, the generated `.claude/`
                      workspace, the global /ax-init skill source, and the
                      migration from the command names 0.1.0 generated
harness/quality/      Quality pipeline definition
harness/workflow/     Lifecycle definition
harness/architecture/ Architecture map definition
harness/evals/        Evaluation definitions
harness/runs/         Example run records, never real executions
packages/cli/         The `ax` command, its tests, and its stack fixtures
packages/reference/   The read-only engineering reference (catalog, views, UI), shared and pure
apps/workbench/       Axio, the local-only application and its engineering reference (never deployed)
apps/showcase/        The static public showcase: landing page and reference views, plain files only
docs/                 Architecture, audit, configuration, building blocks, plan
AGENTS.md             Shared instructions and preservation boundaries
CLAUDE.md             Claude Code adapter surface
HISTORY.md            Original dev-lab README
```

The four pre-harness Java/Spring projects that used to live under `projects/`
were moved out of this repository on 2026-11-30; they remain in git history. See
[the former project index](docs/legacy-projects.md).

Integrations and additional core capabilities arrive in their implementation
phases.

## Philosophy

Reliable AI-assisted engineering is not a better prompt. It is a chain, and it is
only as good as the weakest link in it:

```text
human intent          what is actually wanted, and what is out of scope
+ context             what is true about this repository, written down
+ AI execution        the change itself
+ guardrails          what may be touched, and what needs approval first
+ verification        commands that ran, with their real outcomes
+ review              somebody reading the diff as if a stranger wrote it
+ evaluation          whether the behaviour was right, not just the software
= work you can trust
```

The human stays responsible for product, architectural, security, deployment, and
business decisions. AX exists to make each of the other links explicit and checkable
— which is why an unrun gate is never a pass, a profile is never guessed, and a
generated file never replaces one somebody wrote.

## Safety philosophy

Least privilege, explicit tools, isolated work, quality gates, and human approval.
V1 declarations forbid main/force pushes, production deployment, DB writes, and
secrets access, and the capability vocabulary denies the same five to every role.
`ax init` generates those five denials closed, whatever the project turns out to be,
and the generated Claude settings deny reads of `.env`, private keys, `.ssh`, and
credential files, force pushes and hard resets, and direct `git push`, `git commit`,
`gh pr create`, `gh pr merge` and `gh workflow run` — so delivery goes through AX.

**Instructions are not a sandbox. A policy declaration is not OS isolation.** Of the
capability matrix, `run_tests` is enforced by `ax quality --execute`, and the
delivery capabilities by `ax git`, `ax pr`, `ax ci` and `ax deploy`; every other row
is a declaration nothing yet checks. None of it affects git or gh used outside AX. Everything runs with the permissions of the local user who started it. What
the harness does is make a risky action explicit and refuse to report an unrun check
as a passed one — not prevent an action at the operating-system level. Run
`ax policy` to see exactly which rows are enforced.

Profiles may only contribute commands; they cannot relax a permission or mark an
unsupplied gate as satisfied. Never put credentials in configuration; neither
installer contains one, and neither asks for one. The engineering reference only
includes explicitly allowlisted safe files.



### Unified local workspace

Start Axio with `npm run axio` (`npm run workbench` also works). The **Engineering**
reference, opened from Search (⌘K) or Settings → About, holds the read-only reference: overview, architecture and workflow,
agents, skills, profiles, policies and tools, quality gates, evals and example runs,
adoption, configuration and docs. These views describe the harness; they are not
evidence about your tasks. Axio is local only: never deploy it.

## Engineering reference and roadmap

The engineering reference renders an explicit allowlisted catalog built from the real
definitions, so it cannot drift from the harness. It reads no repository file, runs no
command, and records no execution, and tests enforce that. Gate execution lives in the
CLI, not here. Example runs and evals stay labelled as examples.

The public **AX Engineering Console** (`apps/web`) that first showed these views was
retired on 2026-11-30, when Axio took them over. Its last version is the tag
`archive/web-console-v0.3.0`, and [its documentation](docs/web-console.md) is kept as a
record. Its public role passes to the static [showcase](docs/showcase.md)
(`apps/showcase`), live at https://ax-engineering-harness.henheang.site: a product page
with real screenshots (synthetic data), features with their limits, an interactive demo
with no AI calls, a getting-started guide, a capability roadmap and the same reference
views, exported as plain files with no server, records or AI, and tested to stay that way.

The [implementation plan](docs/implementation-plan.md) tracks sixteen phases, all
implemented. Quality gate execution and recorded runs have since arrived. What
remains is the rest of execution: agent running, MCP connection, and policy
enforcement at the point of access, none of which exist yet.

See [architecture](docs/architecture.md), [audit](docs/repository-audit.md),
[the former project index](docs/legacy-projects.md), and
[history](HISTORY.md). This is an evolving learning project, not an expertise or
production-adoption claim.

## Licence

MIT — see [LICENSE](LICENSE).

That covers the work written for this project: `harness/`, `packages/cli/`,
`apps/workbench/`, `docs/`, `.ax/` and the root tooling. It does not extend to the learning projects that
lived under `projects/` in earlier history — `AuthHub/`, `heang-api-center/`,
`heang-dev-lab/` and `spring-boot-lab/` — which predate the harness and contain
material derived from tutorials and framework documentation. Those keep whatever
terms their original sources carry; [NOTICE](NOTICE) explains the boundary.
