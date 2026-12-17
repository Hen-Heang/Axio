'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import { ChevronDown, ChevronUp, Columns2, Grid2x2, Maximize2, Plus, Square, SquareTerminal, X, type LucideIcon } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { TerminalView } from '@/components/terminal-view';
import { useTaskTerminals } from '@/components/use-task-terminals';
import { t } from '@/lib/i18n';
import { KeyboardHelp } from '@/components/keyboard-help';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { terminalStatus } from '@/lib/session-status';
import { sessionState, stateLabel } from '@/lib/terminal-session';

/*
 * The task's terminals, under the conversation: tabs, a new-terminal button, and
 * Single / Split / Grid layouts (up to four, the per-task limit). Terminals belong to
 * the task on the server, so leaving the page or hiding the panel keeps them running;
 * the tab's × stops one. Whether the panel is shown and its layout are per-browser
 * preferences. Ctrl+` shows or hides it. The same terminals open full size in the
 * Terminal workspace (/terminals), which shares the stream logic in use-task-terminals.
 */

export const TERMINAL_OPEN_KEY = 'ax-workbench-terminal-open';
export const TERMINAL_LAYOUT_KEY = 'ax-workbench-terminal-layout';

type Layout = 'single' | 'split' | 'grid';
const LAYOUTS: Layout[] = ['single', 'split', 'grid'];
/** The same icons the Terminal workspace uses for the same layouts. */
const LAYOUT_ICON: Record<Layout, LucideIcon> = { single: Square, split: Columns2, grid: Grid2x2 };

export function TerminalPanel({ taskId, root }: { taskId: string; root: string }) {
  const uid = useId();
  const open = usePreference(TERMINAL_OPEN_KEY) !== 'closed';
  const storedLayout = usePreference(TERMINAL_LAYOUT_KEY);
  const { list, connection, starting, error, router, create: start, close } = useTaskTerminals(taskId);
  // One terminal is always shown on its own, whatever layout was chosen for several.
  const layout: Layout = list.length > 1 && LAYOUTS.includes(storedLayout as Layout) ? storedLayout as Layout : 'single';
  const [chosen, setActive] = useState<string | null>(null);
  // The chosen terminal, or the first one once the chosen one has closed.
  const active = list.some(item => item.id === chosen) ? chosen : list[0]?.id ?? null;

  const setOpen = useCallback((next: boolean) => setPreference(TERMINAL_OPEN_KEY, next ? 'open' : 'closed'), []);

  // Ctrl+` from anywhere on the task page, as in most editors.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.code !== 'Backquote' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(!open);
      if (!open) window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-terminal="${active}"] textarea`)?.focus());
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, active, setOpen]);

  async function create() {
    if (!open) setOpen(true);
    const id = await start();
    if (!id) return;
    setActive(id);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-terminal="${id}"] textarea`)?.focus());
  }

  // Which terminals show: the chosen one; it and the next; or all of them.
  const index = Math.max(0, list.findIndex(item => item.id === active));
  const shown = new Set(
    layout === 'grid' ? list.map(item => item.id)
      : layout === 'split' ? [list[index]?.id, list[(index + 1) % Math.max(list.length, 1)]?.id]
      : [list[index]?.id],
  );

  return (
    <section aria-labelledby={`${uid}-heading`} className="col-span-full grid min-w-0 gap-2 rounded-lg border p-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 id={`${uid}-heading`} className="flex items-center gap-1.5 text-sm font-semibold">
          <SquareTerminal className="size-4" aria-hidden />
          {t('terminal.heading')}
        </h2>
        {list.length > 0 ? (
          // A list of buttons rather than tabs: each terminal has its own stop button
          // beside it, and Split and Grid show several at once.
          <ul aria-label={t('terminal.tabs')} className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {list.map(item => {
              const state = sessionState(item, connection);
              return (
                <li key={item.id} className={cn('inline-flex items-center rounded-md border', item.id === active ? 'bg-muted' : 'bg-background')}>
                  <button
                    type="button"
                    aria-pressed={item.id === active}
                    onClick={() => { setActive(item.id); if (!open) setOpen(true); }}
                    title={item.cwd}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-l-md px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    className="inline-flex size-8 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <span className="flex-1" />}
        <div className="flex flex-wrap items-center gap-1">
          {list.length > 1 ? (
            <div role="group" aria-label={t('terminal.layout')} className="flex items-center rounded-md border p-0.5">
              {LAYOUTS.map(item => {
                const Icon = LAYOUT_ICON[item];
                const label = t(`terminal.${item}`);
                const pressed = (LAYOUTS.includes(storedLayout as Layout) ? storedLayout : 'single') === item;
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={pressed}
                    aria-label={label}
                    title={label}
                    onClick={() => setPreference(TERMINAL_LAYOUT_KEY, item)}
                    className={cn('inline-grid size-7 place-items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring', pressed ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
                  >
                    <Icon className="size-3.5" aria-hidden />
                  </button>
                );
              })}
            </div>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={() => void create()} disabled={starting > 0} title={t('terminal.newTitle', { root })}>
            <Plus aria-hidden />
            {t('terminal.new')}
          </Button>
          <Button asChild variant="ghost" size="icon" title={t('terminal.openWorkspace')}>
            <Link href={`/terminals?task=${encodeURIComponent(taskId)}`} aria-label={t('terminal.openWorkspace')}>
              <Maximize2 aria-hidden />
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={`${uid}-body`}
            aria-label={open ? t('terminal.hide') : t('terminal.show')}
            title={`${open ? t('terminal.hide') : t('terminal.show')} (Ctrl+\`)`}
            aria-keyshortcuts="Control+`"
          >
            {open ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
          </Button>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div id={`${uid}-body`} hidden={!open} className="grid min-w-0 gap-2">
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('terminal.empty', { root })}</p>
        ) : (
          <div
            className={cn(
              'grid min-w-0 gap-2',
              layout === 'single' && 'h-80 grid-cols-1',
              layout === 'split' && 'h-80 grid-cols-1 md:grid-cols-2',
              layout === 'grid' && 'grid-cols-1 md:h-[34rem] md:grid-cols-2 md:grid-rows-2 [&>*]:h-64 md:[&>*]:h-auto',
            )}
          >
            {/* Every terminal stays mounted, so switching tabs never redraws one from the server. */}
            {list.map(item => (
              <TerminalView key={item.id} id={item.id} title={item.title} hidden={!shown.has(item.id)} attach={router.attach} />
            ))}
          </div>
        )}
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1">{t('terminal.note')}</span>
          <KeyboardHelp shortcuts={[
            { keys: 'Ctrl+`', action: t('terminal.keyToggle') },
            { keys: 'Alt+1–3', action: t('terminal.keyViews') },
            { keys: '×', action: t('terminal.keyClose') },
            { keys: '…', action: t('terminal.keyOther') },
          ]} />
        </div>
      </div>
    </section>
  );
}
