'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, Columns2, Maximize2, Minimize2, Pin, PinOff, Plus, SquareTerminal, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@ax-harness/reference/components/ui/dropdown-menu';
import { cn } from '@ax-harness/reference/lib/utils';
import { IconButton, MoreMenu } from '@/components/icon-button';
import { clearPreference, setPreference, usePreference } from '@/components/shell/preferences';
import { useMode } from '@/components/shell/mode-switch';
import { TerminalView } from '@/components/terminal-view';
import { FOCUS_TERMINAL, useTaskTerminals } from '@/components/use-task-terminals';
import { closeDock, openDock, TERMINAL_PIN_KEY, useView } from '@/components/workspace-views';
import { goToView } from '@/lib/client/workspace-view';
import { t } from '@/lib/i18n';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { terminalStatus } from '@/lib/session-status';
import { sessionState, stateLabel } from '@/lib/terminal-session';

/*
 * The task's terminals: tabs, New terminal, Split, Maximize and More. The workspace
 * places this one panel either as the Terminal view or as the bottom panel under the
 * conversation, so it is mounted once and a terminal is never started or redrawn
 * because the view changed. Terminals belong to the task on the server, so leaving the
 * page keeps them running; the tab's × stops one. Up to four per task. The same
 * terminals open in the Terminal workspace (/terminals), which shares the stream logic
 * in use-task-terminals.
 */

export const TERMINAL_LAYOUT_KEY = 'ax-workbench-terminal-layout';

type Layout = 'single' | 'split' | 'grid';
const LAYOUTS: Layout[] = ['single', 'split', 'grid'];

export function TerminalPanel({ taskId, root, branch = null }: { taskId: string; root: string; branch?: string | null | undefined }) {
  const uid = useId();
  const view = useView();
  const storedLayout = usePreference(TERMINAL_LAYOUT_KEY);
  const { list, connection, starting, error, router, create: start, close } = useTaskTerminals(taskId);
  const chosenLayout: Layout = LAYOUTS.includes(storedLayout as Layout) ? storedLayout as Layout : 'single';
  const layout: Layout = list.length > 1 ? chosenLayout : 'single';
  // The terminal last chosen for this task, kept in this browser, so returning to the task
  // (or reloading) shows the same one. Choosing never starts or stops anything.
  const activeKey = `axio-terminal-active:${taskId}`;
  const remembered = usePreference(activeKey);
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? remembered;
  const setActive = (id: string) => { setPicked(id); setPreference(activeKey, id); };
  const active = list.some(item => item.id === chosen) ? chosen : list[0]?.id ?? null;
  const activeItem = list.find(item => item.id === active) ?? null;
  const full = view === 'terminal';
  // Pin and Collapse are Personal controls; Work keeps its panel exactly as it was.
  const personal = useMode() === 'personal';
  const pinned = usePreference(TERMINAL_PIN_KEY) === 'pinned';

  // Build with Claude Code (in the conversation) opened a terminal of this task: show it
  // and put the cursor in it, once the stream has listed it.
  const [focusing, setFocusing] = useState<string | null>(null);
  const focused = useRef<string | null>(null);
  useEffect(() => {
    function onFocus(event: Event) {
      const detail = (event as CustomEvent<{ taskId?: unknown; id?: unknown }>).detail;
      if (detail?.taskId !== taskId || typeof detail.id !== 'string') return;
      if (view !== 'terminal') openDock('auto');
      setPicked(detail.id);
      setPreference(activeKey, detail.id);
      focused.current = null;
      setFocusing(detail.id);
    }
    window.addEventListener(FOCUS_TERMINAL, onFocus);
    return () => window.removeEventListener(FOCUS_TERMINAL, onFocus);
  }, [taskId, view, activeKey]);
  useEffect(() => {
    if (!focusing || focused.current === focusing || !list.some(item => item.id === focusing)) return;
    focused.current = focusing;
    // The screen mounts its terminal a moment after it is listed: try for up to two seconds.
    const id = focusing;
    const until = Date.now() + 2000;
    // Not cancelled when the list changes again: the attempt ends on its own.
    const attempt = () => {
      const input = document.querySelector<HTMLElement>(`[data-terminal="${id}"] textarea`);
      input?.focus();
      if ((input && document.activeElement === input) || Date.now() > until || focused.current !== id) return;
      window.requestAnimationFrame(attempt);
    };
    window.requestAnimationFrame(attempt);
  }, [focusing, list]);

  async function create() {
    // Asked for from the conversation, the new terminal shows in the bottom panel.
    if (view === 'agent') openDock('user');
    const id = await start();
    if (!id) return;
    setActive(id);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-terminal="${id}"] textarea`)?.focus());
  }

  const index = Math.max(0, list.findIndex(item => item.id === active));
  const shown = new Set(
    layout === 'grid' ? list.map(item => item.id)
      : layout === 'split' ? [list[index]?.id, list[(index + 1) % Math.max(list.length, 1)]?.id]
      : [list[index]?.id],
  );
  const state = activeItem ? sessionState(activeItem, connection) : null;

  return (
    <section aria-labelledby={`${uid}-heading`} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2 lg:px-3">
        <h2 id={`${uid}-heading`} className="sr-only">{t('terminal.heading')}</h2>
        <SquareTerminal className="mx-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
        {list.length > 0 ? (
          <ul aria-label={t('terminal.tabs')} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
            {list.map(item => {
              const itemState = sessionState(item, connection);
              const current = item.id === active;
              return (
                <li key={item.id} className={cn('inline-flex shrink-0 items-center rounded-md', current ? 'bg-surface-selected text-foreground' : 'text-muted-foreground hover:bg-muted')}>
                  <button
                    type="button"
                    aria-pressed={current}
                    onClick={() => setActive(item.id)}
                    title={item.kind === 'build' ? `Your own Claude Code in ${item.cwd}. It asks before each edit and command; Axio types nothing into it.` : item.cwd}
                    className="inline-flex h-7 items-center gap-1.5 rounded-l-md pr-1 pl-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <SessionStatusIndicator status={terminalStatus(itemState)} decorative />
                    {item.title}
                    {itemState !== 'running' ? <span className="text-muted-foreground">· {stateLabel(itemState, item)}</span> : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => void close(item.id)}
                    aria-label={t('terminal.stop', { title: item.title })}
                    title={t('terminal.stop', { title: item.title })}
                    className="inline-grid size-7 place-items-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <span className="flex-1 text-[13px] text-muted-foreground">{t('terminal.heading')}</span>}
        {/* With no terminal open, the empty state holds the one New terminal action. */}
        {list.length > 0 ? (
          <IconButton label={t('terminal.new')} compact onClick={() => void create()} disabled={starting > 0 || list.length >= 4}>
            <Plus aria-hidden />
          </IconButton>
        ) : null}
        {list.length > 1 ? (
          <IconButton
            label={t('terminal.split')}
            compact
            aria-pressed={layout === 'split'}
            onClick={() => setPreference(TERMINAL_LAYOUT_KEY, layout === 'split' ? 'single' : 'split')}
            className={cn(layout === 'split' && 'bg-surface-selected text-foreground')}
          >
            <Columns2 aria-hidden />
          </IconButton>
        ) : null}
        {full ? (
          <IconButton label="Show under the conversation" compact onClick={() => { openDock('user'); goToView('agent'); }}>
            <Minimize2 aria-hidden />
          </IconButton>
        ) : (
          <>
            {personal ? (
            <IconButton
              label={pinned ? 'Unpin the terminal panel' : 'Pin the terminal panel open'}
              compact
              aria-pressed={pinned}
              onClick={() => (pinned ? clearPreference(TERMINAL_PIN_KEY) : setPreference(TERMINAL_PIN_KEY, 'pinned'))}
              className={cn(pinned && 'bg-surface-selected text-foreground')}
            >
              {pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
            </IconButton>
            ) : null}
            <IconButton label="Maximize terminal" compact onClick={() => goToView('terminal')}>
              <Maximize2 aria-hidden />
            </IconButton>
          </>
        )}
        <MoreMenu label="More terminal actions" compact>
          {list.length > 1 ? (
            <>
              <DropdownMenuLabel>{t('terminal.layout')}</DropdownMenuLabel>
              {LAYOUTS.map(item => (
                <DropdownMenuItem key={item} role="menuitemradio" aria-checked={layout === item} onSelect={() => setPreference(TERMINAL_LAYOUT_KEY, item)}>
                  <Check className={cn('size-4', layout === item ? 'opacity-100' : 'opacity-0')} aria-hidden />
                  {t(`terminal.${item}`)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem asChild>
            <Link href={`/terminals?task=${encodeURIComponent(taskId)}`}>{t('terminal.openWorkspace')}</Link>
          </DropdownMenuItem>
          {!full ? (
            <DropdownMenuItem onSelect={closeDock}>{t('terminal.hide')}</DropdownMenuItem>
          ) : null}
        </MoreMenu>
      </div>
      {error ? <p role="alert" className="shrink-0 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      <div className="flex min-h-0 flex-1 flex-col p-2">
        {list.length === 0 ? (
          <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center">
            <p className="max-w-md text-sm text-muted-foreground">{t('terminal.empty', { root })}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void create()} disabled={starting > 0} title={t('terminal.newTitle', { root })}>
              <Plus aria-hidden />
              {t('terminal.new')}
            </Button>
          </div>
        ) : (
          <div
            className={cn(
              'grid min-h-0 min-w-0 flex-1 gap-2',
              layout === 'single' && 'grid-cols-1',
              layout === 'split' && 'grid-cols-1 md:grid-cols-2',
              layout === 'grid' && 'grid-cols-1 md:grid-cols-2 md:grid-rows-2',
            )}
          >
            {/* Every terminal stays mounted, so switching tabs never redraws one from the server. */}
            {list.map(item => (
              <TerminalView key={item.id} id={item.id} title={item.title} hidden={!shown.has(item.id)} attach={router.attach} />
            ))}
          </div>
        )}
      </div>
      {/* Where the active terminal runs, what it is and whether it runs. */}
      <p className="flex h-7 shrink-0 items-center gap-1.5 truncate border-t px-3 text-xs text-muted-foreground" title={t('terminal.note')}>
        <span className="truncate font-mono">{activeItem?.cwd ?? root}</span>
        {branch ? <span className="shrink-0">· {branch}</span> : null}
        {activeItem && state ? <span className="shrink-0">· {state === 'running' ? 'Running' : stateLabel(state, activeItem)}</span> : null}
      </p>
    </section>
  );
}
