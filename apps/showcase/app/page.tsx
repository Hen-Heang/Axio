import Link from 'next/link';
import { ArrowRight, Check, Minus } from 'lucide-react';
import { catalogSummary } from '@ax-harness/reference/lib/catalog';
import { CommandBlock } from '@ax-harness/reference/components/docs/command-block';
import { GitHubIcon } from '@/components/github-icon';
import { primaryAction, secondaryAction, textLink } from '@/components/links';
import { ProductPreview } from '@/components/product-preview';
import { Section } from '@/components/section';
import { StatusBadge } from '@/components/status-badge';
import { CAPABILITIES, FEATURES, INSTALL, PROBLEMS, SECURITY, SITE, STAGES } from '@/lib/content';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ description: SITE.description, path: '/' });

const counts = (['Implemented', 'Experimental', 'Planned'] as const).map(status => ({
  status, count: CAPABILITIES.filter(item => item.status === status).length,
}));

export default function Home() {
  return (
    <>
      <div className="mx-auto flex max-w-6xl flex-col gap-12 px-4 pt-14 pb-16 sm:pt-20 lg:px-6">
        <header className="flex max-w-3xl flex-col gap-5">
          <p className="flex w-fit items-center gap-2 rounded-full border px-3 py-1 text-xs text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-warning" />
            Local-first · Experimental learning project
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-[2.75rem] sm:leading-[1.1]">
            {SITE.tagline}
          </h1>
          <p className="max-w-2xl text-base text-muted-foreground text-pretty sm:text-lg">
            Your projects, AI assistants, reusable prompts and engineering workflows. One focused
            local workspace that keeps every task, conversation and result on your own machine.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Link href="/getting-started/" className={primaryAction}>Get started <ArrowRight className="size-4" aria-hidden /></Link>
            <Link href="/demo/" className={secondaryAction}>Explore demo</Link>
            <a href={SITE.repository} className={secondaryAction}><GitHubIcon /> View on GitHub</a>
          </div>
          <p className="text-xs text-muted-foreground">
            Axio runs only on your computer. This website is a static description of it; nothing here runs, records or calls an AI.
          </p>
        </header>
        <section aria-label="Product preview">
          <ProductPreview />
        </section>
      </div>

      <Section id="why" eyebrow="Why Axio" title="AI assistants are fast. Keeping their work reviewable is the hard part."
        lead="Axio does not replace your assistant. It gives each task a place where the requirement, the prompt, the conversation and the claimed result stay together and stay honest.">
        <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-2 lg:grid-cols-3">
          {PROBLEMS.map(item => (
            <li key={item.problem} className="flex flex-col gap-3 bg-background p-5">
              <h3 className="text-sm font-semibold">{item.problem}</h3>
              <p className="flex gap-2 text-sm text-muted-foreground">
                <Minus className="mt-0.5 size-4 shrink-0" aria-hidden /><span><span className="sr-only">Without Axio: </span>{item.before}</span>
              </p>
              <p className="flex gap-2 text-sm">
                <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /><span><span className="sr-only">With Axio: </span>{item.after}</span>
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="features" eyebrow="Features" title="What works today"
        lead={<>Ten capabilities, each built and tested in the local application. <Link href="/features/" className={textLink}>See how each one works and where it stops</Link>.</>}>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {FEATURES.map(feature => (
            <li key={feature.id} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{feature.title}</h3>
                {feature.status !== 'Implemented' ? <StatusBadge status={feature.status} /> : null}
              </div>
              <p className="text-sm text-muted-foreground text-pretty">{feature.summary}</p>
              <Link href={`/features/#${feature.id}`} className="mt-auto pt-1 text-xs font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                Details<span className="sr-only"> about {feature.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="workflow" eyebrow="Workflow" title="One task, from requirement to delivery"
        lead="The lifecycle is defined by the harness. Axio supports its first three stages today; the rest you carry out with your own tools, and Axio says so instead of pretending.">
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {STAGES.map((stage, index) => (
            <li key={stage.name} className={`flex flex-col gap-2 rounded-lg border p-4 ${stage.status === 'Planned' ? 'border-dashed' : 'bg-card'}`}>
              <span className="font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
              <h3 className="text-sm font-semibold">{stage.name}</h3>
              <StatusBadge status={stage.status === 'Planned' ? 'Planned' : 'Implemented'} className="w-fit" />
              <p className="text-xs text-muted-foreground text-pretty">{stage.today}</p>
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted-foreground">
          The full lifecycle — twelve states with failure paths and bounded retries — is in the <Link href="/reference/workflow/" className={textLink}>workflow reference</Link>.
        </p>
      </Section>

      <Section id="security" eyebrow="Security and architecture" title="Built to stay on your machine, and to say what it did not check"
        lead={<>The public site and the private workspace are separate programs. This one is a static export of the <Link href="/reference/" className={textLink}>engineering reference</Link>; Axio is a local server only you can open.</>}>
        <ul className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {SECURITY.map(item => (
            <li key={item.title} className="flex flex-col gap-1.5 border-l-2 border-primary/50 pl-4">
              <h3 className="text-sm font-semibold">{item.title}</h3>
              <p className="text-sm text-muted-foreground text-pretty">{item.body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="start" eyebrow="Get started" title="Running in four commands"
        lead="You need Git and Node.js 24 to 26. The first start builds the application, then opens it in your browser on 127.0.0.1. No AI subscription is needed to try it: manual sessions work with any assistant.">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <CommandBlock commands={INSTALL} label="Commands to install and start Axio" />
          <ol className="grid grid-cols-1 gap-3 text-sm">
            {['Register a repository you work in, by its path.', 'Paste a task; its first line becomes the name.', 'Choose a prompt template and start a manual session, or turn on Claude Code.', 'Keep the reply and the structured result with the task, and decide the next move.'].map((step, index) => (
              <li key={step} className="flex gap-3">
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border font-mono text-xs">{index + 1}</span>
                <span className="pt-0.5 text-muted-foreground">{step}</span>
              </li>
            ))}
            <li className="pt-2"><Link href="/getting-started/" className={textLink}>Read the full guide</Link></li>
          </ol>
        </div>
      </Section>

      <Section id="status" eyebrow="Roadmap" title="Honest status"
        lead={<>Every capability is labelled Implemented, Experimental or Planned, checked against the source. The {catalogSummary.total} harness definitions in the reference carry their own labels.</>}>
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border bg-border">
            {counts.map(({ status, count }) => (
              <div key={status} className="flex flex-col gap-2 bg-background p-4 sm:p-5">
                <dt><StatusBadge status={status} /></dt>
                <dd className="text-2xl font-semibold tabular-nums">{count}<span className="sr-only"> capabilities</span></dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Link href="/roadmap/" className={secondaryAction}>See the capability matrix <ArrowRight className="size-4" aria-hidden /></Link>
            <Link href="/demo/" className={secondaryAction}>Walk through a task</Link>
          </div>
        </div>
      </Section>
    </>
  );
}
