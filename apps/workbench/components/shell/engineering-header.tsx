'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PageHeader } from '@/components/page';
import { cn } from '@ax-harness/reference/lib/utils';
import { ENGINEERING_ROOT, ENGINEERING_SECTIONS, activeSection, isPageActive, type EngineeringSection } from './engineering-sections';

/**
 * The top of every engineering page: the same 52 px bar the workspace screens use,
 * naming the section; then a row of the reference's sections, which keeps every section
 * one click away now that the sidebar leaves the reference to Search and Settings → About;
 * then tabs between the section's pages when it has more than one.
 */
export function EngineeringHeader() {
  const pathname = usePathname();
  const section = activeSection(pathname);
  const overview = !section || pathname === ENGINEERING_ROOT;
  return (
    <>
      {overview
        ? <PageHeader current="Engineering" />
        : <PageHeader crumbs={[{ href: ENGINEERING_ROOT, label: 'Engineering' }]} current={section.label} />}
      <SectionNav current={section} />
      {section && section.pages.length > 1 ? <SectionTabs section={section} pathname={pathname} /> : null}
    </>
  );
}

function SectionNav({ current }: { current: EngineeringSection | undefined }) {
  return (
    <nav aria-label="Engineering" className="overflow-x-auto border-b bg-muted/30 px-4 lg:px-6">
      <ul className="flex min-w-max gap-1 py-1.5">
        {ENGINEERING_SECTIONS.map(section => {
          const active = section === current;
          return (
            <li key={section.label}>
              <Link
                href={section.pages[0]!.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'bg-background font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <section.Icon className="size-3.5" aria-hidden />
                {section.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function SectionTabs({ section, pathname }: { section: EngineeringSection; pathname: string }) {
  return (
    <nav aria-label={`${section.label} pages`} className="border-b px-4 lg:px-6">
      <ul className="flex flex-wrap gap-x-5">
        {section.pages.map(page => {
          const current = isPageActive(page, pathname);
          return (
            <li key={page.href}>
              <Link
                href={page.href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'inline-flex h-10 items-center border-b-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  current
                    ? 'border-foreground font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {page.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
