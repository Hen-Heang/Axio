'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { SITE } from '@/lib/content';
import { Wordmark } from './brand';
import { GitHubIcon } from './github-icon';
import { NAV, isCurrent } from './nav-items';
import { ThemeToggle } from './theme-toggle';

/**
 * The site bar: the wordmark, the primary navigation, GitHub and the theme. Below
 * 1024 px the navigation moves into a panel behind a menu button, which closes when a
 * page is chosen or Escape is pressed.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panel = useId();

  // A new page closes the panel. Adjusting state during render, keyed by the path.
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 lg:px-6">
        <Link href="/" aria-label="Axio home" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Wordmark />
        </Link>
        <nav aria-label="Site" className="hidden lg:block">
          <ul className="flex items-center gap-1 text-sm">
            {NAV.map(item => {
              const current = isCurrent(item.href, pathname);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-9 items-center rounded-md px-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                      current ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex items-center gap-2">
          <a href={SITE.repository} className="hidden h-9 items-center gap-2 rounded-md px-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex">
            <GitHubIcon />
            GitHub
          </a>
          <ThemeToggle className="hidden sm:flex" />
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => setOpen(value => !value)}
            className="grid size-10 place-items-center rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            {open ? <X className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />}
            <span className="sr-only">Menu</span>
          </button>
        </div>
      </div>
      <div id={panel} hidden={!open} className="border-t lg:hidden">
        <nav aria-label="Site menu" className="mx-auto max-w-6xl px-4 py-3">
          <ul className="grid grid-cols-1 gap-1 text-[0.9375rem]">
            {NAV.map(item => {
              const current = isCurrent(item.href, pathname);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'flex h-11 items-center rounded-md px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      current ? 'bg-secondary font-medium' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
            <li>
              <a href={SITE.repository} className="flex h-11 items-center gap-2 rounded-md px-3 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <GitHubIcon /> GitHub
              </a>
            </li>
          </ul>
          <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3 sm:hidden">
            <span className="text-sm text-muted-foreground">Theme</span>
            <ThemeToggle />
          </div>
        </nav>
      </div>
    </header>
  );
}
