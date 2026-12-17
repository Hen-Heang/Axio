'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronDown, ChevronUp, Columns2, Grid2x2, Info, Maximize2, Minimize2, Plus, Square, SquareStop, SquareTerminal, X, type LucideIcon } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { TerminalView } from '@/components/terminal-view';
import { useTaskTerminals } from '@/components/use-task-terminals';
import { t } from '@/lib/i18n';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { terminalStatus } from '@/lib/session-status';
import { sessionState, stateLabel } from '@/lib/terminal-session';

/*
 * The task's terminals, as a panel docked under the task workspace, as in an editor: a
 * bar that is always there (tabs, New terminal, layouts, maximize, show or hide), and
 * above it a body whose height is dragged from its top edge. Up to four terminals, the
 * per-task limit, in Single / Side by side / Grid layouts.
 *
 * Terminals belong to the task on the server: hiding the panel, maximizing it, switching
 * view or leaving the page keeps them running, and every terminal stays mounted, so its
 * output is never redrawn from the server. Stop ends one and keeps its output; × closes
 * it. Shown or hidden, layout and height are per-browser preferences; Ctrl+` shows or
 * hides it. The same terminals open full size in the Terminal workspace (/terminals).
 */

export const TERMINAL_OPEN_KEY = 'ax-workbench-terminal-open';
export const TERMINAL_LAYOUT_KEY = 'ax-workbench-terminal-layout';
export const TERMINAL_HEIGHT_KEY = 'ax-workbench-terminal-height';
/** Asks the task page's panel to show itself (and start a terminal if none is open). */
export const TERMINAL_OPEN_EVENT = 'axio:terminal-open';

const HEIGHT = { min: 140, initial: 300 } as const;

type Layout = 'single' | 'split' | 'grid';
const LAYOUTS: Layout[] = ['single', 'split', 'grid'];
/** The same icons the Terminal workspace uses for the same layouts. */
const LAYOUT_ICON: Record<Layout, LucideIcon> = { single: Square, split: Columns2, grid: Grid2x2 };

const ICON_BUTTON = 'inline-grid size-7 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function TerminalPanel({ taskId, root }: { taskId: string; root: string }) {
  const uid = useId();
  const open = usePreference(TERMINAL_OPEN_KEY) === 'open';
  const storedLayout = usePreference(TERMINAL_LAYOUT_KEY);
  const storedHeight = Number(usePreference(TERMINAL_HEIGHT_KEY));
  const { list, connection, starting, error, router, create: start, stop, close } = useTaskTerminals(taskId);
  // One terminal is always shown on its own, whatever layout was chosen for several.
  const layout: Layout = list.length > 1 && LAYOUTS.includes(storedLayout as Layout) ? storedLayout as Layout : 'single';
  const [chosen, setActive] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const section = useRef<HTMLElement>(null);
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  // The chosen terminal, or the first one once the chosen one has closed.
  const active = list.some(item => item.id === chosen) ? chosen : list[0]?.id ?? null;
  const height = Number.isFinite(storedHeight) && storedHeight >= HEIGHT.min ? storedHeight : HEIGHT.initial;
  const showBody = open && list.length > 0;
  const max = maximized && showBody;

  const setOpen = useCallback((next: boolean) => setPreference(TERMINAL_OPEN_KEY, next ? 'open' : 'closed'), []);
  const focusTerminal = (id: string | null) => window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-terminal="${id}"] textarea`)?.focus());

  // Maximized, the panel takes the workspace's whole height; the views hide (still mounted).
  useEffect(() => {
    const root = document.documentElement;
    if (max) root.dataset['terminalMax'] = 'true';
    else delete root.dataset['terminalMax'];
    return () => { delete root.dataset['terminalMax']; };
  }, [max]);

  async function create() {
    if (!open) setOpen(true);
    const id = await start();
    if (!id) return;
    setActive(id);
    focusTerminal(id);
  }

  // Ctrl+` from anywhere on the task page, as in most editors; and the More menu's request.
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.code !== 'Backquote' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(!open);
      if (!open) focusTerminal(active);
    }
    function onRequest() {
      setOpen(true);
      if (list.length === 0) void create();
      else focusTerminal(active);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener(TERMINAL_OPEN_EVENT, onRequest);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(TERMINAL_OPEN_EVENT, onRequest);
    };
  }); // Re-bound each render, so it always sees the current list.

  function limit(): number {
    // Leave the workspace above at least 160 px.
    const parent = section.current?.parentElement?.getBoundingClientRect().height ?? 800;
    return Math.max(HEIGHT.min, parent - 160);
  }
  function setHeight(next: number) {
    const value = Math.round(Math.min(limit(), Math.max(HEIGHT.min, next)));
    setPreference(TERMINAL_HEIGHT_KEY, String(value));
  }
  function onSeparatorKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 80 : 24;
    const changes: Record<string, number> = { ArrowUp: height + step, ArrowDown: height - step, Home: limit(), End: HEIGHT.min };
    const next = changes[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setHeight(next);
  }
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startHeight: section.current?.getBoundingClientRect().height ?? height };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !section.current) return;
    const next = Math.min(limit(), Math.max(HEIGHT.min, drag.current.startHeight + drag.current.startY - event.clientY));
    section.current.style.height = `${next}px`;
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const final = drag.current.startHeight + drag.current.startY - event.clientY;
    drag.current = null;
    setHeight(final);
  }

  // Which terminals show: the chosen one; it and the next; or all of them.
  const index = Math.max(0, list.findIndex(item => item.id === active));
  const shown = new Set(
    layout === 'grid' ? list.map(item => item.id)
      : layout === 'split' ? [list[index]?.id, list[(index + 1) % Math.max(list.length, 1)]?.id]
      : [list[index]?.id],
  );
  const activeItem = list.find(item => item.id === active);

  return (
    <section
      ref={section}
      aria-labelledby={`${uid}-heading`}
      // Never more than half the workspace, so the conversation keeps room on a short screen.
      style={showBody && !max ? { height: `min(${height}px, 50%)` } : undefined}
      className={cn('relative flex min-h-0 min-w-0 shrink-0 flex-col border-t bg-background', max && 'flex-1')}
    >
      {showBody && !max ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('terminal.resize')}
          aria-controls={`${uid}-body`}
          aria-valuemin={HEIGHT.min}
          aria-valuenow={height}
          tabIndex={0}
          onKeyDown={onSeparatorKey}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { drag.current = null; }}
          className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none outline-none after:absolute after:inset-x-0 after:top-[3px] after:h-0.5 after:bg-transparent hover:after:bg-ring/60 focus-visible:after:bg-ring"
        />
      ) : null}
      <div className="flex h-9 min-w-0 shrink-0 items-center gap-1 px-2">
        <h2 id={`${uid}-heading`} className="inline-flex h-7 shrink-0 items-center gap-1.5 px-1.5 text-xs font-medium">
          <SquareTerminal className="size-3.5" aria-hidden />
          {t('terminal.heading')}
        </h2>
        {list.length > 0 ? (
          // A list of buttons rather than tabs: each terminal has its own close button
          // beside it, and Side by side and Grid show several at once.
          <ul aria-label={t('terminal.tabs')} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
            {list.map(item => {
              const state = sessionState(item, connection);
              return (
                <li key={item.id} className={cn('inline-flex shrink-0 items-center rounded', item.id === active && open ? 'bg-muted' : '')}>
                  <button
                    type="button"
                    aria-pressed={item.id === active}
                    onClick={() => { setActive(item.id); if (!open) setOpen(true); focusTerminal(item.id); }}
                    title={item.cwd}
                    className="inline-flex h-7 items-center gap-1.5 rounded-l px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <SessionStatusIndicator status={terminalStatus(state)} decorative />
                    {item.title}
                    {state !== 'running' ? <span className="text-muted-foreground">· {stateLabel(state, item)}</span> : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => void close(item.id)}
                    aria-label={t('terminal.stop', { title: item.title })}
                    title={t('terminal.stop', { title: item.title })}
                    className="inline-grid size-7 place-items-center rounded-r text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground max-sm:sr-only">{t('terminal.emptyShort')}</span>
        )}
        <div className="flex shrink-0 items-center gap-0.5">
          {open && list.length > 1 ? (
            <div role="group" aria-label={t('terminal.layout')} className="flex items-center max-sm:hidden">
              {LAYOUTS.map(item => {
                const Icon = LAYOUT_ICON[item];
                const label = t(`terminal.${item}`);
                const pressed = (LAYOUTS.includes(storedLayout as Layout) ? storedLayout : 'single') === item;
                return (
                  <button key={item} type="button" aria-pressed={pressed} aria-label={label} title={label} onClick={() => setPreference(TERMINAL_LAYOUT_KEY, item)} className={cn(ICON_BUTTON, pressed && 'bg-muted text-foreground')}>
                    <Icon className="size-3.5" aria-hidden />
                  </button>
                );
              })}
            </div>
          ) : null}
          {activeItem && activeItem.status === 'running' && open ? (
            <button type="button" onClick={() => void stop(activeItem.id)} aria-label={t('terminal.stopOne', { title: activeItem.title })} title={t('terminal.stopOne', { title: activeItem.title })} className={ICON_BUTTON}>
              <SquareStop className="size-3.5" aria-hidden />
            </button>
          ) : null}
          <button type="button" onClick={() => void create()} disabled={starting > 0} aria-label={t('terminal.new')} title={t('terminal.newTitle', { root })} className={ICON_BUTTON}>
            <Plus className="size-4" aria-hidden />
          </button>
          {showBody ? (
            <button type="button" onClick={() => setMaximized(value => !value)} aria-pressed={max} aria-label={max ? t('terminal.restore') : t('terminal.maximize')} title={max ? t('terminal.restore') : t('terminal.maximize')} className={ICON_BUTTON}>
              {max ? <Minimize2 className="size-3.5" aria-hidden /> : <Maximize2 className="size-3.5" aria-hidden />}
            </button>
          ) : null}
          <Link href={`/terminals?task=${encodeURIComponent(taskId)}`} aria-label={t('terminal.openWorkspace')} title={t('terminal.openWorkspace')} className={cn(ICON_BUTTON, 'max-sm:hidden')}>
            <SquareTerminal className="size-3.5" aria-hidden />
          </Link>
          <span className={cn(ICON_BUTTON, 'cursor-help max-sm:hidden')} title={t('terminal.note')}>
            <Info className="size-3.5" aria-hidden />
            <span className="sr-only">{t('terminal.about')}: {t('terminal.note')}</span>
          </span>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={`${uid}-body`} aria-label={open ? t('terminal.hide') : t('terminal.show')} title={`${open ? t('terminal.hide') : t('terminal.show')} (Ctrl+\`)`} className={ICON_BUTTON}>
            {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronUp className="size-4" aria-hidden />}
          </button>
        </div>
      </div>
      {error ? <p role="alert" className="px-3 pb-1 text-xs text-destructive">{error}</p> : null}
      <div id={`${uid}-body`} hidden={!showBody} className="min-h-0 flex-1 px-2 pb-2">
        <div
          className={cn(
            'grid h-full min-h-0 min-w-0 gap-2',
            layout === 'single' && 'grid-cols-1',
            layout === 'split' && 'grid-cols-1 md:grid-cols-2',
            layout === 'grid' && 'grid-cols-2 grid-rows-2',
          )}
        >
          {/* Every terminal stays mounted, so switching tabs never redraws one from the server. */}
          {list.map(item => (
            <TerminalView key={item.id} id={item.id} title={item.title} hidden={!shown.has(item.id)} attach={router.attach} />
          ))}
        </div>
      </div>
    </section>
  );
}
