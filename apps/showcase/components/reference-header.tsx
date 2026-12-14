'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { activeSection, isPageActive, referenceSections } from '@ax-harness/reference/lib/sections';
import { cn } from '@ax-harness/reference/lib/utils';
import { REFERENCE_BASE } from './reference-base';

const SECTIONS = referenceSections(REFERENCE_BASE);

/**
 * Above every reference page: where you are (Reference › section › entry), then tabs
 * between the section's pages when it has more than one — the same tabs Axio shows.
 */
export function ReferenceHeader() {
  const pathname = usePathname();
  const section = activeSection(SECTIONS, pathname, REFERENCE_BASE);
  const path = pathname.replace(/\/$/, '');
  const overview = !section || path === REFERENCE_BASE;
  const page = section?.pages.find(item => isPageActive(item, pathname, REFERENCE_BASE));
  const detail = page && path !== page.href ? decodeURIComponent(path.slice(page.href.length + 1)).replace('/', ' / ') : null;

  const crumbs: { href?: string; label: string }[] = [];
  if (overview) crumbs.push({ label: 'Reference' });
  else {
    crumbs.push({ href: `${REFERENCE_BASE}/`, label: 'Reference' });
    const first = section.pages[0]!;
    if (section.pages.length > 1) {
      crumbs.push({ href: `${first.href}/`, label: section.label });
      if (page) crumbs.push({ href: `${page.href}/`, label: page.label });
    } else {
      crumbs.push({ href: `${first.href}/`, label: section.label });
    }
    if (detail) crumbs.push({ label: detail });
  }
  // The last crumb is the current page and is not a link.
  const last = crumbs.length - 1;
  crumbs[last] = { label: crumbs[last]!.label };

  return (
    <div className="border-b">
      <nav aria-label="Breadcrumb" className="px-4 pt-3 pb-2 lg:px-6">
        <ol className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {crumbs.map((crumb, index) => (
            <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
              {index > 0 ? <ChevronRight className="size-3" aria-hidden /> : null}
              {crumb.href
                ? <Link href={crumb.href} className="inline-flex min-h-6 items-center rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{crumb.label}</Link>
                : <span aria-current="page" className="text-foreground">{crumb.label}</span>}
            </li>
          ))}
        </ol>
      </nav>
      {section && section.pages.length > 1 ? (
        <nav aria-label={`${section.label} pages`} className="px-4 lg:px-6">
          <ul className="flex flex-wrap gap-x-5">
            {section.pages.map(item => {
              const current = isPageActive(item, pathname, REFERENCE_BASE);
              return (
                <li key={item.href}>
                  <Link
                    href={`${item.href}/`}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-10 items-center border-b-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                      current ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}

/** The label of the current reference section, for the closed mobile menu. */
export function CurrentSectionLabel() {
  const pathname = usePathname();
  const section = activeSection(SECTIONS, pathname, REFERENCE_BASE);
  return <span className="truncate text-muted-foreground">{section?.label ?? 'Overview'}</span>;
}
