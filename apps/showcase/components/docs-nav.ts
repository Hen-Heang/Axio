import { docsNav, type GuideLinks } from '@ax-harness/reference/lib/guides';

/** Where the shared guides live in the showcase: under /getting-started, with trailing slashes. */
export const GUIDE_LINKS: GuideLinks = {
  guide: (slug, anchor) => `/getting-started/${slug}/${anchor ? `#${anchor}` : ''}`,
  reference: path => `/reference${path}/`,
  install: '/getting-started/#cli',
};

/** The docs sidebar: the showcase's own install page first, then the shared guides. */
export const DOCS_NAV = docsNav(GUIDE_LINKS, [
  { href: '/getting-started/', label: 'Install AX Harness', kind: 'page', group: 'Getting Started' },
]);
