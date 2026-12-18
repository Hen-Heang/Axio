'use client';

import Link from 'next/link';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { BrandMark } from '@ax-harness/reference/components/brand-mark';
import { TooltipProvider } from '@ax-harness/reference/components/ui/tooltip';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@ax-harness/reference/components/ui/sheet';
import { setPreference, SIDEBAR_KEY, usePreference } from './preferences';
import { CommandPalette, openPalette } from './command-palette';
import { SettingsDialog, TerminalChrome } from '@/components/settings/settings-dialog';
import { AddProjectDialog } from '@/components/add-project-dialog';
import { GlobalShortcuts } from './global-shortcuts';
import { SidebarNav } from './sidebar';
import { ThemeSync } from './theme-toggle';

function Brand() {
  return (
    <Link href="/" className="flex min-w-0 items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <BrandMark className="size-6 shrink-0" />
      <span className="truncate collapsed:sr-only">Axio</span>
    </Link>
  );
}

/**
 * The persistent application frame: a collapsible sidebar from 1024 px, a sheet below
 * it, and the page in between. It reads no records, so it needs no access check.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const collapsed = usePreference(SIDEBAR_KEY) === 'collapsed';
  const [sheetOpen, setSheetOpen] = useState(false);

  function toggle() {
    const next = !collapsed;
    setPreference(SIDEBAR_KEY, next ? 'collapsed' : 'expanded');
    if (next) document.documentElement.dataset['sidebar'] = 'collapsed';
    else delete document.documentElement.dataset['sidebar'];
  }

  return (
    <TooltipProvider>
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only z-50 rounded-md bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-2 focus:ring-ring">
        Skip to content
      </a>

      <aside
        data-collapsible
        aria-label="Axio"
        className="sticky top-0 hidden h-dvh w-sidebar shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex collapsed:w-12"
      >
        <div className="flex h-header shrink-0 items-center justify-between gap-2 px-3 collapsed:justify-center collapsed:px-0">
          <div className="min-w-0 collapsed:hidden"><Brand /></div>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="grid size-8 shrink-0 place-items-center rounded-md text-sidebar-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PanelLeftClose className="size-4 collapsed:hidden" aria-hidden />
            <PanelLeftOpen className="hidden size-4 collapsed:block" aria-hidden />
          </button>
        </div>
        <SidebarNav />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-30 flex h-13 shrink-0 items-center gap-2 border-b bg-sidebar px-2 text-sidebar-foreground lg:hidden">
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger className="grid size-9 place-items-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring" aria-label="Open navigation">
              <Menu className="size-4" aria-hidden />
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-72 max-w-[85vw] gap-0 bg-sidebar p-0 text-sidebar-foreground"
              // Following a link inside the sheet closes it.
              onClick={(event: MouseEvent) => { if ((event.target as HTMLElement).closest('a, [data-add-project-trigger], [data-closes-sheet]')) setSheetOpen(false); }}
            >
              <div className="flex h-13 shrink-0 items-center px-4 pr-12">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SheetDescription className="sr-only">Axio screens and display settings.</SheetDescription>
                <Brand />
              </div>
              <SidebarNav />
            </SheetContent>
          </Sheet>
          <Brand />
          <button
            type="button"
            onClick={openPalette}
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            className="ml-auto grid size-9 place-items-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="size-4" aria-hidden />
          </button>
        </div>
        <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
          {children}
        </main>
        <CommandPalette />
        <SettingsDialog />
        <AddProjectDialog />
        <GlobalShortcuts />
        <ThemeSync />
        <TerminalChrome />
      </div>
    </div>
    </TooltipProvider>
  );
}
