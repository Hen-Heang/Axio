import { docsNav, type GuideLinks } from '@ax-harness/reference/lib/guides';

/** Where the shared guides live in Axweft: under the engineering reference, without trailing slashes. */
export const GUIDES_ROOT = '/engineering/guides';

export const GUIDE_LINKS: GuideLinks = {
  guide: (slug, anchor) => `${GUIDES_ROOT}/${slug}${anchor ? `#${anchor}` : ''}`,
  reference: path => `/engineering${path}`,
  // Axweft is already running, so installing the CLI is the repository's job to explain.
  install: 'https://github.com/Hen-Heang/ax-engineering-harness#installation',
};

/** The guides sidebar: the index first, then every shared guide. */
export const GUIDES_NAV = docsNav(GUIDE_LINKS, [
  { href: GUIDES_ROOT, label: 'All guides', kind: 'page', group: 'Getting Started' },
]);
