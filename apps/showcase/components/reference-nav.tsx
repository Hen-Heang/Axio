'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { activeSection, isPageActive, referenceSections } from '@ax-harness/reference/lib/sections';
import { cn } from '@ax-harness/reference/lib/utils';
import { REFERENCE_BASE } from './reference-base';

const SECTIONS = referenceSections(REFERENCE_BASE);

/** Every reference page, grouped as in Axio. Pages of a multi-page section are indented under it. */
export function ReferenceNav() {
  const pathname = usePathname();
  const current = activeSection(SECTIONS, pathname, REFERENCE_BASE);
  return (
    <nav aria-label="Reference sections">
      <ul className="grid grid-cols-1 gap-0.5 text-sm">
        {SECTIONS.map(section => {
          const single = section.pages.length === 1;
          const first = section.pages[0]!;
          return (
            <li key={section.label}>
              <Link
                href={`${first.href}/`}
                aria-current={single && isPageActive(first, pathname, REFERENCE_BASE) ? 'page' : undefined}
                className={cn(
                  'flex h-8 items-center gap-2.5 rounded-md px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  section === current ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                )}
              >
                <section.Icon className="size-4 shrink-0" aria-hidden />
                <span className="truncate">{section.label}</span>
              </Link>
              {single ? null : (
                <ul className="mt-0.5 mb-1 ml-6 grid grid-cols-1 gap-0.5 border-l pl-2">
                  {section.pages.map(page => {
                    const active = isPageActive(page, pathname, REFERENCE_BASE);
                    return (
                      <li key={page.href}>
                        <Link
                          href={`${page.href}/`}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex h-7 items-center rounded-md px-2 text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {page.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
