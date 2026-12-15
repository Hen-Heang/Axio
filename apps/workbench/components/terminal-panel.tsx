'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, SquareTerminal, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { TerminalView } from '@/components/terminal-view';
import { get, preview } from '@/lib/client/api';
import { t } from '@/lib/i18n';

/*
 * The task's terminals, under the conversation: tabs, a new-terminal button, and
 * Single / Split / Grid layouts (up to four, the per-task limit). Terminals belong to
 * the task on the server, so leaving the page or hiding the panel keeps them running;
 * the tab's × stops one. Whether the panel is shown and its layout are per-browser
 * preferences. Ctrl+` shows or hides it.
 */

export const TERMINAL_OPEN_KEY = 'ax-workbench-terminal-open';
export const TERMINAL_LAYOUT_KEY = 'ax-workbench-terminal-layout';

type Layout = 'single' | 'split' | 'grid';
const LAYOUTS: Layout[] = ['single', 'split', 'grid'];

interface TerminalSummary {
  id: string;
  title: string;
  cwd: string;
  status: 'running' | 'exited';
  exitCode: number | null;
}

export function TerminalPanel({ taskId, root }: { taskId: string; root: string }) {
  const uid = useId();
  const open = usePreference(TERMINAL_OPEN_KEY) !== 'closed';
  const storedLayout = usePreference(TERMINAL_LAYOUT_KEY);
  const [list, setList] = useState<TerminalSummary[]>([]);
  // One terminal is always shown on its own, whatever layout was chosen for several.
  const layout: Layout = list.length > 1 && LAYOUTS.includes(storedLayout as Layout) ? storedLayout as Layout : 'single';
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void get<{ terminals: TerminalSummary[] }>(`/api/terminals?taskId=${encodeURIComponent(taskId)}`).then(reply => {
      if (!current || !reply.ok) return;
      setList(reply.data.terminals);
      setActive(reply.data.terminals[0]?.id ?? null);
    });
    return () => { current = false; };
  }, [taskId]);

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
    setBusy(true);
    setError(null);
    if (!open) setOpen(true);
    const reply = await preview<{ terminal: TerminalSummary }>('/api/terminals', { taskId, cols: 100, rows: 24 });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setList(current => [...current, reply.data.terminal]);
    setActive(reply.data.terminal.id);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-terminal="${reply.data.terminal.id}"] textarea`)?.focus());
  }

  async function stop(id: string) {
    setError(null);
    const reply = await preview<null>(`/api/terminals/${id}/close`, {});
    // Gone already counts as closed.
    if (!reply.ok && !/No such terminal/.test(reply.error)) {
      setError(reply.error);
      return;
    }
    const next = list.filter(item => item.id !== id);
    setList(next);
    if (active === id) setActive(next[0]?.id ?? null);
  }

  const markExited = useCallback((id: string, code: number | null) => {
    setList(current => current.map(item => (item.id === id ? { ...item, status: 'exited', exitCode: code } : item)));
  }, []);

  // Which terminals show: the chosen one; it and the next; or all of them.
  const index = Math.max(0, list.findIndex(item => item.id === active));
  const shown = new Set(
    layout === 'grid' ? list.map(item => item.id)
      : layout === 'split' ? [list[index]?.id, list[(index + 1) % Math.max(list.length, 1)]?.id]
      : [list[index]?.id],
  );
  const visible = list.filter(item => shown.has(item.id));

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
            {list.map(item => (
              <li key={item.id} className={cn('inline-flex items-center rounded-md border', item.id === active ? 'bg-muted' : 'bg-background')}>
                <button
                  type="button"
                  aria-pressed={item.id === active}
                  onClick={() => { setActive(item.id); if (!open) setOpen(true); }}
                  title={item.cwd}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-l-md px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span aria-hidden className={cn('size-1.5 rounded-full', item.status === 'running' ? 'bg-success' : 'bg-muted-foreground')} />
                  {item.title}
                  {item.status === 'exited' ? <span className="text-muted-foreground">· {t('terminal.exited')}</span> : null}
                </button>
                <button
                  type="button"
                  onClick={() => void stop(item.id)}
                  aria-label={t('terminal.stop', { title: item.title })}
                  title={t('terminal.stop', { title: item.title })}
                  className="inline-flex size-8 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : <span className="flex-1" />}
        <div className="flex flex-wrap items-center gap-1">
          {list.length > 1 ? (
            <div role="group" aria-label={t('terminal.layout')} className="flex items-center rounded-md border p-0.5">
              {LAYOUTS.map(item => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={(LAYOUTS.includes(storedLayout as Layout) ? storedLayout : 'single') === item}
                  onClick={() => setPreference(TERMINAL_LAYOUT_KEY, item)}
                  className={cn('min-h-7 rounded px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring', (LAYOUTS.includes(storedLayout as Layout) ? storedLayout : 'single') === item ? 'bg-muted font-medium' : 'text-muted-foreground')}
                >
                  {t(`terminal.${item}`)}
                </button>
              ))}
            </div>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={() => void create()} disabled={busy} title={t('terminal.newTitle', { root })}>
            <Plus aria-hidden />
            {t('terminal.new')}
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
              <TerminalView key={item.id} id={item.id} title={item.title} hidden={!shown.has(item.id)} onExit={code => markExited(item.id, code)} />
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t('terminal.note')}</p>
      </div>
    </section>
  );
}
