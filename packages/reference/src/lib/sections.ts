import {
  BookOpen, Compass, FileCode2, Gauge, Layers, Network, PackagePlus, ScrollText, ShieldCheck, UsersRound,
  type LucideIcon,
} from 'lucide-react';

/**
 * The read-only engineering reference, grouped into sections. Axio lists them in its
 * sidebar under /engineering; the static showcase lists them under its own base path.
 * A section with more than one page shows tabs between its pages.
 */
export interface ReferencePage {
  label: string;
  href: string;
}

export interface ReferenceSection {
  label: string;
  Icon: LucideIcon;
  pages: readonly ReferencePage[];
}

/** Each page as a path below the base; the empty path is the overview. */
const LAYOUT: readonly { label: string; Icon: LucideIcon; pages: readonly (readonly [string, string])[] }[] = [
  { label: 'Overview', Icon: Compass, pages: [['Overview', '']] },
  { label: 'Architecture', Icon: Network, pages: [['Architecture', '/architecture'], ['Workflow', '/workflow']] },
  { label: 'Agents', Icon: UsersRound, pages: [['Agents', '/agents']] },
  { label: 'Skills', Icon: ScrollText, pages: [['Skills', '/skills']] },
  { label: 'Profiles', Icon: Layers, pages: [['Profiles', '/profiles']] },
  { label: 'Policies & Tools', Icon: ShieldCheck, pages: [['Policies', '/policies'], ['MCP & tools', '/tools']] },
  { label: 'Quality', Icon: Gauge, pages: [['Quality gates', '/quality'], ['Evals', '/evals'], ['Example runs', '/runs']] },
  { label: 'Adoption', Icon: PackagePlus, pages: [['Adoption', '/adoption']] },
  { label: 'Configuration', Icon: FileCode2, pages: [['Config explorer', '/config']] },
  { label: 'Docs', Icon: BookOpen, pages: [['Docs', '/docs']] },
];

/** The sections with every page's address under `base`, such as `/engineering`. */
export function referenceSections(base: string): ReferenceSection[] {
  return LAYOUT.map(({ label, Icon, pages }) => ({
    label,
    Icon,
    pages: pages.map(([pageLabel, path]) => ({ label: pageLabel, href: base + path })),
  }));
}

/** The path without a trailing slash, so `/a/b/` and `/a/b` compare equal. */
function normalize(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/** True when the path is this page or, except for the overview at `base`, one of its detail pages. */
export function isPageActive(page: ReferencePage, path: string, base: string): boolean {
  const current = normalize(path);
  if (current === page.href) return true;
  return page.href !== base && current.startsWith(page.href + '/');
}

export function activeSection(sections: readonly ReferenceSection[], path: string, base: string): ReferenceSection | undefined {
  return sections.find(section => section.pages.some(page => isPageActive(page, path, base)));
}

export function isUnder(base: string, path: string): boolean {
  const current = normalize(path);
  return current === base || current.startsWith(base + '/');
}
