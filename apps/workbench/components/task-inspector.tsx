'use client';

import { useEffect, useId, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import {
  INSPECTOR_TAB_KEY, INSPECTOR_WIDTH_KEY, INSPECTOR_WIDTH, setPreference, usePreference,
} from '@/components/shell/preferences';

/*
 * The task page's details drawer: the requirement, the review and the task's context
 * beside the conversation, which stays the main surface. From 1280 px it is a column on
 * the right that can be resized and put away (a remembered preference); below that it
 * is an overlay, closed until asked for. It is rendered once in either case, and only
 * the chosen tab is mounted, so a panel loads its data when it is opened and never twice.
 *
 * The tabs follow the ARIA tabs pattern: arrow keys, Home and End move between them
 * and activate the tab. The chosen tab and the width are per-browser preferences.
 */

export interface InspectorPanel {
  id: string;
  label: string;
  content: ReactNode;
}

function clampWidth(value: number): number {
  return Math.min(INSPECTOR_WIDTH.max, Math.max(INSPECTOR_WIDTH.min, Math.round(value)));
}

function applyWidth(width: number) {
  document.documentElement.style.setProperty('--inspector-width', `${width}px`);
}

export function TaskInspector({ id, panels, storageKey = INSPECTOR_TAB_KEY, narrowOpen = false, onNarrowClose, label = 'Task details' }: {
  id: string;
  panels: InspectorPanel[];
  /** Where the chosen tab is remembered. */
  storageKey?: string;
  /** Below 1280 px the drawer overlays the page, and shows only while this is true. */
  narrowOpen?: boolean | undefined;
  onNarrowClose?: (() => void) | undefined;
  label?: string | undefined;
}) {
  const stored = usePreference(storageKey);
  const active = panels.find(panel => panel.id === stored) ?? panels[0]!;
  const storedWidth = Number(usePreference(INSPECTOR_WIDTH_KEY));
  const width = Number.isFinite(storedWidth) && storedWidth > 0 ? clampWidth(storedWidth) : INSPECTOR_WIDTH.initial;
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  // Escape closes the overlay (below 1280 px) and returns focus to whatever opened it.
  useEffect(() => {
    if (!narrowOpen || !onNarrowClose) return;
    const opener = document.activeElement as HTMLElement | null;
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || window.matchMedia('(min-width: 1280px)').matches) return;
      event.preventDefault();
      onNarrowClose?.();
      opener?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [narrowOpen, onNarrowClose]);

  function choose(index: number) {
    const panel = panels[(index + panels.length) % panels.length]!;
    setPreference(storageKey, panel.id);
    tabs.current[panels.indexOf(panel)]?.focus();
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: panels.length - 1 };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    choose(target);
  }

  function setWidth(next: number) {
    const value = clampWidth(next);
    applyWidth(value);
    setPreference(INSPECTOR_WIDTH_KEY, String(value));
  }

  function onSeparatorKey(event: KeyboardEvent<HTMLDivElement>) {
    // The panel sits on the right, so moving its edge left makes it wider.
    const step = event.shiftKey ? 64 : 16;
    const changes: Record<string, number> = {
      ArrowLeft: width + step, ArrowRight: width - step, Home: INSPECTOR_WIDTH.max, End: INSPECTOR_WIDTH.min,
    };
    const next = changes[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setWidth(next);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    applyWidth(clampWidth(drag.current.startWidth + drag.current.startX - event.clientX));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const final = clampWidth(drag.current.startWidth + drag.current.startX - event.clientX);
    drag.current = null;
    setWidth(final);
  }

  return (
    <aside
      id={id}
      aria-label={label}
      className={cn(
        // Below 1280 px: an overlay on the right, shown on request.
        'fixed inset-y-0 right-0 z-40 w-[min(24rem,92vw)] min-w-0 shrink-0 flex-col border-l bg-background shadow-2xl',
        narrowOpen ? 'flex' : 'hidden',
        // From 1280 px: a resizable column in the workspace, open unless put away.
        'xl:relative xl:inset-auto xl:z-auto xl:flex xl:w-(--inspector-width) xl:bg-sidebar/30 xl:shadow-none context-closed:xl:hidden',
      )}
    >
      {onNarrowClose ? (
        <button type="button" onClick={onNarrowClose} aria-label="Close details" className="absolute top-1.5 right-2 z-10 grid size-control-compact place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring xl:hidden">
          <X className="size-4" aria-hidden />
        </button>
      ) : null}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize task details"
        aria-controls={id}
        aria-valuemin={INSPECTOR_WIDTH.min}
        aria-valuemax={INSPECTOR_WIDTH.max}
        aria-valuenow={width}
        tabIndex={0}
        onKeyDown={onSeparatorKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }}
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-transparent hover:after:bg-ring/60 focus-visible:after:bg-ring xl:block"
      />
      {panels.length === 1 ? (
        // One panel needs no tabs: a heading names it.
        <h2 id={`${base}-tab-${active.id}`} className="shrink-0 border-b px-4 py-2.5 text-sm font-medium xl:px-5">{active.label}</h2>
      ) : (
      <div role="tablist" aria-label={label} className="flex shrink-0 gap-1 overflow-x-auto border-b px-3 pt-2 pr-12 xl:px-4">
        {panels.map((panel, index) => {
          const selected = panel === active;
          return (
            <button
              key={panel.id}
              ref={element => { tabs.current[index] = element; }}
              type="button"
              role="tab"
              id={`${base}-tab-${panel.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${panel.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(index)}
              onKeyDown={event => onTabKey(event, index)}
              className={cn(
                '-mb-px shrink-0 rounded-t-md border-b-2 px-2.5 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                selected ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {panel.label}
            </button>
          );
        })}
      </div>
      )}
      <div
        role="tabpanel"
        id={`${base}-panel-${active.id}`}
        aria-labelledby={`${base}-tab-${active.id}`}
        tabIndex={0}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto px-4 py-5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring xl:px-5',
          // The panels were sections of the page, each opening with a rule; inside a tab the first one does not.
          '[&>section]:border-t-0 [&>section]:pt-0 [&>div>section:first-child]:border-t-0 [&>div>section:first-child]:pt-0',
        )}
      >
        {active.content}
      </div>
    </aside>
  );
}
