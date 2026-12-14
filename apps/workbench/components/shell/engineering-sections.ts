import {
  activeSection as sectionFor, isPageActive as pageActive, isUnder, referenceSections,
  type ReferencePage, type ReferenceSection,
} from '@ax-harness/reference/lib/sections';

/**
 * Axio's view of the shared reference sections, mounted under /engineering. The
 * grouping itself lives in the reference package, so the static showcase lists the
 * same sections. A section with more than one page gets a row of tabs above its pages,
 * so the sidebar stays short while every reference view remains one click away.
 */
export type EngineeringPage = ReferencePage;
export type EngineeringSection = ReferenceSection;

export const ENGINEERING_ROOT = '/engineering';

export const ENGINEERING_SECTIONS: readonly EngineeringSection[] = referenceSections(ENGINEERING_ROOT);

/** True when the path is this page or, except for the overview, one of its detail pages. */
export function isPageActive(page: EngineeringPage, path: string): boolean {
  return pageActive(page, path, ENGINEERING_ROOT);
}

export function activeSection(path: string): EngineeringSection | undefined {
  return sectionFor(ENGINEERING_SECTIONS, path, ENGINEERING_ROOT);
}

export function isEngineeringPath(path: string): boolean {
  return isUnder(ENGINEERING_ROOT, path);
}
