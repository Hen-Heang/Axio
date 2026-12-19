'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ExternalLink, FolderGit2, GitBranch, Layers, Lightbulb, Search, Star, StarOff, Square } from 'lucide-react';
import { DropdownMenuItem } from '@ax-harness/reference/components/ui/dropdown-menu';
import { IconButton, MoreMenu } from '@/components/icon-button';
import { StatusIndicator } from '@/components/page';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { announceServices, useServices } from '@/components/use-services';
import { send } from '@/lib/client/api';
import { isLive, stateLabel, type ServiceView } from '@/lib/services-view';
import type { ProjectRow } from '@/lib/project-rows';

/** Pinned rows, by key (a group or project id), kept in this browser. */
export const PINNED_KEY = 'axio-pinned-projects';

function readPins(value: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}

/** One word for a row's services: the least healthy live one decides. */
function health(services: ServiceView[]): { label: string; tone: 'success' | 'running' | 'warning' | 'danger' } | null {
  const live = services.filter(service => service.service && isLive(service.state));
  const failed = services.filter(service => service.service && service.state === 'failed');
  if (live.length === 0) return failed.length > 0 ? { label: 'Failed', tone: 'danger' } : null;
  const worst = live.find(service => service.state === 'unhealthy') ?? live.find(service => service.state === 'starting' || service.state === 'stopping') ?? live[0]!;
  const word = stateLabel(worst);
  const count = live.length > 1 ? `${live.length} running` : word.label;
  return { label: failed.length > 0 ? `${count} · ${failed.length} failed` : count, tone: failed.length > 0 ? 'warning' : word.tone === 'neutral' ? 'running' : word.tone };
}

/**
 * Home's project list: compact rows, pinned first. Each row reads its services from the
 * shared list (no request per row) and offers only what can be done from here: open it,
 * preview a confirmed address, stop what Axio started. Starting needs the project page,
 * where each command is approved.
 */
/** How many rows Home shows before "Show all". */
export const RECENT_ROWS = 5;

export function MyProjects({ rows, limit = RECENT_ROWS }: { rows: ProjectRow[]; limit?: number }) {
  const pins = readPins(usePreference(PINNED_KEY));
  const { services } = useServices();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...rows].sort((a, b) => Number(pins.includes(b.key)) - Number(pins.includes(a.key))), [rows, pins]);
  const needle = query.trim().toLocaleLowerCase();
  const matching = needle
    ? sorted.filter(row => row.name.toLocaleLowerCase().includes(needle) || row.repos.some(repo => repo.name.toLocaleLowerCase().includes(needle)))
    : sorted;
  // Favorites always show; the rest fill up to the limit, newest work first.
  const favorites = matching.filter(row => pins.includes(row.key));
  const shown = all || needle ? matching : [...favorites, ...matching.filter(row => !pins.includes(row.key)).slice(0, Math.max(0, limit - favorites.length))];
  const hidden = matching.length - shown.length;

  const togglePin = (key: string) => {
    setPreference(PINNED_KEY, JSON.stringify(pins.includes(key) ? pins.filter(pin => pin !== key) : [key, ...pins]));
  };

  const stopAll = async (row: ProjectRow, live: ServiceView[]) => {
    setBusy(row.key);
    setError(null);
    const results = await Promise.all(live.map(service => send('POST', `/api/services/${service.id}`, { op: 'stop' })));
    const failed = results.find(result => !result.ok);
    if (failed && !failed.ok) setError(`${row.name}: ${failed.error}`);
    setBusy(null);
    announceServices();
  };

  return (
    <div className="grid gap-2">
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {rows.length > limit ? (
        <label className="relative flex items-center">
          <span className="sr-only">Search projects</span>
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search projects"
            className="h-8 w-full rounded-md border bg-background pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      ) : null}
      {needle && matching.length === 0 ? <p className="px-2 text-sm text-muted-foreground">No project matches “{query.trim()}”.</p> : null}
      <ul aria-label="My projects" className="divide-y divide-border/60">
        {shown.map(row => {
          const ids = new Set(row.repos.map(repo => repo.projectId));
          const mine = (services ?? []).filter(service => ids.has(service.projectId));
          const live = mine.filter(service => isLive(service.state) && service.state !== 'stopping');
          const state = health(mine);
          const preview = live.find(service => service.service && service.portConfirmed && service.url);
          const pinned = pins.includes(row.key);
          const changes = row.repos.reduce((sum, repo) => sum + (repo.changes ?? 0), 0);
          const known = row.repos.some(repo => repo.changes !== null);
          const branches = [...new Set(row.repos.map(repo => repo.branch).filter((branch): branch is string => Boolean(branch)))];
          const missing = row.repos.filter(repo => repo.missing).length;
          const Icon = row.kind === 'group' ? Layers : row.idea ? Lightbulb : FolderGit2;
          return (
            <li key={row.key} data-project-row={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-2 py-2">
              <Link href={row.href} className="grid min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{row.name}</span>
                  {pinned ? <Star className="size-3 shrink-0 fill-current text-muted-foreground" aria-label="Favorite" /> : null}
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 pl-6 text-xs text-muted-foreground">
                  {row.idea ? <span>Idea · no project folder yet</span> : null}
                  {row.kind === 'group' ? <span>{row.repos.map(repo => repo.role ? `${repo.name} (${repo.role})` : repo.name).join(', ') || 'No repositories yet'}</span> : null}
                  {branches.length > 0 ? <span className="inline-flex items-center gap-1 font-mono"><GitBranch className="size-3" aria-hidden />{branches.join(', ')}</span> : null}
                  {known ? <span>{changes === 0 ? 'No changes' : `${changes} changed file${changes === 1 ? '' : 's'}`}</span> : null}
                  {missing > 0 ? <span className="text-destructive">{missing === 1 && row.kind === 'project' ? 'Folder missing' : `${missing} folder${missing === 1 ? '' : 's'} missing`}</span> : null}
                  {state ? <StatusIndicator tone={state.tone}>{state.label}</StatusIndicator> : null}
                </span>
              </Link>
              <span className="flex items-center gap-0.5">
                {preview ? (
                  <a href={preview.url!} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Preview ${row.name} (opens ${preview.url})`}>
                    <ExternalLink className="size-3.5" aria-hidden />Preview
                  </a>
                ) : null}
                {live.length > 0 ? (
                  <IconButton label={`Stop ${row.name}${live.length > 1 ? ` (${live.length})` : ''}`} compact disabled={busy === row.key} onClick={() => void stopAll(row, live)}>
                    <Square aria-hidden />
                  </IconButton>
                ) : null}
                <MoreMenu label={`More for ${row.name}`} compact>
                  <DropdownMenuItem onSelect={() => togglePin(row.key)}>
                    {pinned ? <StarOff aria-hidden /> : <Star aria-hidden />}{pinned ? 'Remove from favorites' : 'Add to favorites'}
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href={row.href}>{row.kind === 'group' ? 'Open project group' : 'Open project'}</Link></DropdownMenuItem>
                </MoreMenu>
              </span>
            </li>
          );
        })}
      </ul>
      {hidden > 0 || (all && !needle && matching.length > limit) ? (
        <button type="button" onClick={() => setAll(value => !value)} className="justify-self-start rounded-sm px-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {all ? 'Show fewer' : `Show all ${matching.length}`}
        </button>
      ) : null}
    </div>
  );
}
