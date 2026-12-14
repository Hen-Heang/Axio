# Operations — ax-engineering-harness

Written from the repository on 2026-09-23. This is a learning and portfolio project;
there is no production service with users behind it.

## What discovery found

- package.json declares a "start" script — `apps/workbench/package.json` (the loopback launcher)

## How the CLI is distributed

There is no npm release. `install.sh` and `install.ps1` at the root build the CLI
from source and link it. Their own documented contract: they write to three places
and nowhere else — the source directory they build in, npm's global prefix (the `ax`
command), and the user's Claude configuration directory (the global `/ax-init`
skill, never overwritten without `--force`). They contain no credentials and ask for
none. Flags: `--ref`, `--install-dir`, `--source`, `--skip-skill`, `--force`.

`ax claude-skill` installs that same global skill on its own.

## Deployment

Axio (`apps/workbench`) is never deployed: it runs only on the person's machine, and
`npm run axio` builds if needed and starts it on `127.0.0.1` with a per-run access
secret. The only public surface is the static showcase (`apps/showcase`, see
`docs/showcase.md`), exported to plain files and published by uploading them with
`npm run showcase:publish` — never by a hosted build of this repository. It is live at
https://ax-engineering-harness.henheang.site (Vercel project `axweft-showcase`, no Git
integration) since 2026-11-30; publishing again is a deployment needing explicit
approval. A test fails if `apps/web`, `vercel.json`, `.vercel` or `.vercelignore`
reappears or any workspace declares a `vercel-build` script.

Until 2026-11-30 the public AX Engineering Console was deployed by a Vercel project
(`ax-engineering-harness-web`, root directory `apps/web`, Git integration on `main`).
The console was retired that day and is kept as the tag `archive/web-console-v0.3.0`.
The Vercel project was deleted the same day, at the owner's request, with all its
deployments: pushes no longer trigger builds, and ax-engineering-harness.henheang.site
now returns Vercel's `DEPLOYMENT_NOT_FOUND` page. The `henheang.site` domain and the
owner's other Vercel projects were not changed.

## Runtime configuration and credentials

**No source file in `harness/` or `packages/cli/` reads a configuration or secret
environment variable.** Axio reads only its own `AX_WORKBENCH_*` settings (access
secret, port, data home, test switches), never a credential. The only `process.env` uses are
`npm_lifecycle_event` in `packages/cli/src/invocation.ts` (to print the right
invocation in help text) and its counterparts in the CLI tests. The engineering
reference's content is compiled in, so there is nothing to configure at request time.

A gitignored `.env.local` exists at the root. It was not read, and nothing in the
three workspaces would consume it. `.gitignore` excludes `.env`, `.env.*`, and
`.vercel`. Never commit a value; never print one.

## Local commands

- `npm run dev` — builds core, then runs the console dev server.
- `npm run build` / `typecheck` / `lint` / `test` / `e2e` — per workspace, from root.
- `npm run check` — the full gate sequence. **~20 minutes; do not pipe it, since
  piping hides the real exit code.**
- `ax quality --execute` — the only thing that runs this project's declared gates.
  It is the person's decision, not a step of setup.

## Standing prohibitions

From `AGENTS.md` and this project's declared permissions, all `false`: no direct
push to `main`, no force push, no production deploy, no database write, no secrets
access. High-impact actions need human approval. The former Java/Spring trees under
`projects/` were moved out on 2026-11-30; do not bring them back without explicit
approval.

## Unknown

- Nothing recorded. The former question of who operated the deployed console was
  settled when its Vercel project was deleted on 2026-11-30.
- Distribution licensing beyond the root MIT `LICENSE` and `NOTICE` —
  **partly unknown**; see `.ax/context/domain.md`.
