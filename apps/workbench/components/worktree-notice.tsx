'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { GitBranch, RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { get, send } from '@/lib/client/api';

interface Worktree { path: string; branch: string | null; changed: number | null; projectId: string | null }

/**
 * Work in another worktree of this repository: Changes, Files and Stage and commit read
 * only the registered folder, so changes an assistant made in a linked worktree would
 * otherwise be invisible. Shown only when another worktree has changed files, or is on a
 * branch at all. Adding one as a project is the person's click, like any folder.
 */
export function WorktreeNotice({ projectId }: { projectId: string }) {
  const [worktrees, setWorktrees] = useState<Worktree[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const reply = await get<{ worktrees: Worktree[] }>(`/api/projects/${projectId}/worktrees`);
    if (reply.ok) setWorktrees(reply.data.worktrees);
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    const read = () => get<{ worktrees: Worktree[] }>(`/api/projects/${projectId}/worktrees`).then(reply => {
      if (!cancelled && reply.ok) setWorktrees(reply.data.worktrees);
    });
    void read();
    // Look again when the person comes back to the tab: an assistant may have made one meanwhile.
    const again = () => { if (document.visibilityState === 'visible') void read(); };
    document.addEventListener('visibilitychange', again);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', again); };
  }, [projectId]);

  async function add(worktree: Worktree) {
    setBusy(worktree.path);
    setError(null);
    const name = worktree.branch ? `${worktree.path.split(/[\\/]/).pop()} (${worktree.branch})` : undefined;
    const reply = await send<{ project: { id: string } }>('POST', '/api/projects', { root: worktree.path, ...(name ? { name } : {}) });
    setBusy(null);
    if (!reply.ok) { setError(reply.error); return; }
    await load();
  }

  if (worktrees.length === 0) return null;
  return (
    <section aria-labelledby="worktree-notice-heading" className="grid gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="grid gap-1">
          <h2 id="worktree-notice-heading" className="font-medium">
            {worktrees.length === 1 ? 'This repository has another worktree' : `This repository has ${worktrees.length} other worktrees`}
          </h2>
          <p className="text-muted-foreground">
            An assistant may be working there, on its own branch. Changes, Files and Stage and commit here show only this folder. Add a worktree as a project to see and commit its changes.
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => void load()} aria-label="Check worktrees again"><RefreshCw aria-hidden /></Button>
      </div>
      <ul aria-label="Other worktrees" className="grid gap-1">
        {worktrees.map(worktree => (
          <li key={worktree.path} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-sm bg-background/60 px-2 py-1.5">
            <span className="min-w-0 break-all font-mono text-xs">{worktree.path}</span>
            <span className="inline-flex items-center gap-1 font-mono text-xs"><GitBranch className="size-3" aria-hidden />{worktree.branch ?? 'detached HEAD'}</span>
            <span className="text-xs text-muted-foreground">
              {worktree.changed === null ? 'Status could not be read' : worktree.changed === 0 ? 'No uncommitted changes' : `${worktree.changed} changed file${worktree.changed === 1 ? '' : 's'}`}
            </span>
            <span className="ml-auto">
              {worktree.projectId ? (
                <Link href={`/projects/${worktree.projectId}`} className="text-xs font-medium underline underline-offset-2">Open project</Link>
              ) : (
                <Button type="button" size="sm" variant="outline" disabled={busy === worktree.path} onClick={() => void add(worktree)}>Add as project</Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
