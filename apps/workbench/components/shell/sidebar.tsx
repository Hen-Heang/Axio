'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useId, useState } from 'react';
import {
  BookText, Bot, ChevronRight, FolderGit2, House, Library, ListTodo, Plus, Search, Settings, SquareTerminal, type LucideIcon,
} from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { ActiveSessions } from './active-sessions';
import { ENGINEERING_ROOT, ENGINEERING_SECTIONS, activeSection, isEngineeringPath } from './engineering-sections';
import { openPalette } from './command-palette';
import { ProjectTree } from './project-tree';
import { ThemeToggle } from './theme-toggle';

interface Item {
  label: string;
  Icon: LucideIcon;
  /** Present only for screens that exist. Without one, the item is shown as planned. */
  href?: string;
  match?: (path: string) => boolean;
}

/*
 * The sidebar, top to bottom: Workspace (the screens for doing work, the Terminal
 * workspace among them), Projects (the tree of projects, tasks and AI sessions), Active
 * sessions (open terminals), History (past AI conversations), Engineering, Settings.
 * Only screens that exist are listed.
 */
const WORKSPACE: Item[] = [
  { label: 'Home', Icon: House, href: '/', match: path => path === '/' },
  { label: 'Terminal', Icon: SquareTerminal, href: '/terminals', match: path => path === '/terminals' },
  { label: 'Tasks', Icon: ListTodo, href: '/tasks', match: path => path === '/tasks' },
  { label: 'Prompt Library', Icon: BookText, href: '/prompts', match: path => path === '/prompts' },
];

const HISTORY: Item[] = [
  { label: 'AI Sessions', Icon: Bot, href: '/sessions', match: path => path === '/sessions' },
];

/** The project tree has no room in the icon rail; one icon opens the projects screen. */
const PROJECTS_RAIL: Item = { label: 'Projects', Icon: FolderGit2, href: '/projects', match: path => path === '/projects' || path.startsWith('/projects/') };

const GROUP_LABEL = 'text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase';

const FOOTER: Item = { label: 'Settings', Icon: Settings, href: '/settings', match: path => path === '/settings' };

function NavItem({ item, pathname }: { item: Item; pathname: string }) {
  const { label, Icon, href, match } = item;
  if (!href) {
    // A planned capability: plain text, not a link, not focusable, and hidden from the
    // icon rail where an icon alone would look clickable.
    return (
      <li className="flex h-8 items-center gap-2.5 rounded-md px-2 text-muted-foreground collapsed:hidden">
        <Icon className="size-4 shrink-0 opacity-50" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-[0.6875rem] italic">Planned</span>
      </li>
    );
  }
  const active = match ? match(pathname) : pathname === href;
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={cn(
          'relative flex h-8 items-center gap-2.5 rounded-md px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring collapsed:justify-center collapsed:px-0',
          active
            ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-sidebar-primary collapsed:before:-left-1.5'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="truncate collapsed:sr-only">{label}</span>
      </Link>
    </li>
  );
}

/**
 * The read-only engineering reference: a group that starts open on its own pages and
 * closed elsewhere, so the workspace stays the first thing a person sees. The icon rail
 * has room for one entry, which opens the overview.
 */
function EngineeringGroup({ pathname }: { pathname: string }) {
  const inside = isEngineeringPath(pathname);
  const [open, setOpen] = useState(inside);
  // Opening a reference page from anywhere reveals where it sits; leaving keeps the choice.
  const [wasInside, setWasInside] = useState(inside);
  if (inside !== wasInside) {
    setWasInside(inside);
    if (inside) setOpen(true);
  }
  const listId = useId();
  const current = activeSection(pathname);
  return (
    <div className="mb-4">
      <ul className="hidden collapsed:grid">
        <NavItem item={{ label: 'Engineering', Icon: Library, href: ENGINEERING_ROOT, match: isEngineeringPath }} pathname={pathname} />
      </ul>
      <div className="collapsed:hidden">
        <h2 className="mb-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(value => !value)}
            className={cn(GROUP_LABEL, 'flex h-6 w-full items-center gap-1 rounded-md px-2 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring')}
          >
            <span className="flex-1 text-left">Engineering</span>
            <ChevronRight className={cn('size-3.5 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
          </button>
        </h2>
        <ul id={listId} hidden={!open} className="grid grid-cols-1 gap-0.5">
          {ENGINEERING_SECTIONS.map(section => (
            <NavItem
              key={section.label}
              item={{ label: section.label, Icon: section.Icon, href: section.pages[0]!.href, match: () => section === current }}
              pathname={pathname}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Navigation shared by the desktop sidebar and the mobile sheet. Only implemented
 * screens are links; planned ones say so.
 */
export function SidebarNav() {
  const pathname = usePathname();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid gap-1 px-3 pb-2 collapsed:justify-items-center collapsed:px-0">
        <Link
          href="/"
          title="New session"
          className="flex h-8 items-center gap-2 rounded-md border border-sidebar-border bg-background/70 px-2 text-sm font-medium outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring collapsed:size-8 collapsed:justify-center collapsed:px-0"
        >
          <Plus className="size-4 shrink-0" aria-hidden />
          <span className="truncate collapsed:sr-only">New session</span>
        </Link>
        <button
          type="button"
          onClick={openPalette}
          title="Search (⌘K or Ctrl+K)"
          aria-keyshortcuts="Meta+K Control+K"
          className="flex h-8 items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground/85 outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring collapsed:size-8 collapsed:justify-center collapsed:px-0"
        >
          <Search className="size-4 shrink-0" aria-hidden />
          <span className="flex-1 truncate text-left collapsed:sr-only">Search</span>
          <kbd className="rounded border border-sidebar-border px-1 text-[10px] text-muted-foreground collapsed:hidden" aria-hidden>⌘K</kbd>
        </button>
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <div className="mb-4">
          <h2 className={cn(GROUP_LABEL, 'mb-1 px-2 collapsed:sr-only')}>Workspace</h2>
          <ul className="grid grid-cols-1 gap-0.5">
            {WORKSPACE.map(item => <NavItem key={item.label} item={item} pathname={pathname} />)}
          </ul>
        </div>
        <Suspense fallback={null}>
          <ProjectTree />
        </Suspense>
        <ul className="mb-4 hidden collapsed:grid">
          <NavItem item={PROJECTS_RAIL} pathname={pathname} />
        </ul>
        <ActiveSessions />
        <div className="mb-4">
          <h2 className={cn(GROUP_LABEL, 'mb-1 px-2 collapsed:sr-only')}>History</h2>
          <ul className="grid grid-cols-1 gap-0.5">
            {HISTORY.map(item => <NavItem key={item.label} item={item} pathname={pathname} />)}
          </ul>
        </div>
        <EngineeringGroup pathname={pathname} />
      </nav>
      <div className="grid grid-cols-1 gap-2 border-t border-sidebar-border px-3 py-3 collapsed:justify-items-center collapsed:px-0">
        <ul><NavItem item={FOOTER} pathname={pathname} /></ul>
        <ThemeToggle />
        <p className="px-2 text-[0.6875rem] text-muted-foreground collapsed:hidden">Local only · Experimental</p>
      </div>
    </div>
  );
}
