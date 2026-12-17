'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowUp, Folder, FolderGit2, HardDrive, House } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { get } from '@/lib/client/api';

/*
 * Browse, inside the Add project dialog: click through home and the drives to a folder,
 * then choose it. Lists folder names only, from GET /api/folders; a Git repository is
 * marked. Nothing is added until the dialog's own Add project.
 */

interface Entry { name: string; path: string; repository: boolean }
interface Listing { path: string | null; parent: string | null; folders: Entry[]; truncated: boolean }

export function FolderBrowser({ start, onChoose }: { start: string; onChoose: (path: string) => void }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const initial = useRef(start);
  const sequence = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  const labelId = useId();

  const load = useCallback(async (path: string, fallback = false) => {
    const request = ++sequence.current;
    const url = (folder: string) => folder ? `/api/folders?path=${encodeURIComponent(folder)}` : '/api/folders';
    let reply = await get<Listing>(url(path));
    // A typed path that is not a folder: start from home and the drives instead.
    if (!reply.ok && fallback && path) reply = await get<Listing>(url(''));
    if (request !== sequence.current) return;
    setLoading(false);
    if (reply.ok) {
      setListing(reply.data);
      setError(null);
      list.current?.scrollTo({ top: 0 });
    } else {
      setError(reply.error);
    }
  }, []);

  // Only on opening: later typing in the path field does not move the browser.
  useEffect(() => {
    void load(initial.current, true);
  }, [load]);

  function open(path: string) {
    setLoading(true);
    void load(path);
  }

  const current = listing?.path ?? null;
  const up = current === null ? null : listing?.parent ?? '';

  return (
    <div className="grid gap-2 rounded-lg border p-2" role="group" aria-labelledby={labelId}>
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={() => { if (up !== null) open(up); }}
          disabled={up === null || loading}
          aria-label={up === '' ? 'Back to drives' : 'Up one folder'}
          title={up === '' ? 'Back to drives' : 'Up one folder'}
          className="grid size-7 shrink-0 place-items-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
        >
          <ArrowUp className="size-4" aria-hidden />
        </button>
        <p id={labelId} className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={current ?? undefined}>
          {current ?? 'Home and drives'}
        </p>
      </div>

      {error ? <p role="alert" className="px-1 text-xs text-destructive">{error}</p> : null}

      <ul ref={list} aria-label={current ? `Folders in ${current}` : 'Home and drives'} aria-busy={loading} className="grid max-h-56 min-h-24 gap-px overflow-y-auto">
        {listing && listing.folders.length === 0 ? <li className="px-2 py-2 text-xs text-muted-foreground">No folders here.</li> : null}
        {listing?.folders.map(entry => {
          const Icon = listing.path === null ? (entry.name === 'Home' ? House : HardDrive) : entry.repository ? FolderGit2 : Folder;
          return (
            <li key={entry.path}>
              <button
                type="button"
                onClick={() => open(entry.path)}
                title={entry.path}
                className="flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon className={cn('size-4 shrink-0', entry.repository ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                {entry.repository ? <span className="shrink-0 text-[0.6875rem] text-muted-foreground">Git repository</span> : null}
              </button>
            </li>
          );
        })}
        {listing?.truncated ? <li className="px-2 py-1 text-xs text-muted-foreground">Showing the first 500 folders. Type more of the path to narrow it.</li> : null}
      </ul>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!current || loading} onClick={() => { if (current) onChoose(current); }}>
          {current ? 'Choose this folder' : 'Open a folder to choose it'}
        </Button>
      </div>
    </div>
  );
}
