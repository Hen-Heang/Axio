import Link from 'next/link';
import { SITE, docs } from '@/lib/content';
import { BrandMark } from './brand';

const COLUMNS = [
  {
    title: 'Product',
    links: [
      { href: '/features/', label: 'Features' },
      { href: '/demo/', label: 'Interactive demo' },
      { href: '/getting-started/', label: 'Get started' },
      { href: '/roadmap/', label: 'Roadmap' },
    ],
  },
  {
    title: 'Engineering',
    links: [
      { href: '/reference/', label: 'Reference' },
      { href: '/reference/architecture/', label: 'Architecture' },
      { href: '/reference/workflow/', label: 'Workflow' },
      { href: '/reference/config/', label: 'Config explorer' },
    ],
  },
  {
    title: 'Source',
    links: [
      { href: SITE.repository, label: 'GitHub repository' },
      { href: docs('docs/workbench.md'), label: 'Axio documentation' },
      { href: docs('docs/showcase.md'), label: 'How this site is built' },
      { href: docs('LICENSE'), label: 'MIT licence' },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t bg-muted/40">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-6">
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 font-semibold tracking-tight"><BrandMark /> Axio</p>
          <p className="max-w-xs text-sm text-muted-foreground text-pretty">
            A local-first AI engineering workspace, built on the AX Engineering Harness. An experimental learning project.
          </p>
          <p className="text-xs text-muted-foreground">
            This site is static files: it runs no command, reads no record and calls no AI.
          </p>
        </div>
        {COLUMNS.map(column => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{column.title}</h2>
            <ul className="mt-3 grid grid-cols-1 gap-1 text-sm">
              {column.links.map(link => (
                <li key={link.href}>
                  {link.href.startsWith('/')
                    ? <Link href={link.href} className="inline-flex min-h-8 items-center rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{link.label}</Link>
                    : <a href={link.href} className="inline-flex min-h-8 items-center rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{link.label}</a>}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted-foreground lg:px-6">
          Experimental · learning project · MIT. Screenshots show the real application with synthetic data.
        </p>
      </div>
    </footer>
  );
}
