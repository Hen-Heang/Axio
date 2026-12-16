import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { DocsNavSection } from '../../lib/guides';
import { DocsOutline } from './docs-outline';

/** The underlined in-text link the guides use. */
export const docsLink = 'font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground';

/** The one prominent action a guide may have, such as "Run your first Git workflow". */
export const docsPrimaryAction =
  'inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/** A link that leaves the app. It never sends the current address along. */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className={docsLink} href={href} rel="noreferrer">{children}</a>;
}

function Pager({ nav, current }: { nav: readonly DocsNavSection[]; current: string }) {
  const pages = nav.flatMap(section => section.items).filter(item => item.kind === 'page');
  const index = pages.findIndex(item => item.href === current);
  if (index < 0) return null;
  const previous = pages[index - 1];
  const next = pages[index + 1];
  const card = 'group flex min-w-0 flex-col gap-1 rounded-lg border p-4 text-sm outline-none transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <nav aria-label="Previous and next pages" className="mt-6 grid grid-cols-1 gap-3 border-t pt-8 @xl:grid-cols-2">
      {previous ? (
        <Link href={previous.href} className={card}>
          <span className="flex items-center gap-1 text-xs text-muted-foreground"><ChevronLeft className="size-3.5" aria-hidden />Previous</span>
          <span className="font-medium group-hover:text-accent-foreground">{previous.label}</span>
        </Link>
      ) : <span aria-hidden />}
      {next ? (
        <Link href={next.href} className={card + ' @xl:items-end @xl:text-right'}>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">Next<ChevronRight className="size-3.5" aria-hidden /></span>
          <span className="font-medium group-hover:text-accent-foreground">{next.label}</span>
        </Link>
      ) : null}
    </nav>
  );
}

const navLink = [
  'relative block rounded-md py-1.5 pr-2 pl-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
  'aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground',
  'aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-1.5 aria-[current=page]:before:left-0 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-primary',
].join(' ');

function DocsNav({ nav, current }: { nav: readonly DocsNavSection[]; current: string }) {
  return (
    <nav aria-label="Documentation" className="space-y-6">
      {nav.map(section => (
        <div key={section.title}>
          <p className="pb-1.5 pl-3 text-xs font-semibold tracking-wide text-foreground uppercase">{section.title}</p>
          <ul className="space-y-0.5">{section.items.map(item => (
            <li key={item.href}><Link href={item.href} aria-current={current === item.href ? 'page' : undefined} className={navLink}>{item.label}</Link></li>
          ))}</ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * A docs page: the grouped sidebar, a readable column, and an "On this page" outline.
 *
 * The layout follows the width of the space it is given rather than the window, so it
 * fits beside Axweft's own sidebar as well as across the showcase. Below 48 rem the
 * sidebar becomes a disclosure menu; from 72 rem the outline appears.
 */
export function DocsPage({ nav, current, title, summary, sections: outline, children }: {
  nav: readonly DocsNavSection[];
  current: string;
  title: string;
  summary: string;
  sections: readonly (readonly [string, string])[];
  children: ReactNode;
}) {
  const group = nav.find(section => section.items.some(item => item.href === current));
  const page = group?.items.find(item => item.href === current);
  return (
    <div className="@container w-full">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-8 px-4 py-6 @3xl:grid-cols-[13rem_minmax(0,1fr)] @3xl:gap-10 @3xl:px-6 @3xl:py-10 @6xl:grid-cols-[13rem_minmax(0,1fr)_12rem]">
        <details key={current} className="group rounded-lg border bg-card @3xl:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2">
              <span className="font-medium">Documentation menu</span>
              {page ? <span className="truncate text-muted-foreground" aria-hidden>· {page.label}</span> : null}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t p-3"><DocsNav nav={nav} current={current} /></div>
        </details>
        <aside className="hidden @3xl:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-1 pb-6"><DocsNav nav={nav} current={current} /></div>
        </aside>
        <article className="docs-article mx-auto w-full min-w-0 max-w-[44rem]">
          <header className="pb-4">
            <p className="mb-4 flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span>Docs</span>
              {group ? <><ChevronRight className="size-3" aria-hidden /><span className="text-primary">{group.title}</span></> : null}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-balance @xl:text-4xl">{title}</h1>
            <p className="mt-4 text-lg leading-8 text-muted-foreground text-pretty">{summary}</p>
          </header>
          {children}
          <Pager nav={nav} current={current} />
        </article>
        {outline.length > 0 && (
          <aside className="hidden @6xl:block"><DocsOutline sections={outline} /></aside>
        )}
      </div>
    </div>
  );
}
