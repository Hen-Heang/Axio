'use client';

import { ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@ax-harness/reference/components/ui/popover';
import { StatusIndicator, type StatusTone } from '@/components/page';
import { openSettings } from '@/components/settings/settings-dialog';
import { formatWhen } from '@/lib/format';

export interface ConnectionFacts {
  /** The service's state: connected, disabled (relay idle), unavailable, auth-required, error, not-configured. */
  state: string;
  message: string;
  demo: boolean;
  configured: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  refreshing?: boolean;
}

/** "2 min ago" for the last hour, the clock time today, else the date. */
export function sinceWhen(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const minutes = Math.round((now - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const date = new Date(then);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return `at ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `on ${formatWhen(iso).slice(0, 10)}`;
}

/**
 * One accurate sentence for the connection, never two that contradict each other
 * ("Last synced 13:09" beside "Not connected yet"). The relay is started only by a
 * refresh or a test, so an idle relay with cached data reads as "Synced …", not as a
 * failure; a real failure is never hidden.
 */
export function connectionSummary(facts: ConnectionFacts, now = Date.now()): { tone: StatusTone; text: string } {
  const synced = facts.lastSyncedAt ? `Synced ${sinceWhen(facts.lastSyncedAt, now)}` : null;
  if (facts.refreshing) return { tone: 'running', text: 'Connecting…' };
  if (!facts.configured) return { tone: 'neutral', text: synced ? 'Not connected · Showing cached data' : 'Never connected' };
  if (facts.syncError || facts.state === 'error' || facts.state === 'unavailable') {
    return facts.lastSyncedAt ? { tone: 'warning', text: 'Offline · Showing cached data' } : { tone: 'danger', text: 'Connection failed' };
  }
  if (facts.state === 'auth-required') return { tone: 'warning', text: 'Needs authorization' };
  if (facts.demo) return { tone: 'accent', text: synced ? `Demo data · ${synced}` : 'Demo data' };
  if (facts.state === 'connected') return { tone: 'success', text: synced ? `Connected · ${synced}` : 'Connected' };
  // Relay idle: the last sync is the truth to show.
  return synced ? { tone: 'neutral', text: synced } : { tone: 'neutral', text: 'Never synced' };
}

/** The status, with the technical detail one click away rather than on the page. */
export function ConnectionStatus(facts: ConnectionFacts) {
  const { tone, text } = connectionSummary(facts);
  return (
    <Popover>
      <PopoverTrigger className="inline-flex h-control items-center gap-1 rounded-md px-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted" aria-label={`Connection: ${text}. Show details`}>
        {/* Relative time can differ by a minute between server and browser render. */}
        <StatusIndicator tone={tone}><span suppressHydrationWarning>{text}</span></StatusIndicator>
        <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
      </PopoverTrigger>
      <PopoverContent>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-body-sm">
          <dt className="text-muted-foreground">Source</dt>
          <dd>{facts.demo ? 'Demo data (synthetic)' : facts.configured ? 'WE-ADP · read-only' : 'Not connected'}</dd>
          <dt className="text-muted-foreground">State</dt>
          <dd className="break-words">{facts.message}</dd>
          <dt className="text-muted-foreground">Last sync</dt>
          <dd>{facts.lastSyncedAt ? formatWhen(facts.lastSyncedAt) : 'Never'}</dd>
          {facts.syncError ? (<><dt className="text-muted-foreground">Last error</dt><dd className="break-words text-destructive">{facts.syncError}</dd></>) : null}
        </dl>
        <p className="mt-3 text-meta text-muted-foreground">Axio only reads from WE-ADP and never changes an official status.</p>
        <button type="button" onClick={() => openSettings('connections')} className="mt-2 rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          Connection settings
        </button>
      </PopoverContent>
    </Popover>
  );
}
