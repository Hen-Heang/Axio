# Architecture — ax-engineering-harness

This repository is the AX Engineering Harness itself: a vendor-neutral engineering
layer for AI-assisted software development, plus the CLI and web console that ship
with it. It is a learning and portfolio project, not a product with production
adopters. Written from the repository on 2026-09-23.

## What discovery found

- a README describes this repository — `README.md`, `packages/cli/README.md`
- an architecture document is checked in — `docs/architecture.md`
- a documentation directory exists — `docs/`
- an apps/ directory suggests several deployable units — `apps/`
- a packages/ directory suggests shared internal libraries — `packages/`
- package.json declares workspaces, so this is a monorepo — `package.json`

## Modules, and what each one owns

An npm workspace root (`package.json`) with exactly three members. Everything else
at the root is documentation, installers, or preserved legacy code.

- `harness/` — `@ax-harness/core`. The vendor-neutral library, and the only place
  reusable concepts live. `harness/schemas/` holds 13 JSON Schemas and is the
  authoritative contract; `harness/config/*.generated.ts` is generated from them and
  is not edited by hand. `harness/core/` holds the behaviour, one directory per
  concern: `profiles`, `buildsystem`, `permissions`, `database`, `quality`,
  `workflow`, `evals`, `observability`, `context`, `init`, `inventory`, `doctor`,
  `manifest`, `capability`, `execution`, `handoff`, `agents`, `architecture`.
  Definition data sits beside it as JSON under `harness/profiles/`, `agents/`,
  `skills/`, `adapters/`, `policies/`, `evals/`, `quality/`, `workflow/`,
  `architecture/`, `runs/`. `harness/index.ts` is the single public export surface.
- `packages/cli/` — `@ax-harness/cli`. The `ax` command, one file per subcommand in
  `src/commands/`: `init`, `doctor`, `validate`, `quality`, `migrate`, `policy`,
  `claude-skill`. It is the only place that turns core results into terminal output.
- `packages/reference/` — `@ax-harness/reference`. The engineering reference shared by
  Axweft and any static showcase: `src/lib/` (catalog allowlist, definitions, graphs,
  simulation), `src/components/` (console building blocks, shadcn-style primitives) and
  `src/views/` (one per reference page, taking the `base` path it is mounted at). Pure:
  no server code, no filesystem access at run time.
- `apps/workbench/` — `@ax-harness/workbench`, **Axweft**, the only application.
  Next.js 16 App Router, local only (`127.0.0.1`, per-run access secret, never
  deployed). The workspace screens read and write the person's own records; the
  read-only engineering reference under `/engineering` renders views from
  `@ax-harness/reference`, never the filesystem. The public console
  (`apps/web`) was retired on 2026-11-30 and is the tag `archive/web-console-v0.3.0`.

## Decisions that shape everything else

- **Core depends on neither the CLI nor Axweft; both depend on core.** Core may
  import adapter *definitions* (`adapters/*/adapter.json`, catalog data) but never
  adapter *behaviour*. This is enforced by `harness/tests/boundaries.test.ts` and
  `packages/cli/tests/boundaries.test.ts`, not merely asserted in prose.
- **Stack assumptions live in profile data, never in core.** Two profiles exist:
  `nextjs-react` and `harness-tooling`. `java-spring` and `fullstack` were removed
  on 2026-12-14.
- **JSON Schema is authoritative; TypeScript types are generated from it.**
  `npm run generate:types --workspace @ax-harness/core` regenerates them, and
  `harness/tests/schema-types.test.ts` fails on drift.
- **Validation never executes anything.** Resolving a profile, planning quality, and
  running `doctor` are filesystem lookups. Commands run only under
  `ax quality --execute`.
- **The engineering reference renders a compiled allowlisted catalog.** There is no
  request-time filesystem access in it and no server action that could read arbitrary
  repository files; `apps/workbench/tests/catalog.test.ts` enforces that.
- **Agent means role; skill means procedure.** Eight agent definitions and ten skill
  definitions exist as data. Definitions do not mean agents run.

## Where the fuller reference lives

`docs/architecture.md` is the canonical architecture document and goes deeper than
this file: the per-area ownership table, the adapter boundary, the execution
boundary, the public content boundary, and the tests that hold each rule in place.
It was rewritten on 2026-09-23 and is current through phase 16. This file stays the
short orientation an agent reads first.
