'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { ChevronRight, Pin } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { get } from '@/lib/client/api';
import { t } from '@/lib/i18n';
import { terminalStatus } from '@/lib/session-status';
import { recentlyStopped, sessionState, TERMINALS_CHANGED, type ListedSession } from '@/lib/terminal-session';
import { setPreference, usePreference } from './preferences';

/*
 * Terminal sessions in the sidebar. Running ones are listed under their task in the
 * project tree (see project-tree.tsx), so each appears in one place only; ones that are no
 * longer running sit apart under a collapsed "Recently stopped", because they keep their
 * output and their slot until closed.
 *
 * Names and states only, from GET /api/terminals; no output. No connection of its own: the
 * list reloads on navigation, when a page in this window starts, stops, renames or closes
 * a terminal, and when the window regains focus.
 */

const STOPPED_OPEN_KEY = 'ax-workbench-sessions-stopped';

export const TERMINAL_ROW = 'flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-[0.8125rem] outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring';

export function terminalLink(row: { taskId: string; id?: string }): string {
  return `/terminals?task=${encodeURIComponent(row.taskId)}${row.id ? `&term=${encodeURIComponent(row.id)}` : ''}`;
}

/** Every open terminal of every task, kept fresh as described above; null until loaded. */
export function useTerminalList(): ListedSession[] | null {
  const pathname = usePathname();
  const [rows, setRows] = useState<ListedSession[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const reply = await get<{ terminals: ListedSession[] }>('/api/terminals');
      if (!cancelled && reply.ok) setRows(reply.data.terminals);
    };
    void load();
    const reload = () => void load();
    window.addEventListener(TERMINALS_CHANGED, reload);
    window.addEventListener('focus', reload);
    return () => {
      cancelled = true;
      window.removeEventListener(TERMINALS_CHANGED, reload);
      window.removeEventListener('focus', reload);
    };
  }, [pathname]);
  return rows;
}

/** The terminal the address names, when the Terminal workspace is open. */
export function useCurrentTerminal(): string | null {
  const pathname = usePathname();
  const params = useSearchParams();
  return pathname === '/terminals' ? params.get('term') : null;
}

export function TerminalLink({ row, current, pinned, showTask, className }: { row: ListedSession; current: boolean; pinned: boolean; showTask?: boolean; className?: string }) {
  const state = terminalStatus(sessionState(row, 'open'), row);
  return (
    <Link
      href={terminalLink(row)}
      aria-current={current ? 'true' : undefined}
      // Named in one string: hidden text beside the title would be read with a stray space.
      aria-label={`${row.title}, ${state.label}${pinned ? `, ${t('terminalWorkspace.pinned')}` : ''}${showTask && row.taskTitle ? `, ${row.taskTitle}` : ''}`}
      title={`${row.title} · ${row.taskTitle ?? row.taskId} · ${state.label}`}
      className={cn(TERMINAL_ROW, current ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/85', className)}
    >
      <SessionStatusIndicator status={state} decorative />
      <span className="min-w-0 flex-1 truncate">{row.title}</span>
      {pinned ? <Pin className="size-3 shrink-0 text-muted-foreground" aria-hidden /> : null}
      {showTask ? <span className="ml-auto min-w-0 max-w-[45%] shrink-[3] truncate text-[0.6875rem] text-muted-foreground">{row.taskTitle ?? ''}</span> : null}
    </Link>
  );
}

/** Terminals that are no longer running, newest first, behind one collapsed row. */
export function RecentlyStopped({ rows, pins }: { rows: readonly ListedSession[]; pins: readonly string[] }) {
  const open = usePreference(STOPPED_OPEN_KEY) === 'open';
  const current = useCurrentTerminal();
  const listId = useId();
  const stopped = recentlyStopped(rows);
  if (stopped.length === 0) return null;
  return (
    <section aria-label={t('activeSessions.stopped')} className="mb-4 collapsed:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setPreference(STOPPED_OPEN_KEY, open ? 'closed' : 'open')}
        title={t('activeSessions.slots', { count: rows.length, max: 12 })}
        className="flex h-6 w-full items-center gap-1 rounded-md px-2 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex-1 text-left">{t('activeSessions.stopped')}</span>
        <span className="tabular-nums">{stopped.length}</span>
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
      </button>
      <ul id={listId} hidden={!open} aria-label={t('activeSessions.stoppedList')} className="grid grid-cols-1 gap-0.5">
        {stopped.map(row => (
          <li key={row.id}><TerminalLink row={row} current={current === row.id} pinned={pins.includes(row.id)} showTask /></li>
        ))}
      </ul>
    </section>
  );
}
