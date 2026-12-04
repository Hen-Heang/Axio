/**
 * The developer guides: which exist, how they are grouped, and how an app links to them.
 *
 * The guides are shared by the static showcase (under /getting-started) and Axweft (under
 * /engineering/guides). Neither address is written into a guide: every link is built from
 * the GuideLinks the app passes in, so the same page reads correctly in both places.
 */

export type GuideSlug = 'adopt' | 'foundations' | 'follow-request' | 'debugging' | 'codebase' | 'work-prompts' | 'daily-git' | 'own-decisions' | 'task-brief' | 'review' | 'trace-feature' | 'commands';

export interface GuideLinks {
  /** A guide's address, with an optional in-page anchor. */
  guide: (slug: GuideSlug, anchor?: string) => string;
  /** An engineering reference page, given as the path below the reference base, such as '/quality'. */
  reference: (path: string) => string;
  /** Where the CLI installation steps live for this app. */
  install: string;
}

export interface GuideEntry {
  slug: GuideSlug;
  label: string;
  group: 'Getting Started' | 'Learn' | 'Workflows' | 'Examples' | 'Reference';
}

/** Every guide in reading order. The sidebar, the previous and next links and the index use this order. */
export const GUIDES: readonly GuideEntry[] = [
  { slug: 'adopt', label: 'Adopt an existing project', group: 'Getting Started' },
  { slug: 'foundations', label: 'Engineering foundations', group: 'Learn' },
  { slug: 'follow-request', label: 'Follow one request', group: 'Learn' },
  { slug: 'debugging', label: 'Debug systematically', group: 'Learn' },
  { slug: 'codebase', label: 'Learn a new codebase', group: 'Learn' },
  { slug: 'work-prompts', label: 'Prompt library for work', group: 'Learn' },
  { slug: 'daily-git', label: 'Daily Git workflow', group: 'Workflows' },
  { slug: 'own-decisions', label: 'Keep the decisions', group: 'Workflows' },
  { slug: 'task-brief', label: 'Write a task brief', group: 'Workflows' },
  { slug: 'review', label: 'Review an AI change', group: 'Workflows' },
  { slug: 'trace-feature', label: 'Trace a feature', group: 'Examples' },
  { slug: 'commands', label: 'CLI commands', group: 'Reference' },
];

export function isGuideSlug(value: string): value is GuideSlug {
  return GUIDES.some(guide => guide.slug === value);
}

/**
 * One sidebar link. A page takes part in previous and next; an anchor or a reference link
 * is a shortcut to somewhere else and does not.
 */
export interface DocsNavItem {
  href: string;
  label: string;
  kind: 'page' | 'anchor' | 'reference';
}

export interface DocsNavSection {
  title: string;
  items: readonly DocsNavItem[];
}

/**
 * The docs sidebar for one app. `leading` puts the app's own pages first in their group,
 * such as the showcase's install page, which only the showcase has.
 */
export function docsNav(links: GuideLinks, leading: readonly (DocsNavItem & { group: GuideEntry['group'] })[] = []): DocsNavSection[] {
  const groups: GuideEntry['group'][] = ['Getting Started', 'Learn', 'Workflows', 'Examples', 'Reference'];
  return groups.map(title => {
    const items: DocsNavItem[] = [
      ...leading.filter(item => item.group === title).map(({ href, label, kind }) => ({ href, label, kind })),
      ...GUIDES.filter(guide => guide.group === title).map(guide => ({ href: links.guide(guide.slug), label: guide.label, kind: 'page' as const })),
    ];
    if (title === 'Examples') {
      items.unshift({ href: links.guide('daily-git', 'spring-example'), label: 'Spring Boot and MyBatis', kind: 'anchor' });
    }
    if (title === 'Reference') {
      items.push(
        { href: links.reference('/workflow'), label: 'Lifecycle', kind: 'reference' },
        { href: links.reference('/policies'), label: 'Policies', kind: 'reference' },
        { href: links.reference('/quality'), label: 'Quality gates', kind: 'reference' },
        { href: links.reference(''), label: 'Engineering reference', kind: 'reference' },
      );
    }
    return { title, items };
  }).filter(section => section.items.length > 0);
}

/** What every guide receives from the app that mounts it. */
export interface GuideProps {
  links: GuideLinks;
  nav: readonly DocsNavSection[];
}
