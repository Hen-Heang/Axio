'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cn } from '@ax-harness/reference/lib/utils';
import { get } from '@/lib/client/api';
import { t } from '@/lib/i18n';
import { sessionState, STATE_DOT, stateLabel, TERMINALS_CHANGED } from '@/lib/terminal-session';

/*
 * The sidebar's Active sessions: every open terminal, of any task, each a link into the
 * Terminal workspace. Names and states only, from GET /api/terminals; no output. It holds
 * no connection of its own: it reloads on navigation, when a page in this window starts,
 * stops, renames or closes a terminal, and when the window regains focus.
 */

interface Row { id: string; taskId: string; title: string; taskTitle: string | null; status: 'running' | 'exited'; exitCode: number | null; stopped: boolean }

const SHOWN = 6;

export function ActiveSessions() {
  const pathname = usePathname();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const reply = await get<{ terminals: Row[] }>('/api/terminals');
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

  return (
    <div className="mb-4 collapsed:hidden">
      <h2 className="mb-1 px-2 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">{t('activeSessions.heading')}</h2>
      {rows === null ? null : rows.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">{t('activeSessions.none')}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-0.5" aria-label={t('activeSessions.heading')}>
          {rows.slice(0, SHOWN).map(row => {
            const state = sessionState(row, 'open');
            return (
              <li key={row.id}>
                <Link
                  href={`/terminals?task=${encodeURIComponent(row.taskId)}&term=${encodeURIComponent(row.id)}`}
                  title={`${row.title} · ${row.taskTitle ?? row.taskId} · ${stateLabel(state, row)}`}
                  className="flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-[0.8125rem] text-sidebar-foreground/85 outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', STATE_DOT[state])} />
                  <span className="min-w-0 truncate">{row.title}</span>
                  <span className="sr-only">, {stateLabel(state, row)}</span>
                  <span className="ml-auto min-w-0 max-w-[45%] shrink-[3] truncate text-[0.6875rem] text-muted-foreground">{row.taskTitle ?? ''}</span>
                </Link>
              </li>
            );
          })}
          {rows.length > SHOWN ? (
            <li>
              <Link href="/terminals" className="flex h-7 items-center rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring">
                {t('activeSessions.more', { count: rows.length - SHOWN })}
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}
