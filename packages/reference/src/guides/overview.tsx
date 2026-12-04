import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { DocsPage } from '../components/docs/docs-page';
import { GUIDES, type GuideLinks, type DocsNavSection } from '../lib/guides';
import { GUIDE_PAGES } from './registry';

export const meta = {
  title: 'Guides',
  description: 'Practical guides for using AX Harness on a real Git task: adoption, a daily workflow, task briefs, review and tracing.',
};

/** Every guide, grouped as in the sidebar, with what each one covers. */
export function GuidesOverview({ links, nav, current }: { links: GuideLinks; nav: readonly DocsNavSection[]; current: string }) {
  const groups = [...new Set(GUIDES.map(guide => guide.group))];
  return (
    <DocsPage
      nav={nav}
      current={current}
      title="Guides"
      summary="How to use AX Harness and an AI assistant on a real change, and still be able to explain the request, the diff and the evidence before you commit."
      sections={groups.map(group => [group.toLowerCase().replaceAll(' ', '-'), group] as const)}
    >
      {groups.map(group => (
        <section key={group} id={group.toLowerCase().replaceAll(' ', '-')}>
          <h2>{group}</h2>
          <ul className="grid gap-3">
            {GUIDES.filter(guide => guide.group === group).map(guide => (
              <li key={guide.slug}>
                <Link
                  href={links.guide(guide.slug)}
                  className="group flex items-start justify-between gap-4 rounded-lg border p-4 outline-none transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium text-foreground group-hover:text-accent-foreground">{GUIDE_PAGES[guide.slug].meta.title}</span>
                    <span className="text-sm text-muted-foreground">{GUIDE_PAGES[guide.slug].meta.description}</span>
                  </span>
                  <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </DocsPage>
  );
}
