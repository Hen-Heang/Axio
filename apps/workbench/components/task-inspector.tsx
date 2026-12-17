'use client';

import { useEffect, useId, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { setDrawerOpen, useDrawer } from '@/lib/client/task-drawer';
import { cn } from '@ax-harness/reference/lib/utils';
import {
  INSPECTOR_TAB_KEY, INSPECTOR_WIDTH_KEY, INSPECTOR_WIDTH, setPreference, usePreference,
} from '@/components/shell/preferences';

/*
 * The task details drawer: the requirement and checks, the task's context and its
 * engineering record (changes, evidence, handoff) beside the conversation, which stays
 * the main surface. From 1280 px it is a column on the right that can be resized and put
 * away; below that it is an overlay over the right edge, opened from the header and
 * closed with Escape, its close button or a click outside. Only the chosen tab is
 * mounted, so a panel loads its data when it is opened and never twice.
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

export function TaskInspector({ id, panels, storageKey = INSPECTOR_TAB_KEY }: {
  id: string;
  panels: InspectorPanel[];
  /** Where the chosen tab is remembered; each workspace view keeps its own. */
  storageKey?: string;
}) {
  const stored = usePreference(storageKey);
  const active = panels.find(panel => panel.id === stored) ?? panels[0]!;
  const storedWidth = Number(usePreference(INSPECTOR_WIDTH_KEY));
  const width = Number.isFinite(storedWidth) && storedWidth > 0 ? clampWidth(storedWidth) : INSPECTOR_WIDTH.initial;
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const aside = useRef<HTMLElement>(null);
  const { open, wide } = useDrawer();
  const overlay = open && !wide;

  // As an overlay: focus moves in when it opens, Escape or a click outside closes it.
  useEffect(() => {
    if (!overlay) return;
    const panel = aside.current;
    const returnTo = document.activeElement as HTMLElement | null;
    panel?.querySelector<HTMLElement>('[role=tab][aria-selected=true], h2, button')?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setDrawerOpen(false);
    };
    const onPointer = (event: globalThis.PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!panel?.contains(target) && !target.closest('[aria-controls="' + id + '"]')) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
      if (returnTo?.isConnected && panel?.contains(document.activeElement)) returnTo.focus();
    };
  }, [overlay, id]);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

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
      ref={aside}
      id={id}
      aria-label="Task details"
      className={cn(
        'relative min-h-0 min-w-0 shrink-0 flex-col bg-sidebar',
        'xl:flex xl:w-(--inspector-width) xl:border-l context-closed:xl:hidden',
        // Below 1280 px: an overlay on the right edge, shown only while open.
        'max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:w-[min(26rem,100vw)] max-xl:border-l max-xl:shadow-2xl',
        overlay ? 'max-xl:flex' : 'max-xl:hidden',
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize task panel"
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
      <button
        type="button"
        onClick={() => setDrawerOpen(false)}
        aria-label="Close task details"
        title="Close task details"
        className="absolute top-1.5 right-1.5 z-10 grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring xl:hidden"
      >
        <X className="size-4" aria-hidden />
      </button>
      {panels.length === 1 ? (
        // One panel needs no tabs: a heading names it.
        <h2 id={`${base}-tab-${active.id}`} className="shrink-0 border-b px-4 py-2.5 text-sm font-medium xl:px-5">{active.label}</h2>
      ) : (
      <div role="tablist" aria-label="Task details" className="flex shrink-0 gap-0.5 overflow-x-auto border-b px-2 pt-1.5 max-xl:pr-11">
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
                '-mb-px shrink-0 rounded-t-md border-b-2 px-2 py-1.5 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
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
          'min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          // The panels were sections of the page, each opening with a rule; inside a tab the first one does not.
          '[&>section]:border-t-0 [&>section]:pt-0 [&>div>section:first-child]:border-t-0 [&>div>section:first-child]:pt-0',
        )}
      >
        {active.content}
      </div>
    </aside>
  );
}
