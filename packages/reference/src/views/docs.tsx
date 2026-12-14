// The docs view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import Link from 'next/link';
import { PageHeader } from '../components/console/page-header';

const quickStart = [
  { command: 'ax init', detail: 'Propose an adoption for the current directory. Writes nothing.' },
  { command: 'ax init --write', detail: 'Create the files it listed. An existing file is never replaced.' },
  { command: 'ax doctor', detail: 'Report what is declared, what exists on disk, and what could run.' },
  { command: 'ax migrate', detail: 'Rename a Claude workspace generated before the commands carried the ax- prefix. Writes nothing without --write.' },
  { command: 'ax validate', detail: 'Resolve a project declaration and check its context references.' },
  { command: 'ax quality', detail: 'Plan the gates for a project. Runs none of them.' },
  { command: 'ax policy', detail: 'Print the capability matrix from the definitions.' },
  { command: 'npm run check', detail: 'Build, typecheck, lint and test every package, then run the browser tests.' },
];

const topics = [
  { title: 'Architecture', href: '/architecture', document: 'docs/visualizations.md', detail: 'How a request moves from a person to a reviewed change.' },
  { title: 'Workflow and handoff', href: '/workflow', document: 'docs/workflow.md', detail: 'Lifecycle states, permitted transitions, bounded retries, and what a handoff must record.' },
  { title: 'Project configuration', href: '/config', document: 'docs/project-configuration.md', detail: 'The declaration contract: fields, limits, and what validation does not authorise.' },
  { title: 'Project inventory', href: '/config', document: 'docs/project-inventory.md', detail: 'Which areas a project has, from known file names only, and the bounds that keeps discovery safe.' },
  { title: 'Profiles', href: '/profiles', document: 'docs/profiles.md', detail: 'Stack assumptions, build detection, and what each profile refuses to assume.' },
  { title: 'Agents and skills', href: '/agents', document: 'docs/agents-and-skills.md', detail: 'Roles and procedures, and why an agent is not a skill.' },
  { title: 'MCP and tools', href: '/tools', document: 'docs/adapters.md', detail: 'The interface layer, and the vendor entrypoints that reach the shared instructions.' },
  { title: 'Permissions', href: '/policies', document: 'docs/policies.md', detail: 'The capability vocabulary, what requires approval, and what is denied to everyone.' },
  { title: 'Quality gates', href: '/quality', document: 'docs/quality-and-evals.md', detail: 'The pipeline, and why unavailable and unrun are not passes.' },
  { title: 'Evals', href: '/evals', document: 'docs/quality-and-evals.md', detail: 'Assessing agent behaviour rather than software.' },
  { title: 'Adoption', href: '/adoption', document: 'README.md', detail: 'Applying the harness to an existing repository.' },
];

export function DocsView({ base }: { base: string }) {
  return (
    <div className="flex w-full max-w-4xl flex-col gap-8 px-4 py-6 lg:px-6">
      <PageHeader title="Docs">
        <p>
          The AX Engineering Harness is a reusable engineering layer for reliable
          AI-assisted software development: context, roles, procedures, controlled
          capability, verification and evaluation, kept in the repository rather than in
          a prompt.
        </p>
        <p>
          It is an experimental learning project. The contracts and their validation are
          real; execution is not. Nothing in it runs a command, starts an agent, or
          enforces a permission.
        </p>
      </PageHeader>

      <section className="flex flex-col gap-3" aria-labelledby="quick-start">
        <h2 id="quick-start" className="text-sm font-semibold tracking-tight">Quick start</h2>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          The Phase 13 CLI is available as <code className="font-mono text-xs">ax</code> after
          using the repository installer. It builds and links the CLI from source; the
          packages are still private and are not published to npm.
        </p>
        <ul className="flex flex-col gap-px overflow-hidden rounded-lg border bg-border">
          {quickStart.map(step => (
            <li key={step.command} className="flex flex-col gap-1 bg-card px-4 py-3">
              <code className="font-mono text-xs">{step.command}</code>
              <span className="text-sm text-muted-foreground text-pretty">{step.detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="distribution-update">
        <h2 id="distribution-update" className="text-sm font-semibold tracking-tight">
          What’s new: CLI distribution
        </h2>
        <div className="rounded-lg border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground text-pretty">
            The CLI now lives in its own package beside the shared core and Axio.
            Installers build and link it locally, and the Claude Code starter pack is
            supplied through an adapter rather than imported by the vendor-neutral core.
            This makes the harness easier to try in another repository while keeping
            adoption preview-first: <code className="font-mono text-xs">ax init</code> writes
            nothing unless you pass <code className="font-mono text-xs">--write</code>.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Distribution is experimental: packages remain private; no npm release is claimed.
          </p>
        </div>
      </section>
      <section className="flex flex-col gap-3" aria-labelledby="topics">
        <h2 id="topics" className="text-sm font-semibold tracking-tight">Topics</h2>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          Each topic has a page in this reference and an authoritative document in the
          repository. The document is the source of record; this reference renders the
          definitions those documents describe.
        </p>
        <ul className="flex flex-col gap-px overflow-hidden rounded-lg border bg-border">
          {topics.map(topic => (
            <li key={topic.title} className="flex flex-col gap-1 bg-card px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <Link
                  href={`${base}${topic.href}`}
                  className="text-sm font-medium underline underline-offset-4 hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {topic.title}
                </Link>
                <code className="font-mono text-xs text-muted-foreground">{topic.document}</code>
              </div>
              <p className="text-sm text-muted-foreground text-pretty">{topic.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2 rounded-lg border border-dashed px-4 py-4" aria-labelledby="honesty">
        <h2 id="honesty" className="text-sm font-semibold tracking-tight">What to expect</h2>
        <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
          <li className="text-pretty">Definitions, schemas and validation are implemented and tested.</li>
          <li className="text-pretty">Roles, procedures, gates and evals are defined; no runtime carries them out.</li>
          <li className="text-pretty">MCP connections, gate execution and real runs are planned, not built.</li>
          <li className="text-pretty">Every record and score displayed here is an example, labelled where it appears.</li>
        </ul>
      </section>
    </div>
  );
}

export const meta = {
  title: 'Docs',
  description: 'Where to start, and where the authoritative documents live.',
};
