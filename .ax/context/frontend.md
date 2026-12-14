# Frontend — ax-engineering-harness

Two frontends, sharing `packages/reference` (`@ax-harness/reference`) for the
engineering reference, the UI primitives and the theme (`src/styles/theme.css`):

- `apps/workbench` (`@ax-harness/workbench`), **Axio**, a local-only AI engineering
  workspace. It is never deployed and binds `127.0.0.1` only. Most of this note is
  about it.
- `apps/showcase` (`@ax-harness/showcase`), the public static showcase: a landing page
  and the reference views under `/reference`, exported as plain files. See
  `docs/showcase.md`.

Neither is a SaaS dashboard, chatbot, or marketing page. Rewritten from the repository on
2026-11-30, when the public AX Engineering Console (`apps/web`) was retired; that app is
kept only as the tag `archive/web-console-v0.3.0`.

## What discovery finds

- an app/ directory, which a Next.js App Router project uses for routes — `apps/workbench/app/`
- a components/ directory exists — `apps/workbench/components/`
- Next.js configuration is present — `apps/workbench/next.config.ts`
- next and react are declared as dependencies — `apps/workbench/package.json`

## Stack

Next.js 16.3.4 (App Router, Turbopack), React 19.3, TypeScript 5.9, Tailwind CSS 4.3,
Radix UI primitives with shadcn-style wrappers, `lucide-react` icons,
`@xyflow/react` for the two diagrams. ESLint 9 with `eslint-config-next`.

## Routes

The sidebar (`components/shell/sidebar.tsx`) has two parts.

- **Workspace:** `/` Home, `/tasks` and `/tasks/[id]`, `/projects` and
  `/projects/[id]`, `/sessions`, `/prompts`, with Workflows shown as Planned, and
  `/settings` at the foot. These read and write the person's local records through
  `app/api/*` route handlers.
- **Engineering** (collapsible, read-only reference under `/engineering`): Overview,
  Architecture (`architecture`, `workflow`), Agents, Skills, Profiles, Policies & Tools
  (`policies`, `tools`), Quality (`quality`, `evals`, `runs`), Adoption (`adoption`),
  Configuration (`config`, `config/[kind]/[id]`), Docs. The section map lives in
  `components/shell/engineering-sections.ts`; sections with several pages show tabs.

## Where the content comes from

The engineering reference lives in `packages/reference` (`@ax-harness/reference`); each
`app/engineering/**/page.tsx` in Axio is a thin wrapper that checks access and renders
a view from it with `base="/engineering"`. The reference does not hardcode documentation.
`src/lib/catalog.ts` is the explicit allowlist; `src/lib/definitions.ts` turns a
definition into the labelled sections a view renders, so a view cannot describe a field
the definition does not have.
`lib/graph.ts` and `lib/simulation.ts` back the diagrams and the adoption simulator.

**Boundaries, enforced by `apps/workbench/tests/boundary.test.ts` and `catalog.test.ts`:**
every page and route handler checks local access (`proxy.ts` plus `pageAccess()` or
`refused()`); the catalog is compiled in, with no request-time filesystem access; no
client component reaches `@ax-harness/core`, `lib/server` or a Node built-in, even
through another module; and no public deployment configuration may return.

## Shared vs. local components

- `components/shell/` — app shell, sidebar, theme toggle, engineering sections and header.
- `components/page.tsx` — the 52 px page header with breadcrumbs, page body and title.
- `@ax-harness/reference/components/console/` — the reference's building blocks: `page-header`,
  `config-tree`, `definition-list`, `definition-sections`, `source-block`, `graph-view`,
  `capability-matrix`, `stack-simulator`, `status-badge`, `outcome-badge`,
  `example-notice`, `delivery-workflows`.
- `@ax-harness/reference/components/ui/` — shadcn-style primitives: `badge`, `button`,
  `card`, `separator`, `sheet`, used by Axio's own screens too. Prefer adding a
  primitive there over rebuilding one.

## Expectations a change has to meet

- Every screen and engineering page at 1920, 1440, 1280, 1024, 768 and 390 px with no
  sideways scrolling; below 1024 px the sidebar becomes a sheet. `e2e/responsive.spec.ts`.
- Accessibility is checked with `@axe-core/playwright` in `e2e/accessibility.spec.ts`,
  light and dark, at every width. Visible focus, keyboard access, contrast, targets of
  at least 24 px.
- Diagrams use `fitView` and need a text alternative; React Flow is for genuine node
  relationships only.
- House style: technical, minimal, calm, strong typography, subtle borders, restrained
  accent, dark mode. No glowing cards, heavy gradients, glassmorphism, AI-purple
  styling, or fabricated metrics.
- Anything static that looks like a result must be labelled **Demo** or **Example**.
