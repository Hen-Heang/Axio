'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useId, type MouseEvent } from 'react';
import { Activity, ClipboardList, FolderGit2, History, House, Plus, Search, Settings, SquareTerminal, type LucideIcon } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { openSettings } from '@/components/settings/settings-dialog';
import { terminalHref } from '@/lib/terminal-session';
import { openPalette } from './command-palette';
import { ModeSwitch, useMode } from './mode-switch';
import { NEW_SESSION } from './global-shortcuts';
import { ProjectTree } from './project-tree';
import { useServices } from '@/components/use-services';
import { isLive } from '@/lib/services-view';

interface Item {
  label: string;
  Icon: LucideIcon;
  href: string;
  match?: (path: string) => boolean;
  /** Shown as the tooltip, and to assistive technology, when it says more than the label. */
  title?: string;
}

/*
 * The sidebar, top to bottom: New session and Search; Workspace (Home, or My TRDs in
 * Work mode, and Running: services and commands Axio started); then Projects, with an
 * Add project button beside the heading and a menu on each project, and with each
 * project's tasks and, under each task, its AI sessions and running terminals, so every
 * session appears in one place; then terminals that stopped recently. At the bottom:
 * Terminal (the terminal workspace, reopening the task you were on), History (past AI
 * conversations) and Settings, which opens over the current screen.
 *
 * Every task is listed under its project, and all of them on /tasks, reached from Home's
 * "View all" and from Search. The Prompt Library and the engineering reference are
 * reached from Search (⌘K), from
 * Quick Start, and from Settings → About; the theme is in Settings → Appearance.
 */
const MAIN: Item[] = [
  { label: 'Home', Icon: House, href: '/', match: path => path === '/' },
  { label: 'Running', Icon: Activity, href: '/running', match: path => path === '/running', title: 'Running: services and commands Axio started' },
  { label: 'Terminal', Icon: SquareTerminal, href: '/terminals', match: path => path === '/terminals', title: 'Terminal: the terminals of the task you are on' },
];

/** The project tree has no room in the icon rail; one icon opens the projects screen. */
const PROJECTS_RAIL: Item = { label: 'Projects', Icon: FolderGit2, href: '/projects', match: path => path === '/projects' || path.startsWith('/projects/') };

const HISTORY: Item = { label: 'History', Icon: History, href: '/sessions', match: path => path === '/sessions', title: 'History: past AI conversations' };
const SETTINGS: Item = { label: 'Settings', Icon: Settings, href: '/settings', match: path => path === '/settings', title: 'Settings (⌘, or Ctrl+,)' };

const ITEM = 'relative flex h-nav items-center gap-2.5 rounded-md px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring collapsed:justify-center collapsed:px-0';

function NavItem({ item, pathname, onClick, count }: { item: Item; pathname: string; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void; count?: number }) {
  const { label, Icon, href, match, title } = item;
  const active = match ? match(pathname) : pathname === href;
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        title={title ?? label}
        {...(onClick ? { onClick } : {})}
        className={cn(
          ITEM,
          active
            ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-sidebar-primary collapsed:before:-left-1.5'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="truncate collapsed:sr-only">{label}</span>
        {count ? <span className="ml-auto rounded-full bg-sidebar-accent px-1.5 text-[10px] tabular-nums text-muted-foreground collapsed:hidden">{count}<span className="sr-only"> running</span></span> : null}
      </Link>
    </li>
  );
}

/** A plain click opens Settings over the current screen; a new-tab click still opens the page. */
function openSettingsDialog(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (window.location.pathname === '/settings') return;
  event.preventDefault();
  openSettings();
}

/**
 * Navigation shared by the desktop sidebar and the mobile sheet.
 */
export function SidebarNav() {
  const pathname = usePathname();
  const mode = useMode();
  const { services } = useServices();
  const runningCount = services?.filter(service => isLive(service.state)).length ?? 0;
  const workspaceId = useId();
  const terminal = MAIN.find(item => item.href === '/terminals');
  // Work mode's Home is My TRDs; a new session there starts from a TRD, not a blank composer.
  const main = mode === 'work'
    ? [{ ...MAIN[0]!, label: 'My TRDs', Icon: ClipboardList, title: 'My TRDs: your assigned WE-ADP tasks', match: (path: string) => path === '/' || path.startsWith('/work/') }, ...MAIN.slice(1)]
    : MAIN;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid gap-1 px-3 pb-2 collapsed:justify-items-center collapsed:px-0">
        <ModeSwitch />
        {mode === 'work' ? null : <Link
          href="/?new=1"
          title="New session (Alt+N)"
          aria-keyshortcuts="Alt+N"
          onClick={event => {
            // Already on Home: focus its composer rather than reloading the page.
            if (window.location.pathname !== '/' || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            window.dispatchEvent(new Event(NEW_SESSION));
          }}
          className="flex h-nav items-center gap-2 rounded-md px-2 text-sm font-medium text-sidebar-accent-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring collapsed:size-8 collapsed:justify-center collapsed:px-0"
        >
          <Plus className="size-4 shrink-0" aria-hidden />
          <span className="truncate collapsed:sr-only">New session</span>
        </Link>}
        <button
          type="button"
          onClick={openPalette}
          title="Search tasks, sessions, projects, templates and commands (⌘K or Ctrl+K)"
          aria-keyshortcuts="Meta+K Control+K"
          className="flex h-nav items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring collapsed:size-8 collapsed:justify-center collapsed:px-0"
        >
          <Search className="size-4 shrink-0" aria-hidden />
          <span className="flex-1 truncate text-left collapsed:sr-only">Search</span>
          <kbd className="rounded border border-sidebar-border px-1 text-[10px] text-muted-foreground collapsed:hidden" aria-hidden>⌘K</kbd>
        </button>
      </div>
      {/* relative: screen-reader-only labels (absolutely positioned) scroll with the list instead of stretching the page. */}
      <nav aria-label="Main" className="relative min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <section aria-labelledby={workspaceId} className="mb-4">
          <h2 id={workspaceId} className="mb-1 flex h-7 items-center pl-2 text-xs font-medium tracking-wide text-muted-foreground uppercase collapsed:sr-only">Workspace</h2>
          <ul className="grid grid-cols-1 gap-0.5">
            {main.filter(item => item.href !== '/terminals').map(item => (
              <NavItem key={item.label} item={item} pathname={pathname} {...(item.href === '/running' ? { count: runningCount } : {})} />
            ))}
          </ul>
        </section>
        <Suspense fallback={null}>
          <ProjectTree />
        </Suspense>
        <ul className="mb-4 hidden collapsed:grid">
          <NavItem item={PROJECTS_RAIL} pathname={pathname} />
        </ul>
      </nav>
      <div className="grid grid-cols-1 gap-0.5 border-t border-sidebar-border px-3 py-2 collapsed:justify-items-center collapsed:px-0">
        <ul className="grid grid-cols-1 gap-0.5" aria-label="More">
          {/* The terminal workspace keeps the task (or project) of the page it is opened from, else the last one used. */}
          {terminal ? <NavItem item={{ ...terminal, href: terminalHref(pathname) }} pathname={pathname} /> : null}
          <NavItem item={HISTORY} pathname={pathname} />
          <NavItem item={SETTINGS} pathname={pathname} onClick={openSettingsDialog} />
        </ul>
      </div>
    </div>
  );
}
