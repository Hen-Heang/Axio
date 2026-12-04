# Showcase (Experimental)

`apps/showcase` (`@ax-harness/showcase`) is the public face of the project: a landing
page for Axio and the read-only engineering reference, published as plain files.
Axio itself is never hosted; this site describes it.

## What it is

- A Next.js app built with `output: 'export'`, so `next build` writes static HTML,
  scripts, styles and images to `apps/showcase/out/` and nothing runs on a server.
- `/` — the product introduction: hero, real screenshots behind tabs, problems and
  benefits, the features, the task lifecycle with what is and is not supported, the
  security model, getting started and a status summary.
- `/features/` — each capability's problem, operation, output and current limits.
- `/demo/` — an interactive walk through one synthetic task (nine steps, reset). It holds
  a few values in component state; no request, storage or AI call is involved.
- `/getting-started/` — prerequisites, CLI installation and local Axio setup.
- `/getting-started/adopt/` — adopting an existing repository: preview, write, doctor,
  validate, quality preview, context and troubleshooting.
- `/getting-started/foundations/` — the backend fundamentals to own before leaning on AI,
  with exit tests, skill levels and a study loop.
- `/getting-started/follow-request/` — a fictional expense approval traced through every
  layer, its failure cases, a guarded update for concurrent approvals and a sandbox plan.
- `/getting-started/debugging/` — a seven-step debugging method, reading a stack trace and
  where to look first in a Spring and MyBatis application.
- `/getting-started/codebase/` — a reading order for an unfamiliar codebase, where shared
  request handling lives, a ticket-to-SQL routine and read-only onboarding prompts.
- `/getting-started/work-prompts/` — copyable prompts for everyday work and a four-point
  rubric for judging an assistant’s answer.
- `/getting-started/daily-git/` — a runnable Git sandbox, a fictional Spring/MyBatis
  trace, and the path from acceptance criteria to a staged diff.
- `/getting-started/own-decisions/` — which decisions stay with the developer, thinking
  before asking, hypothesis-led debugging, and an acceptance gate for generated code.
- `/getting-started/task-brief/` — writing a bounded task brief, with a copyable template.
- `/getting-started/review/` — reviewing an AI change: checklist, diffs, recorded
  evidence, an independent review, describing the change, drift recovery and handoff.
- `/getting-started/trace-feature/` — tracing a fictional Spring Boot/MyBatis request
  from controller to SQL, spotting dead code, and debugging an empty list.
- `/getting-started/commands/` — adoption, verification, policy and delivery commands,
  plus how Claude Code skills are installed and invoked.
- `/roadmap/` — the capability matrix (Implemented, Experimental, Planned only).
- `/reference/…` — the fifteen views of the engineering reference from
  `@ax-harness/reference`, mounted at `/reference` instead of Axio's `/engineering`,
  with every configuration entry prerendered, breadcrumbs and section tabs.
- `robots.txt`, `sitemap.xml`, `icon.svg` and `og.png`; every page has its own title,
  description and a canonical address on the production domain.

The guides and their layout live in `@ax-harness/reference`, so Axweft shows the same
pages under `/engineering/guides`. `guides/*` holds each guide's content,
`components/docs/` the shell (a grouped sidebar that becomes a disclosure menu in narrow
space, an "On this page" outline in wide space, and previous/next links in sidebar
order), and `styles/docs.css` the typography. A guide never writes an address: it builds
every link from the `GuideLinks` the app passes in, which the showcase defines in
`components/docs-nav.ts`. The install page stays here, because only the showcase needs
it. The layout follows the width of its container rather than the window, so it fits
beside Axweft's sidebar.

Product statements live in one file, `apps/showcase/lib/content.ts`, so the pages cannot
disagree; each was checked against `docs/workbench.md` and the source when written.
The theme is system, light or dark, stored per browser in `localStorage` and applied
before first paint by an inline script (`components/theme-script.ts`).

### Screenshots and images

`public/screens/*.jpg` are captures of the real Axio production build, in light and
dark, made by `apps/showcase/scripts/capture-screens.mjs`. The script starts Axio on
127.0.0.1 with a throwaway data home under `/tmp/axio-demo`, registers two generated
demo repositories, creates synthetic tasks and records a **manual** session whose reply it
types itself; Claude Code stays off, so no model is involved, and the captions say the reply
is synthetic. Rebuild Axio first (`npm run build --workspace @ax-harness/workbench`).
`public/og.png` is rendered by `scripts/og-image.mjs`. The brand mark (`components/brand.tsx`,
`app/icon.svg`) is original: three weft threads woven through two warp threads.

## What it cannot do

A static export has no server, so there are no API routes, server actions, cookies,
middleware or request-time data. Tests in `apps/showcase/tests/static.test.ts` keep it
that way and fail if any of these appears:

- a route handler, `app/api`, middleware, a proxy or a `'use server'` action;
- any read of the environment, `node:` modules, `next/headers` or `next/server`;
- an import of Axio or its server code, or a dependency on `@ax-harness/workbench`;
- a reference view without a page, or a page that does not render its view.

The browser tests (`apps/showcase/e2e`) serve the exported files as a static host would
and check, at 1440, 768 and 390 px and in light and dark: every page loads with one
main landmark and one heading, nothing scrolls sideways, no link points at
`/engineering`, no request leaves the site, unknown addresses are 404, the section
navigation works, and axe finds no WCAG 2.2 A/AA violation. `product.spec.ts` adds the
site navigation and its mobile menu, the home page actions, the screenshot tabs by
keyboard, every demo step with reset, the copy buttons, the theme (including that a
stored choice applies before first paint), unique titles, descriptions, canonical and
Open Graph tags, the sitemap and robots file, every internal link and anchor, and 404s for
`/api/`, `/engineering/`, `/.env`, `/.env.local`, `/.git/` and `/.vercel/project.json`.
Layout and navigation are also checked at 1024 and 1920 px.

`tests/artifacts.test.ts` scans the built `out/` as it would be published: no hidden
file, no source map, and no text resembling a home or temporary directory path, a GitHub,
API, Vercel or workbench token, a private key, a private network address or an e-mail
address. It is skipped, and says so, when `out/` has not been built.

## Where it lives

**Live at https://ax-engineering-harness.henheang.site** since 2026-11-30, served by the
Vercel project `axweft-showcase` (team `hen-heangs-projects`, framework preset *Other*,
no Git integration). `henheang.site` uses Vercel's nameservers, so attaching the
subdomain needed no DNS change.

The project must stay disconnected from GitHub. If it is connected, Vercel tries to build
this whole repository on every push, which is exactly what the publishing model forbids;
see [the 2026-12-01 Git connection](#git-connection-found-2026-12-01). Do not "fix" such a
build by adding `vercel.json`, an output directory or a build command: disconnect it
(Settings → Git → Disconnect) and keep the framework preset *Other* with no build
overrides.

## Build and publish

Publishing is a production deployment and needs explicit approval each time.

```sh
npm run showcase                               # build core, then export apps/showcase/out/
npm run e2e --workspace @ax-harness/showcase   # browser tests against those exact files
npm run showcase:publish                       # upload out/ to axweft-showcase, production
```

`showcase:publish` (`apps/showcase/scripts/publish.mjs`) never links or uploads `out/`
itself. It copies `out/`, without any hidden file, into a new temporary folder, refuses
if that folder is inside a Git checkout, and links and uploads from there; the folder is
deleted afterwards whether or not the upload succeeded. **Linking a folder inside this
repository lets the Vercel CLI connect the GitHub repository to the project**, after
which Vercel tries to build the whole repository on every push — the cause of the
connection found on 2026-12-01. In the staging folder, `vercel link` writes a
`.env.local` holding a Vercel token and a `.gitignore`; both are removed before the upload,
which is refused if any other hidden file remains. Only `.vercel/` (the project ID) may
stay, and Vercel never uploads it. Never run `vercel link`, `vercel deploy` or other
project commands from inside this repository. `tests/publish.test.ts` covers the cleaning,
the staging copy and the Git-checkout check. It needs the Vercel CLI on PATH, signed in;
without a global install, `npx -p vercel@latest npm run showcase:publish` puts a temporary
one on PATH. On Windows the CLI is `vercel.cmd`, which Node can start only through a shell,
so there the script builds the command line itself and refuses any argument that is not
plain letters, digits and `-_.=/`. Before this, the script could not start the CLI on
Windows at all (`spawnSync vercel ENOENT`); that failure happened before any link or upload.

Because the project has no Git integration, Vercel's dashboard shows no branch or commit
for a deployment. So that every deployment still names a commit anyone can check out and
rebuild, the script refuses to publish — before linking or uploading anything — unless
the checkout is on `main`, has no uncommitted or untracked (non-ignored) files, and its
commit is already on `origin/main` as last fetched (`git fetch` first if in doubt). It
lists every reason at once. It then records `sourceCommit` and `sourceBranch` as
deployment metadata with `vercel deploy --meta`. These keys may appear only in the
deployment's details rather than in the dashboard's Branch column.

The check covers the checkout, not `out/` itself: run `npm run showcase` right before
publishing so the export is built from that commit.

Nothing builds this repository remotely, so no hosting provider can be pointed at Axio by
mistake, and the site changes only when someone publishes it deliberately. The repository
contains no deployment configuration; Axio's boundary test fails if `vercel.json`,
`.vercel` or `.vercelignore` appears at the root or a workspace declares a `vercel-build`
script.

## First publication (2026-11-30)

Built from `main` at `cbc81c8`: 46 pages, 8.8 MB; a scan of `out/` found no local paths,
Axweft settings, tokens or e-mail addresses, and the 15 browser tests passed on those
files. The first upload failed with a network error (`fetch failed`) and deployed
nothing; the retry succeeded. Linking had written a `.env.local` with a Vercel token into
`out/`; it was removed before the upload, which is what `showcase:publish` now does on
its own. Checked on the live domain: `/` and all 16 reference pages return 200 over
HTTPS with no failed assets; `/.env.local`, `/.vercel/project.json`, `/engineering/`,
`/api/` and unknown addresses return 404.

## Second publication: showcase v2 (2026-12-01)

Authorised once by the owner. The published export was built from `a0f9e8b` on
`feature/axweft-showcase-v2` ([#24](https://github.com/Hen-Heang/ax-engineering-harness/pull/24))
before the PR merged. PR #24 later merged into `main` at `dde2acf`; the deployed source
revision remains `a0f9e8b`, which is now part of that merge, rather than the merge commit
or a claim that production runs the current `main` revision. The export was 335 files
(manifest SHA-256 `fdbfd4df86f25e54794df25100e871883183725b88dc0f7a3e175b571a541bc5`);
the artifact scan and the 44 browser tests passed on those files, and the manifest was
re-checked unchanged after `vercel link` and before the upload. Deployment
`dpl_DZGSXomFcXBTeQK6GYCV3RdbQwn7` replaced `dpl_FTAZcKPuU4PuxatpkBEag2cN6Xqa`
(the rollback target).

Checked on both `axweft-showcase.vercel.app` and the custom domain: all 335 files return 200
over HTTPS, private paths return 404, and the browser suite run against each URL passed
(27 passed, 1 desktop-only skip). 334 files are byte-identical to the export; Vercel appends
its Toolbar loader to one runtime chunk. That loader runs only for a browser holding the
`__vercel_toolbar=1` cookie (Vercel team members), so visitors make no off-site request. It
can be turned off in the project's Vercel Toolbar setting if an exact match is wanted.

## Git connection found (2026-12-01)

Pushing `feature/showcase-publish-guard`
([#26](https://github.com/Hen-Heang/ax-engineering-harness/pull/26)) produced a failing
**Vercel** check on commit `c90fef1`: `vercel[bot]` had created preview deployment
`dpl_33Eg9LRxZs1zxGzQ2SpBGcwgu8dc` in `axweft-showcase`. The project had therefore been
connected to the GitHub repository at some point after the publications above; who
connected it, and when, was not established.

Two remote builds failed and deployed nothing; production was not changed:

- `No Output Directory named "public" found after the Build completed`: the repository
  root built with the *Other* preset.
- `Couldn't find any pages or app directory`: `packages/reference` built with `next build`
  through a `vercel-build` script. No `package.json` on any branch, at any point in
  history, gives `packages/reference` such a script, so that build came from project
  settings rather than from this repository.

The remedy is the one recorded under [Where it lives](#where-it-lives): disconnect the
project from GitHub rather than make a remote build succeed.

The next push (`1837bf3`) showed the connection was wider than one project: it started
builds in three Vercel projects. `axweft-showcase` and a `reference` project failed; a
`showcase` project, which this repository never documented, built the repository and
deployed a preview. Which domains those two projects serve was not checked.

The owner chose to keep the documented model and disconnected the projects, but the next
push (`1f07216`) still started builds in all three, so the connection remained.

Disconnection was then checked with empty commits on the same branch, where any Vercel
status, even a skipped one, means a project is still connected:

- `60afe43` and `14ce981`: only `showcase` reported (*Skipped – Not affected*);
  `axweft-showcase` and `reference` no longer reported.
- `bf9eac4`, pushed at 04:07 UTC after the owner disconnected `showcase`: no Vercel status
  within three minutes, while the repository's other status check reported normally.

From `bf9eac4` on, no Vercel project builds this repository. What the owner changed in
Vercel or GitHub to achieve this was not inspected; the connector used for the check
could not see these projects. The live site returned 200 when checked at 02:29 UTC; it
was not checked again until the third publication, by which time the custom domain had
been detached (see below).

## Third publication (2026-12-01)

Authorised by the owner. The first attempt, from `main` at `5d808ce`, passed the new
source check and then stopped with `spawnSync vercel ENOENT` before linking or uploading
anything: the script could not start the Windows `vercel.cmd`. That was fixed in
[#27](https://github.com/Hen-Heang/ax-engineering-harness/pull/27).

Built from `main` at `4ed7949` (equal to `origin/main`, clean tree): 336 files, manifest
SHA-256 `10689b017119bca65ce454ed94ee627fb516f1b5d2beee1190a2906570da1060`. The 12 unit
and artifact tests and the browser suite (53 passed, 2 skipped) passed on those files.
`npx -p vercel@latest npm run showcase:publish` (Vercel CLI 68.0.0) printed
`Source: main @ 4ed7949…`, removed the `.env.local` and `.gitignore` that linking wrote
into `out/`, and created production deployment `dpl_D5i2dXeioUKrPc6iqz2La8tJDsTu` with
`sourceCommit` and `sourceBranch` metadata. The previous production deployment,
`dpl_DZGSXomFcXBTeQK6GYCV3RdbQwn7`, is the rollback target.

`axweft-showcase.vercel.app` served it at once, but the custom domain returned 404
`DEPLOYMENT_NOT_FOUND`: `ax-engineering-harness.henheang.site` was no longer attached to
any project (`vercel domains inspect henheang.site` listed it nowhere), most likely lost
in the clean-up of the Git-connected projects; how exactly was not established. With the
owner's approval it was re-attached with
`vercel domains add ax-engineering-harness.henheang.site axweft-showcase`, needing no DNS
change.

Checked on both the custom domain and `axweft-showcase.vercel.app`: the six product and
reference entry pages return 200 over HTTPS with HSTS; `/.env.local`, `/.vercel/*`,
`/engineering/`, `/api/` and an unknown path return 404; 335 of 336 files are
byte-identical to the export, the exception again being the runtime chunk Vercel appends
its Toolbar loader to. The browser suite was not run against the live URLs, because its
configuration targets only a local server.

### Reconnected by the publish itself

Pushing the record above ([#28](https://github.com/Hen-Heang/ax-engineering-harness/pull/28),
`2ab2a82`, 04:44 UTC) made `axweft-showcase` try to build the repository again
(`STATIC_BUILD_NO_OUT_DIR`), although a push at 04:10 had produced no Vercel status. The
only Vercel action in between was this publication, whose `vercel link` ran inside
`apps/showcase/out/`, a folder inside this Git repository; the Vercel CLI connects the
GitHub repository to the project when it links inside a checkout. That is very likely
also how the connection found earlier that day appeared, since the second publication
linked from the same folder. This is inferred from timing: the link output was not kept.

The connection was removed with `vercel git disconnect`, run from a temporary folder outside
any checkout. A first attempt, run from inside the repository, instead linked
`apps/showcase` to the disconnected `showcase` project and wrote `apps/showcase/.vercel/`
and a `.gitignore` line; both were removed, and nothing was created in Vercel.
[#29](https://github.com/Hen-Heang/ax-engineering-harness/pull/29) changed
`showcase:publish` to link and upload only from a staging copy outside the repository (see
[Build and publish](#build-and-publish)). Its push, the pull request and both merges into
`main` (`f85c386`, `0ce1f50`) produced no Vercel status. The disconnected `showcase` project
still exists in the team; it serves no domain of this repository.
