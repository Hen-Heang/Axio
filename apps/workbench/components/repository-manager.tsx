'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useState } from 'react';
import { FolderGit2, FolderSearch, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { AddProjectButton } from '@/components/add-project-dialog';
import { CopyButton } from '@/components/copy-button';
import { Dialog } from '@/components/dialog';
import { FormError } from '@/components/fields';
import { FolderBrowser } from '@/components/folder-browser';
import { EmptyState, StatusIndicator } from '@/components/page';
import { send } from '@/lib/client/api';
import { formatWhen, shortPath } from '@/lib/format';
import { repositoryLabel } from '@/lib/work/matching';

/*
 * Projects as repository management, one mode at a time: Connected (in use), Available
 * (registered or discovered, not in use yet) and Needs attention (missing folders,
 * duplicate names, folders that are not Git repositories). Discover looks only inside
 * the scan folders the person adds, and only on their click.
 */

export interface ManagedRepository {
  key: string;
  projectId: string | null;
  repositoryId: string | null;
  name: string;
  /** The build's own name (Gradle rootProject.name), shown beside the folder name. */
  buildName?: string | null;
  root: string;
  branch: string | null;
  modules: string[];
  technologies: string[];
  checkedAt: string | null;
  missing: boolean;
  git: boolean;
  /** Used by a confirmed mapping (Work) or simply registered (Personal). */
  connected: boolean;
  openTasks: number;
}

export interface ScanInfo {
  folders: Array<{ path: string; addedAt: string }>;
  lastScan: { at: string; found: number; visited: number; inaccessible: number; complete: boolean; cancelled: boolean; limit: string | null; refused: Array<{ folder: string; reason: string }> } | null;
  running: boolean;
}

type View = 'connected' | 'available' | 'attention';
const VIEW_LABEL: Record<View, string> = { connected: 'Connected', available: 'Available', attention: 'Needs attention' };
const TECH_LABEL: Record<string, string> = { gradle: 'Gradle', maven: 'Maven', node: 'Node' };

function problem(row: ManagedRepository, duplicates: Set<string>): string | null {
  if (row.missing) return 'Folder missing: moved or deleted.';
  if (row.projectId && !row.git) return 'Not a Git repository.';
  if (duplicates.has(row.name.toLowerCase())) return 'Same name as another repository. Check the path before connecting.';
  return null;
}

export function RepositoryManager({ mode, rows, scan, initialDiscover = false }: { mode: 'work' | 'personal'; rows: ManagedRepository[]; scan: ScanInfo; initialDiscover?: boolean }) {
  const router = useRouter();
  const ids = { search: useId(), views: useId() };
  const [query, setQuery] = useState('');
  const duplicates = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.name.toLowerCase(), (counts.get(row.name.toLowerCase()) ?? 0) + 1);
    return new Set([...counts].filter(([, count]) => count > 1).map(([name]) => name));
  }, [rows]);
  const sorted = useMemo(() => {
    const groups: Record<View, ManagedRepository[]> = { connected: [], available: [], attention: [] };
    for (const row of rows) {
      // A problem flags a repository in Needs attention as well; it never hides it from its own list.
      if (problem(row, duplicates)) groups.attention.push(row);
      if (row.connected) groups.connected.push(row);
      else groups.available.push(row);
    }
    return groups;
  }, [rows, duplicates]);
  const [view, setView] = useState<View>(sorted.connected.length ? 'connected' : sorted.available.length ? 'available' : sorted.attention.length ? 'attention' : 'connected');
  const [discovering, setDiscovering] = useState(initialDiscover);
  const needle = query.trim().toLowerCase();
  const shown = sorted[view].filter(row => !needle || [row.name, row.root, row.branch ?? '', ...row.modules].some(value => value.toLowerCase().includes(needle)));

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Repositories">
        <label className="relative min-w-52 flex-1 sm:max-w-sm" htmlFor={ids.search}>
          <span className="sr-only">Search repositories</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input id={ids.search} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search repositories, modules, branches…"
            className="h-input w-full rounded-md border border-input bg-background pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50" />
        </label>
        <Button type="button" variant="outline" aria-expanded={discovering} onClick={() => setDiscovering(value => !value)}><FolderSearch className="size-4" aria-hidden />Discover</Button>
        {/* Personal mode keeps the word people already know; Work mode manages repositories. */}
        <AddProjectButton label={mode === 'work' ? 'Add repository' : 'Add project'} />
      </div>

      {discovering ? <DiscoverPanel mode={mode} scan={scan} onChanged={() => router.refresh()} onClose={() => setDiscovering(false)} /> : null}

      <div role="group" aria-label="Show repositories" id={ids.views} className="flex flex-wrap gap-1">
        {(Object.keys(VIEW_LABEL) as View[]).map(entry => (
          <button key={entry} type="button" aria-pressed={view === entry} onClick={() => setView(entry)}
            className={cn('flex h-control-compact items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring', view === entry ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
            {VIEW_LABEL[entry]}{sorted[entry].length ? <span className={cn('text-meta tabular-nums', entry === 'attention' ? 'text-warning' : 'text-muted-foreground')}>{sorted[entry].length}</span> : null}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        needle ? <p className="text-sm text-muted-foreground">No repository matches.</p> : (
          <EmptyState title={view === 'connected' ? (mode === 'work' ? 'No repository is connected to a TRD yet.' : 'No projects yet.') : view === 'available' ? 'Nothing else available.' : 'Nothing needs attention.'}>
            {view === 'attention' ? null : mode === 'work' ? 'Add a repository, or Discover repositories in the folder that holds them. Connecting one to a TRD happens on the TRD.' : 'Add a local folder to start tasks in it.'}
          </EmptyState>
        )
      ) : (
        <ul aria-label={`${VIEW_LABEL[view]} repositories`} className="divide-y rounded-lg border">
          {shown.map(row => <RepositoryItem key={row.key} row={row} issue={problem(row, duplicates)} mode={mode} onChanged={() => router.refresh()} />)}
        </ul>
      )}
    </div>
  );
}

function RepositoryItem({ row, issue, mode, onChanged }: { row: ManagedRepository; issue: string | null; mode: 'work' | 'personal'; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  async function connect() {
    setBusy(true);
    setError(null);
    const reply = await send('POST', '/api/repositories', { action: 'connect', id: row.repositoryId });
    setBusy(false);
    if (reply.ok) onChanged();
    else setError(reply.error);
  }

  /** A discovered repository whose folder is gone: drops it from the index only. */
  async function forget() {
    setBusy(true);
    setError(null);
    const reply = await send('POST', '/api/repositories', { action: 'forget-missing', id: row.repositoryId });
    setBusy(false);
    if (reply.ok) onChanged();
    else setError(reply.error);
  }

  const name = row.projectId ? (
    // A registered project's whole summary (name, open tasks, path) is one link, as before.
    <Link href={`/projects/${row.projectId}`} className="grid min-w-0 flex-1 basis-60 rounded-sm outline-none hover:[&>span:first-child]:underline focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="truncate font-medium">{repositoryLabel(row.name, row.buildName)}</span>
        <span className="shrink-0 text-meta text-muted-foreground">{row.openTasks} open</span>
      </span>
      <span className="truncate font-mono text-meta text-muted-foreground" title={row.root}>{shortPath(row.root, 3)}</span>
    </Link>
  ) : <span className="min-w-0 truncate font-medium">{repositoryLabel(row.name, row.buildName)}</span>;

  return (
    <li className="grid gap-1 px-3 py-2.5" data-repository={row.name}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <FolderGit2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {name}
        {row.branch ? <span className="font-mono text-meta text-muted-foreground" title="Current branch">{row.branch}</span> : null}
        {row.technologies.length ? <span className="text-meta text-muted-foreground">{row.technologies.map(entry => TECH_LABEL[entry] ?? entry).join(' · ')}</span> : null}
        {row.projectId ? null : <StatusIndicator tone="neutral" title="Found by discovery. Not added to Axio yet.">Discovered</StatusIndicator>}
        <span className="ml-auto flex items-center gap-1">
          {!row.projectId && row.repositoryId && !row.missing ? <Button type="button" size="sm" variant="outline" onClick={connect} disabled={busy} aria-label={`Add ${row.name} to Axio`}>{busy ? 'Adding…' : 'Add'}</Button> : null}
          <CopyButton value={row.root} label={`Copy path of ${row.name}`} />
          {row.projectId ? (
            <Button type="button" size="icon-sm" variant="ghost" onClick={() => setRemoving(true)} aria-label={`Remove ${row.name} from Axio`} title="Remove from Axio">
              <Trash2 aria-hidden />
            </Button>
          ) : row.repositoryId && row.missing ? (
            <Button type="button" size="icon-sm" variant="ghost" onClick={forget} disabled={busy} aria-label={`Remove ${row.name} from the list`} title="Remove from the list (the folder is already gone)">
              <Trash2 aria-hidden />
            </Button>
          ) : null}
        </span>
      </div>
      {row.projectId ? null : <p className="truncate pl-6 font-mono text-meta text-muted-foreground" title={row.root}>{shortPath(row.root, 3)}</p>}
      {row.modules.length ? <p className="truncate pl-6 text-meta text-muted-foreground" title={row.modules.join(', ')}>Modules: {row.modules.slice(0, 8).join(', ')}{row.modules.length > 8 ? ` +${row.modules.length - 8}` : ''}</p> : null}
      {issue ? <p className="pl-6 text-meta text-warning">{issue}</p> : null}
      {!row.projectId && row.checkedAt ? <p className="pl-6 text-meta text-muted-foreground">Checked {formatWhen(row.checkedAt)}</p> : null}
      <FormError message={error} />
      {removing && row.projectId ? <RemoveProjectDialog row={row} projectId={row.projectId} mode={mode} onClose={() => setRemoving(false)} onRemoved={() => { setRemoving(false); onChanged(); }} /> : null}
    </li>
  );
}

/**
 * Confirms "Remove from Axio". Only Axio's record of the project goes: the folder on disk
 * is untouched, its tasks stay, and TRDs connected to it go back to Needs repository.
 */
function RemoveProjectDialog({ row, projectId, mode, onClose, onRemoved }: { row: ManagedRepository; projectId: string; mode: 'work' | 'personal'; onClose: () => void; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const reply = await send('DELETE', `/api/projects/${encodeURIComponent(projectId)}?close=1`, undefined);
    setBusy(false);
    if (reply.ok) onRemoved();
    else setError(reply.error);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Remove ${row.name} from Axio?`}
      testId="remove-project"
      footer={(
        <>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="destructive" onClick={remove} disabled={busy}>
            <Trash2 aria-hidden />
            {busy ? 'Removing…' : 'Remove from Axio'}
          </Button>
        </>
      )}
    >
      <div className="grid gap-3 text-sm">
        <p className="font-mono text-xs break-all text-muted-foreground">{row.root}</p>
        <ul className="grid list-disc gap-1.5 pl-5">
          <li>The folder and its files stay on this computer. Axio does not touch them.</li>
          <li>{row.openTasks === 1 ? 'Its open task is kept' : `Its tasks are kept (${row.openTasks} open)`}, without a project.</li>
          {mode === 'work' ? <li>TRDs connected to it go back to <strong>Needs repository</strong>. Their notes and results stay.</li> : null}
          <li>Its terminals in Axio are closed, and services Axio runs for it are stopped.</li>
          <li>Approved commands for it are forgotten.</li>
        </ul>
        <p className="text-muted-foreground">You can add the folder again later.</p>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}

function DiscoverPanel({ mode, scan, onChanged, onClose }: { mode: 'work' | 'personal'; scan: ScanInfo; onChanged: () => void; onClose: () => void }) {
  const [browsing, setBrowsing] = useState(scan.folders.length === 0);
  const [running, setRunning] = useState(scan.running);
  const [error, setError] = useState<string | null>(null);
  const headingId = useId();

  async function call(body: Record<string, unknown>) {
    setError(null);
    const reply = await send('POST', '/api/repositories', body);
    if (!reply.ok) setError(reply.error);
    onChanged();
    return reply.ok;
  }

  async function discover() {
    setRunning(true);
    await call({ action: 'discover' });
    setRunning(false);
  }

  const last = scan.lastScan;
  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-lg border p-4" data-testid="discover-panel">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id={headingId} className="text-sm font-semibold">Discover repositories</h2>
          <p className="text-body-sm text-muted-foreground">
            Axio looks for Git repositories only inside the folders you add here ({mode === 'work' ? 'Work' : 'Personal'} mode), up to four levels deep. It reads folder names, Git branch names and build files as data, runs nothing, and keeps the index on this computer.
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close discover" className="rounded-sm p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" aria-hidden /></button>
      </div>
      {scan.folders.length ? (
        <ul aria-label="Scan folders" className="grid gap-1">
          {scan.folders.map(folder => (
            <li key={folder.path} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-mono text-meta" title={folder.path}>{folder.path}</span>
              <button type="button" onClick={() => call({ action: 'remove-folder', path: folder.path })} disabled={running} aria-label={`Remove scan folder ${folder.path}`}
                className="rounded-sm p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><Trash2 className="size-4" aria-hidden /></button>
            </li>
          ))}
        </ul>
      ) : <p className="text-body-sm">No scan folder yet. Add the folder that holds your repositories, such as a Projects folder.</p>}
      {browsing ? (
        <FolderBrowser start="" onChoose={async path => { if (await call({ action: 'add-folder', path })) setBrowsing(false); }} />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" aria-expanded={browsing} onClick={() => setBrowsing(value => !value)} disabled={running}>{browsing ? 'Close folder browser' : 'Add scan folder'}</Button>
        {running ? (
          <Button type="button" size="sm" variant="outline" onClick={() => call({ action: 'cancel' })}>Cancel</Button>
        ) : (
          <Button type="button" size="sm" onClick={discover} disabled={scan.folders.length === 0}>
            {last ? <><RefreshCw className="size-4" aria-hidden />Refresh index</> : 'Discover repositories'}
          </Button>
        )}
        {running ? <span role="status" className="self-center text-body-sm text-muted-foreground">Scanning…</span> : null}
      </div>
      {last && !running ? (
        <p role="status" className={cn('text-body-sm', last.complete ? 'text-muted-foreground' : 'text-warning')}>
          {last.cancelled ? 'Cancelled. ' : !last.complete ? `Stopped early (${last.limit === 'time' ? 'time limit' : last.limit === 'folders' ? 'folder limit' : last.limit === 'repositories' ? 'repository limit' : 'incomplete'}): results are partial. ` : ''}
          Found {last.found} repositor{last.found === 1 ? 'y' : 'ies'} in {last.visited} folder{last.visited === 1 ? '' : 's'}, {formatWhen(last.at)}.
          {last.inaccessible ? ` ${last.inaccessible} folder${last.inaccessible === 1 ? '' : 's'} could not be opened.` : ''}
          {last.refused.length ? ` Skipped: ${last.refused.map(entry => `${entry.folder} (${entry.reason})`).join('; ')}` : ''}
        </p>
      ) : null}
      <FormError message={error} />
    </section>
  );
}
