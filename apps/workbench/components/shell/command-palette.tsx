'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { get } from '@/lib/client/api';
import { paletteEntries, searchPalette, type PaletteEntry, type PaletteIndex } from '@/lib/palette';
import { ENGINEERING_SECTIONS } from './engineering-sections';
import { CONTEXT_KEY, setPreference, SIDEBAR_KEY } from './preferences';
import { setTheme } from './theme-toggle';
import { openSettings } from '@/components/settings/settings-dialog';
import { openAddProject } from '@/components/add-project-dialog';
import { newSession } from './global-shortcuts';
import { setMode } from './mode-switch';
import { goToView } from '@/lib/client/workspace-view';

/*
 * The command palette: ⌘K / Ctrl+K anywhere, or the Search button. It finds projects,
 * tasks, recent sessions, templates, settings, the engineering reference and a few
 * commands, from an index read from this machine when it opens. Choosing an entry
 * opens a screen or a dialog, or changes this browser's display; nothing here starts a
 * session or changes a record (Add project opens the dialog where that is confirmed). "Use template" opens Home with the template chosen, where the
 * person still starts the session themselves.
 *
 * A modal dialog with the ARIA combobox pattern: focus stays in the search field, the
 * arrow keys move through the results, Enter chooses, Escape closes, and focus goes
 * back where it was.
 */

export const OPEN_PALETTE = 'axio:open-palette';

const ENGINEERING_LINKS = ENGINEERING_SECTIONS.flatMap(section => section.pages.map(page => ({ section: section.label, label: page.label, href: page.href })));

function run(entry: PaletteEntry, navigate: (href: string) => void) {
  const root = document.documentElement;
  switch (entry.action) {
    // After the palette has closed and handed focus back, so Settings returns it there too.
    case 'open-settings': { const section = entry.section; window.setTimeout(() => openSettings(section), 0); return; }
    case 'add-project': window.setTimeout(openAddProject, 0); return;
    case 'new-session': newSession(navigate); return;
    case 'theme-system': setTheme('system'); return;
    case 'theme-light': setTheme('light'); return;
    case 'theme-dark': setTheme('dark'); return;
    case 'toggle-sidebar': {
      const collapsed = root.dataset['sidebar'] === 'collapsed';
      setPreference(SIDEBAR_KEY, collapsed ? 'expanded' : 'collapsed');
      if (collapsed) delete root.dataset['sidebar'];
      else root.dataset['sidebar'] = 'collapsed';
      return;
    }
    case 'mode-work': case 'mode-personal': setMode(entry.action === 'mode-work' ? 'work' : 'personal'); navigate('/'); return;
    case 'view-agent': goToView('agent'); return;
    case 'view-terminal': goToView('terminal'); return;
    case 'view-changes': goToView('changes'); return;
    case 'view-verify': goToView('verify'); return;
    case 'toggle-task-panel': {
      const closed = root.dataset['context'] === 'closed';
      setPreference(CONTEXT_KEY, closed ? 'open' : 'closed');
      if (closed) delete root.dataset['context'];
      else root.dataset['context'] = 'closed';
      return;
    }
  }
  if (entry.href) navigate(entry.href);
}

export function CommandPalette() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<PaletteIndex | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const returnTo = useRef<HTMLElement | null>(null);
  const isOpen = useRef(false);
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const base = useId();

  const show = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) returnTo.current = document.activeElement;
    setQuery('');
    setActive(0);
    isOpen.current = true;
    setOpen(true);
    // A fresh index each time it opens, so a task created a moment ago is there.
    void get<PaletteIndex>('/api/palette').then(reply => {
      if (reply.ok) {
        setIndex(reply.data);
        setLoadError(null);
      } else {
        setLoadError(reply.error);
      }
    });
  }, []);

  const hide = useCallback(() => {
    isOpen.current = false;
    setOpen(false);
    const target = returnTo.current;
    returnTo.current = null;
    // Not if it was opened again in the meantime: focus belongs in its search field then.
    if (target?.isConnected) window.setTimeout(() => { if (!isOpen.current) target.focus(); }, 0);
  }, []);

  // ⌘K / Ctrl+K toggles it from anywhere; the Search buttons ask for it by event.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) hide();
        else show();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_PALETTE, show);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_PALETTE, show);
    };
  }, [open, show, hide]);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const sections = useMemo(
    () => searchPalette(paletteEntries(index, ENGINEERING_LINKS, { onTaskPage: pathname.startsWith('/tasks/') }), query),
    [index, query, pathname],
  );
  const flat = sections.flatMap(section => section.entries);
  const current = flat[Math.min(active, flat.length - 1)];
  const optionId = (entry: PaletteEntry) => `${base}-${entry.id.replace(/[^\w-]/g, '_')}`;

  // Keep the active option in view as the arrow keys move it.
  useEffect(() => {
    if (!open || !current) return;
    list.current?.querySelector(`#${CSS.escape(optionId(current))}`)?.scrollIntoView({ block: 'nearest' });
  });

  function choose(entry: PaletteEntry) {
    hide();
    run(entry, href => router.push(href));
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      hide();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(value => (Math.min(value, flat.length - 1) + step + flat.length) % flat.length);
    } else if (event.key === 'Home' && event.ctrlKey) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End' && event.ctrlKey) {
      event.preventDefault();
      setActive(flat.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (current) choose(current);
    } else if (event.key === 'Tab') {
      // The dialog has one field; focus stays in it until the palette closes.
      event.preventDefault();
    }
  }

  if (!open) return null;
  const listId = `${base}-results`;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[1px]" onMouseDown={event => { if (event.target === event.currentTarget) hide(); }}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current ? optionId(current) : undefined}
            aria-label="Search Axio"
            value={query}
            onChange={event => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder="Search tasks, sessions, projects, templates and commands"
            autoComplete="off"
            spellCheck={false}
            className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="hidden rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground sm:block">Esc</kbd>
        </div>
        <div ref={list} id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {sections.map(section => {
            const headingId = `${base}-group-${section.group}`;
            return (
              <div key={section.group} role="group" aria-labelledby={headingId} className="mb-1.5">
                <div id={headingId} role="presentation" className="px-2 pt-1.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{section.group}</div>
                {section.entries.map(entry => {
                  const selected = entry === current;
                  return (
                    <div
                      key={entry.id}
                      id={optionId(entry)}
                      role="option"
                      aria-selected={selected}
                      onMouseMove={() => { const at = flat.indexOf(entry); if (at !== active) setActive(at); }}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => choose(entry)}
                      className={cn('flex min-w-0 cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm sm:flex-row sm:items-baseline sm:gap-2', selected && 'bg-accent text-accent-foreground')}
                    >
                      <span className="min-w-0 truncate">{entry.label}</span>
                      {entry.detail ? <span className="min-w-0 truncate text-xs text-muted-foreground">{entry.detail}</span> : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {flat.length === 0 ? (
            <p role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
              {query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing to show yet.'}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-[11px] text-muted-foreground">
          <span>↑ ↓ to move · Enter to open · Esc to close</span>
          {loadError ? <span role="alert" className="text-destructive">Records could not be loaded: {loadError}</span> : index === null ? <span aria-live="polite">Loading records…</span> : null}
        </div>
      </div>
    </div>
  );
}

/** Opens the palette; the sidebar's and the mobile bar's Search buttons use it. */
export function openPalette() {
  window.dispatchEvent(new Event(OPEN_PALETTE));
}
