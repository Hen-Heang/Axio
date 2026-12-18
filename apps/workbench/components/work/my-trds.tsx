'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Download, Folder, FolderCheck, FolderSearch, FolderX, RefreshCw, Search, Settings2 } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { DropdownMenuItem } from '@ax-harness/reference/components/ui/dropdown-menu';
import { cn } from '@ax-harness/reference/lib/utils';
import { send } from '@/lib/client/api';
import { FILTERS, LOCAL_ACTIVITY_LABEL, listState, matchesFilter, matchesSearch, reviewAttention, reviewOverlap, sortRows, OFFICIAL_STATUS, REPOSITORY_STATE_LABEL, type FilterId, type SortId, type TrdRow } from '@/lib/work/view';
import { REVIEW_STATE_LABEL } from '@/lib/work/review-state';
import { openSettings } from '@/components/settings/settings-dialog';
import { EmptyState, ErrorState, PageBody, PageHeader, StatusIndicator, Toolbar, type StatusTone } from '@/components/page';
import { IconButton, MoreMenu } from '@/components/icon-button';
import { ConnectionStatus } from './connection-status';
import { ImportTrdDialog } from './import-trd-dialog';
import { TrdPreview } from './trd-preview';

export interface MyTrdsProps {
  rows: TrdRow[];
  state: string;
  message: string;
  demo: boolean;
  configured: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  unreadable?: number;
}

/** WE-ADP's status as a quiet dot and word; the Korean name stays beside the code. */
function OfficialStatus({ status }: { status: string | null }) {
  const upper = status?.toUpperCase() ?? '';
  // In progress is the one state that stands out; waiting and completed stay quiet.
  const tone: StatusTone = upper === 'RUNNING' ? 'accent' : 'neutral';
  const korean = OFFICIAL_STATUS[upper];
  return (
    <StatusIndicator tone={tone} title="Official status in WE-ADP. Axio never changes it.">
      {status ?? 'Unknown'}{korean ? <span className="text-muted-foreground">{korean}</span> : null}
    </StatusIndicator>
  );
}

/** Review attention, when there is any: the review's own state, never the official status. */
function ReviewNote({ row }: { row: TrdRow }) {
  if (!reviewAttention(row)) return null;
  const label = row.review === 'failed' || row.review === 'pending' || row.review === 'unknown' ? REVIEW_STATE_LABEL[row.review] : `Revision ${row.revisionRound}`;
  // Amber only when it waits on the person; a review waiting on WE-ADP stays quiet.
  return <span title={row.reviewReason} className={cn('text-meta', row.review === 'failed' ? 'text-destructive' : row.review === 'pending' ? 'text-muted-foreground' : 'text-warning')}>{label}</span>;
}

/** Axio's own progress; untouched TRDs show a dash rather than a row of 0/N. */
/** Why a filter's count can also appear under another. Active and Completed never overlap. */
const FILTER_OVERLAP: Partial<Record<FilterId, string>> = {
  repository: 'Needs repository lists open TRDs that are also counted under Active.',
  all: 'All counts each TRD once. Review and Needs repository overlap the other filters.',
};

/** Review is about the review, not WE-ADP's status: say how many of its TRDs are open and how many completed. */
function reviewOverlapText(rows: readonly TrdRow[]): string {
  const { active, done } = reviewOverlap(rows);
  return `Review overlaps Active and Completed: ${active} active, ${done} completed in WE-ADP. A TRD is listed here while its review needs attention, whatever its official status.`;
}

function LocalProgress({ row }: { row: TrdRow }) {
  if (row.archived) return <StatusIndicator tone="neutral">Archived locally</StatusIndicator>;
  // Completed in WE-ADP but not every criterion has local evidence: the two sources disagree, and both are shown.
  if (row.status?.toUpperCase() === 'DONE' && row.local !== 'verified' && row.local !== 'not-started') {
    return (
      <StatusIndicator tone="warning">
        <span title="Completed in WE-ADP. Local verification evidence is incomplete.">Evidence incomplete</span>
        {row.total > 0 ? <span className="text-muted-foreground tabular-nums">{row.verified}/{row.total}</span> : null}
      </StatusIndicator>
    );
  }
  if (row.local === 'not-started') {
    return <span className="text-muted-foreground" title={LOCAL_ACTIVITY_LABEL['not-started']}>—<span className="sr-only">{LOCAL_ACTIVITY_LABEL['not-started']}</span></span>;
  }
  const tone: StatusTone = row.local === 'verified' ? 'success' : row.local === 'needs-verification' ? 'warning' : 'accent';
  const detail = row.total > 0 ? `${row.verified}/${row.total}` : null;
  return (
    <span className="grid gap-1">
      <StatusIndicator tone={tone}>{LOCAL_ACTIVITY_LABEL[row.local]}{detail ? <span className="text-muted-foreground tabular-nums">{detail}</span> : null}</StatusIndicator>
      {row.total > 0 ? (
        <span className="h-1 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span className={cn('block h-full rounded-full', row.local === 'verified' ? 'bg-success' : 'bg-primary/70')} style={{ width: `${Math.round((row.verified / row.total) * 100)}%` }} />
        </span>
      ) : null}
    </span>
  );
}

/** No open TRDs: one calm block, with review items, a refresh and recent work in reach. */
function CaughtUp({ review, refreshing, configured, onReview, onRefresh, onRecent }: {
  review: { active: number; done: number };
  refreshing: boolean;
  configured: boolean;
  onReview: () => void;
  onRefresh: () => void;
  onRecent: (() => void) | null;
}) {
  const waiting = review.active + review.done;
  return (
    <section aria-labelledby="caught-up" className="grid gap-2 rounded-md border px-4 py-3" data-testid="caught-up">
      <h2 id="caught-up" className="text-sm font-semibold">You’re all caught up</h2>
      <p className="text-sm text-muted-foreground">
        No active TRDs assigned.
        {waiting ? ` ${waiting} TRD${waiting === 1 ? '' : 's'} still ${waiting === 1 ? 'has' : 'have'} review items${review.done ? ` (${review.done} completed in WE-ADP)` : ''}.` : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        {waiting ? <Button type="button" size="sm" onClick={onReview}>View review items</Button> : null}
        {configured ? <Button type="button" size="sm" variant="outline" onClick={onRefresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh TRDs'}</Button> : null}
        {onRecent ? <Button type="button" size="sm" variant="outline" onClick={onRecent}>Recent work</Button> : null}
      </div>
    </section>
  );
}

/** The repository as a small folder icon and a word; the full path is in the tooltip. */
function RepositoryMark({ row }: { row: TrdRow }) {
  const repository = row.repository;
  if (!repository) return null;
  const Icon = repository.state === 'connected' ? FolderCheck : repository.state === 'suggested' ? FolderSearch : repository.state === 'missing' ? FolderX : Folder;
  const label = REPOSITORY_STATE_LABEL[repository.state];
  const name = repository.name ? `${repository.name}${repository.module ? ` / ${repository.module}` : ''}` : null;
  const title = [`Repository: ${label}`, name, repository.root].filter(Boolean).join('\n');
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1 text-meta', repository.state === 'connected' ? 'text-muted-foreground' : repository.state === 'missing' ? 'text-destructive' : 'text-warning')} title={title} data-repository-state={repository.state}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{repository.state === 'connected' && name ? name : repository.state === 'suggested' && name ? `${label}: ${name}` : label}</span>
    </span>
  );
}

const RECENT_COMPLETED = 5;
/** Refresh in the background when entering Work mode, at most this often. */
const BACKGROUND_REFRESH_MS = 15 * 60 * 1000;
const BACKGROUND_KEY = 'axio-work-background-refresh';
/** The search, filter and sort, kept for this browser tab so returning to My TRDs keeps them. */
const VIEW_KEY = 'axio-my-trds-view';
/** At most this many TRDs in Continue working. */
const CONTINUE_LIMIT = 3;

/** Up and Down move between TRD titles, like a list. */
function moveFocus(event: KeyboardEvent<HTMLTableSectionElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('a[data-trd-title]')];
  const index = links.indexOf(document.activeElement as HTMLAnchorElement);
  if (index < 0) return;
  event.preventDefault();
  links[Math.max(0, Math.min(links.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
}

/**
 * My TRDs: Work mode's Home. One header (name, connection, refresh, more), one toolbar
 * (search, views, sort), one table that uses the window's width. The official status
 * is WE-ADP's; local progress is Axio's own record. Nothing is fetched until Refresh.
 */
export function MyTrds({ rows, state, message, demo, configured, lastSyncedAt, syncError, unreadable = 0 }: MyTrdsProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  // Open work first. With none, the page says so and shows the latest completed TRDs.
  const hasActive = rows.some(row => matchesFilter(row, 'active'));
  // Until the person picks a filter, it follows the list: open work when there is any.
  const [chosenFilter, setFilter] = useState<FilterId | null>(null);
  const filter: FilterId = chosenFilter ?? (hasActive ? 'active' : 'done');
  const [showAllCompleted, setShowAllCompleted] = useState(false);
  const [sort, setSort] = useState<SortId>('updated');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const previewRow = preview ? rows.find(row => row.key === preview) ?? null : null;

  // Restore the last search, filter and sort of this tab once, after the first paint.
  const restored = useRef(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      restored.current = true;
      try {
        const saved = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null') as { query?: string; filter?: FilterId; sort?: SortId } | null;
        if (!saved) return;
        if (typeof saved.query === 'string') setQuery(saved.query);
        if (saved.filter && FILTERS.some(entry => entry.id === saved.filter)) setFilter(saved.filter);
        if (saved.sort) setSort(saved.sort);
      } catch { /* unreadable: keep the defaults */ }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    try { sessionStorage.setItem(VIEW_KEY, JSON.stringify({ query, filter: chosenFilter ?? undefined, sort })); } catch { /* storage blocked */ }
  }, [query, chosenFilter, sort]);

  // Open TRDs that already have a workspace, most recently updated first.
  const continuing = useMemo(() => sortRows(rows.filter(row => row.workspace && !row.missing && !row.archived && row.status?.toUpperCase() !== 'DONE'), 'updated').slice(0, CONTINUE_LIMIT), [rows]);

  /** Space on a focused title opens a quick look; Enter follows the link as usual. */
  function onRowKey(event: KeyboardEvent<HTMLTableSectionElement>) {
    const target = event.target as HTMLElement;
    const key = target.closest<HTMLElement>('[data-row-key]')?.dataset['rowKey'];
    if (event.key === ' ' && key && target.matches('a[data-trd-title]')) {
      event.preventDefault();
      returnFocus.current = target;
      setPreview(key);
      return;
    }
    moveFocus(event);
  }

  const matching = useMemo(() => sortRows(rows.filter(row => matchesFilter(row, filter) && matchesSearch(row, query)), sort), [rows, filter, query, sort]);
  // Only the recent completed TRDs until asked, so history does not fill the first screen.
  const trimmed = filter === 'done' && !hasActive && !showAllCompleted && !query.trim() && matching.length > RECENT_COMPLETED;
  const shown = trimmed ? matching.slice(0, RECENT_COMPLETED) : matching;
  const list = listState({ rows: rows.length, shown: shown.length, filter, query, active: rows.filter(row => matchesFilter(row, 'active')).length, connection: state, syncError, refreshing, synced: !!lastSyncedAt });
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(entry => [entry.id, rows.filter(row => matchesFilter(row, entry.id)).length])), [rows]);

  async function refresh() {
    setRefreshing(true);
    setError(null);
    const reply = await send<{ count: number }>('POST', '/api/work/trds', {});
    setRefreshing(false);
    if (!reply.ok) setError(reply.error);
    router.refresh();
  }

  function startImport() {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setImporting(true);
  }

  // Entering Work mode shows what Axio has at once, then refreshes the list once in the
  // background when it is older than 15 minutes. One bounded, read-only request; no polling.
  const autoRefreshed = useRef(false);
  useEffect(() => {
    if (autoRefreshed.current || !configured || state === 'not-configured') return;
    const last = Math.max(lastSyncedAt ? Date.parse(lastSyncedAt) : 0, Number(sessionStorage.getItem(BACKGROUND_KEY) ?? 0));
    if (Date.now() - last < BACKGROUND_REFRESH_MS) return;
    const timer = window.setTimeout(() => {
      if (autoRefreshed.current) return;
      autoRefreshed.current = true;
      sessionStorage.setItem(BACKGROUND_KEY, String(Date.now()));
      void refresh();
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, state, lastSyncedAt]);

  const importDialog = <ImportTrdDialog open={importing} onClose={() => { setImporting(false); returnFocus.current?.focus(); }} />;
  const facts = { state, message, demo, configured, lastSyncedAt, syncError, refreshing };

  const actions = (
    <>
      <ConnectionStatus {...facts} />
      {configured ? (
        <IconButton label={refreshing ? 'Refreshing TRDs…' : 'Refresh TRDs'} onClick={refresh} disabled={refreshing} aria-busy={refreshing}>
          <RefreshCw className={cn(refreshing && 'motion-safe:animate-spin')} aria-hidden />
        </IconButton>
      ) : null}
      <MoreMenu label="More TRD actions">
        <DropdownMenuItem onSelect={startImport}><Download aria-hidden />Import a TRD manually…</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings('connections')}><Settings2 aria-hidden />Connection settings</DropdownMenuItem>
      </MoreMenu>
    </>
  );

  if (!configured && rows.length === 0) {
    return (
      <>
        <PageHeader title current="My TRDs" actions={actions} />
        <PageBody width="reading">
          <EmptyState
            title="Connect WE-ADP to load your assigned TRDs."
            action={<>
              <Button type="button" onClick={() => openSettings('connections')}>Connect WE-ADP</Button>
              <Button type="button" variant="outline" onClick={startImport}>Import manually</Button>
            </>}
          >
            Axio reads TRDs through the WE-ADP MCP server, read-only. Until then you can import a TRD by hand.
          </EmptyState>
          {importDialog}
        </PageBody>
      </>
    );
  }

  return (
    <>
      <PageHeader title current="My TRDs" actions={actions} />
      <PageBody width="full" className="grid grid-cols-1 content-start gap-4">
        {unreadable ? <ErrorState>{unreadable} stored TRD record{unreadable === 1 ? ' is' : 's are'} unreadable and not listed.</ErrorState> : null}
        {error || syncError ? <ErrorState action={configured ? <Button type="button" size="sm" variant="outline" onClick={refresh} disabled={refreshing}>Retry</Button> : null}>{error ?? syncError}</ErrorState> : null}

        {continuing.length && !query.trim() ? (
          <section aria-labelledby="continue-working" className="grid gap-1.5" data-testid="continue-working">
            <h2 id="continue-working" className="text-[0.6875rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">Continue working</h2>
            <ul className="grid gap-1">
              {continuing.map(row => (
                <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50">
                  <span className="grid min-w-0 gap-0.5">
                    <span className="flex min-w-0 items-baseline gap-2"><span className="shrink-0 font-mono text-meta text-muted-foreground">{row.externalId}</span><span className="text-read truncate leading-normal font-medium" title={row.title}>{row.title}</span></span>
                    <span className="truncate text-meta text-muted-foreground">
                      {[row.localProject, row.total ? `${row.verified}/${row.total} verified` : null, row.dueDate ? `Due ${row.dueDate}` : null].filter(Boolean).join(' · ')}
                      {row.next ? <> · Next: <span className="text-foreground">{row.next.label}</span></> : null}
                    </span>
                  </span>
                  <Link href={`/tasks/${row.workspace}`} className="inline-flex h-control-compact items-center rounded-md border px-3 text-body-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Continue ${row.externalId}`}>Continue</Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <Toolbar>
          <label className="relative min-w-56 flex-1 sm:max-w-md">
            <span className="sr-only">Search TRDs</span>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search TRDs, documents, projects…"
              className="h-input w-full rounded-md border border-input bg-background pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          </label>
          <div role="group" aria-label="Filter by status" className="flex rounded-md bg-muted/60 p-0.5">
            {FILTERS.map(entry => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={filter === entry.id}
                title={entry.hint}
                onClick={() => setFilter(entry.id)}
                className={cn('flex h-control-compact items-center gap-1.5 rounded-[5px] px-3 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring', filter === entry.id ? 'bg-background font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
              >
                {entry.label}
                {/* A count only when there is something to count. */}
                {counts[entry.id] ? <span className="text-meta text-muted-foreground tabular-nums">{counts[entry.id]}</span> : null}
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-2 text-body-sm text-muted-foreground">
            Sort
            <select value={sort} onChange={event => setSort(event.target.value as SortId)} className="h-control rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <option value="updated">Recently updated</option>
              <option value="due">Due date</option>
              <option value="id">TRD number</option>
            </select>
          </label>
        </Toolbar>
        {/* The filters are views, not buckets: say so where a count also appears in another. */}
        {filter === 'review' || FILTER_OVERLAP[filter] ? <p className="-mt-2 text-meta text-muted-foreground" data-testid="filter-overlap">{filter === 'review' ? reviewOverlapText(rows) : FILTER_OVERLAP[filter]}</p> : null}

        {/* Nothing open: say so plainly, with the review items and recent work one click away. */}
        {list === 'caught-up' || (!hasActive && rows.length > 0 && chosenFilter === null && !query.trim()) ? (
          <CaughtUp
            review={reviewOverlap(rows)}
            refreshing={refreshing}
            configured={configured}
            onReview={() => setFilter('review')}
            onRefresh={refresh}
            onRecent={filter === 'done' ? null : () => setFilter('done')}
          />
        ) : null}
        {!hasActive && rows.length > 0 && filter === 'done' && chosenFilter === null && !query.trim() ? (
          <h2 className="text-[0.6875rem] font-medium tracking-[0.06em] text-muted-foreground uppercase">{trimmed ? 'Recent work' : 'Completed work'}</h2>
        ) : null}

        {list === 'loading' ? (
          <EmptyState title="Loading your TRDs…">Reading your assigned TRDs from {demo ? 'the Demo source' : 'WE-ADP'}, read-only.</EmptyState>
        ) : list === 'auth-required' ? (
          <EmptyState title="WE-ADP needs you to sign in again." action={<Button type="button" variant="outline" onClick={() => openSettings('connections')}>Connection settings</Button>}>{message || 'The connection asks for authorization. Nothing is shown until it is restored.'}</EmptyState>
        ) : list === 'unreachable' ? (
          <EmptyState title="WE-ADP cannot be reached." action={<Button type="button" variant="outline" onClick={refresh} disabled={refreshing}>Try again</Button>}>{message || 'You may be offline, or the company network is not available. Axio shows what it has saved.'}</EmptyState>
        ) : list === 'failed' ? (
          <EmptyState title="Your TRDs could not be loaded." action={<Button type="button" variant="outline" onClick={refresh} disabled={refreshing}>Try again</Button>}>The connection to WE-ADP failed. The details are in the connection status above.</EmptyState>
        ) : list === 'not-configured' || list === 'empty' ? (
          <EmptyState title={lastSyncedAt ? 'No assigned TRDs.' : 'Nothing loaded yet.'}>{lastSyncedAt ? 'WE-ADP lists nothing assigned to you.' : 'Refresh to load your assigned TRDs.'}</EmptyState>
        ) : list === 'caught-up' ? null : list === 'no-match' ? (
          <div className="grid justify-items-start gap-2 px-1 py-4 text-sm" data-testid="no-match">
            <p className="text-muted-foreground">{query.trim() ? <>No TRD matches “{query.trim()}”{filter === 'all' ? '' : ` in ${FILTERS.find(entry => entry.id === filter)?.label}`}.</> : `No TRD in ${FILTERS.find(entry => entry.id === filter)?.label}.`}</p>
            <span className="flex gap-2">
              {query.trim() ? <Button type="button" size="sm" variant="outline" onClick={() => setQuery('')}>Clear search</Button> : null}
              {filter !== 'all' ? <Button type="button" size="sm" variant="outline" onClick={() => setFilter('all')}>Show all TRDs</Button> : null}
            </span>
          </div>
        ) : (
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">Assigned TRDs</caption>
            <thead className="border-b text-left text-[0.6875rem] tracking-[0.06em] text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="w-34 py-2 pr-3 pl-2 font-medium">TRD</th>
                <th scope="col" className="py-2 pr-3 font-medium">Title</th>
                <th scope="col" className="hidden w-52 py-2 pr-3 font-medium xl:table-cell">Project / repository</th>
                <th scope="col" className="w-36 py-2 pr-3 font-medium">Official status</th>
                <th scope="col" className="hidden w-28 py-2 pr-3 font-medium 2xl:table-cell">Due</th>
                <th scope="col" className="hidden w-48 py-2 pr-2 font-medium xl:table-cell">Local progress</th>
              </tr>
            </thead>
            <tbody onKeyDown={onRowKey}>
              {shown.map(row => {
                const done = row.status?.toUpperCase() === 'DONE';
                const project = row.localProject ?? row.externalProject;
                return (
                  <tr key={row.key} data-row-key={row.key} className={cn('border-b border-border/60 transition-colors hover:bg-muted/50', done && 'text-muted-foreground')}>
                    <td className="py-3 pr-3 pl-2 align-top">
                      <Link href={`/work/${row.key}`} title="View requirements" aria-label={`${row.externalId}: view requirements`} className="rounded-sm font-mono text-meta whitespace-nowrap text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">{row.externalId}</Link>
                      {row.provider === 'manual' ? <span className="block text-meta text-muted-foreground">Manual</span> : null}
                    </td>
                    <td className="py-3 pr-3 align-top">
                      {/* The main action: an existing workspace resumes in one click; otherwise the TRD opens. */}
                      <Link
                        href={row.workspace ? `/tasks/${row.workspace}` : `/work/${row.key}`}
                        data-trd-title
                        data-resumes={row.workspace ? 'workspace' : 'trd'}
                        title={row.workspace ? `Resume workspace: ${row.title}` : row.title}
                        className={cn('text-read line-clamp-2 rounded-sm leading-normal font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring', done ? 'text-muted-foreground' : 'text-foreground')}
                      >
                        {row.title}
                      </Link>
                      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-meta text-muted-foreground">
                        <ReviewNote row={row} />
                        {/* What the hidden columns hold, on narrower windows. */}
                        {project ? <span className="xl:hidden">{project}</span> : null}
                        <span className="xl:hidden"><RepositoryMark row={row} /></span>
                        {row.local !== 'not-started' ? <span className="xl:hidden">{LOCAL_ACTIVITY_LABEL[row.local]}{row.total ? ` ${row.verified}/${row.total}` : ''}</span> : null}
                        {row.dueDate ? <span className="tabular-nums 2xl:hidden">Due {row.dueDate}</span> : null}
                        {row.next ? <span className="text-foreground/80 xl:hidden" data-next-action={row.next.id}>Next: {row.next.label}</span> : null}
                        {row.workspace ? <Link href={`/work/${row.key}`} className="rounded-sm underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">View requirements</Link> : null}
                        {row.requirementsChanged ? <span className="text-warning">Requirements changed</span> : null}
                        {row.missing ? <span>No longer assigned</span> : null}
                      </span>
                    </td>
                    <td className="hidden py-3 pr-3 align-top text-body-sm text-muted-foreground xl:table-cell">
                      <span className="block truncate" title={project ?? undefined}>{project ?? '—'}</span>
                      <RepositoryMark row={row} />
                    </td>
                    <td className="py-3 pr-3 align-top"><OfficialStatus status={row.status} /></td>
                    <td className="hidden py-3 pr-3 align-top text-body-sm text-muted-foreground tabular-nums 2xl:table-cell">{row.dueDate ?? '—'}</td>
                    <td className="hidden py-3 pr-2 align-top xl:table-cell">
                      <LocalProgress row={row} />
                      {row.next ? <span className="mt-1.5 block text-body-sm text-muted-foreground" data-next-action={row.next.id}>Next: <span className="font-medium text-foreground">{row.next.label}</span></span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {trimmed ? (
          <button type="button" onClick={() => setShowAllCompleted(true)} className="justify-self-start rounded-sm text-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            Show all {matching.length} completed
          </button>
        ) : null}
        {importDialog}
        <TrdPreview row={previewRow} onClose={() => { setPreview(null); returnFocus.current?.focus(); }} />
      </PageBody>
    </>
  );
}
