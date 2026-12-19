'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { openInCode, useCodeSurfaceAvailable } from '@/components/code-surface';
import { DiffView } from '@/components/diff-view';
import type { DiffStatus } from '@/lib/diff';
import type { Finding, TaskReviewRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { AddFinding, announceReviewChange, FindingList, REVIEW_CHANGED } from '@/components/review-findings';
import { FormError } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';

interface ChangeEntry {
  path: string;
  kind: string;
  index: string;
  worktree: string;
  staged: boolean;
  sinceBaseline: 'since-baseline' | 'changed-again' | 'unchanged-since-baseline' | null;
}

const KIND_LABEL: Record<string, string> = {
  modified: 'modified', 'type-changed': 'type changed', added: 'added', deleted: 'deleted', untracked: 'untracked', conflicted: 'conflict',
};

type StatusFilter = 'all' | 'staged' | 'unstaged' | 'untracked' | 'deleted' | 'conflicted';

const STATUS_FILTERS: Array<[StatusFilter, string]> = [
  ['all', 'All statuses'], ['staged', 'Staged'], ['unstaged', 'Not staged'], ['untracked', 'Untracked'], ['deleted', 'Deleted'], ['conflicted', 'Conflicts'],
];

function matchesStatus(change: ChangeEntry, filter: StatusFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'staged': return change.staged;
    case 'unstaged': return change.kind !== 'untracked' && change.worktree !== ' ' && change.worktree !== '.';
    case 'untracked': return change.kind === 'untracked';
    case 'deleted': return change.kind === 'deleted';
    case 'conflicted': return change.kind === 'conflicted';
  }
}

const SINCE_LABEL: Record<NonNullable<ChangeEntry['sinceBaseline']>, string> = {
  'since-baseline': 'new since baseline',
  'changed-again': 'changed again',
  'unchanged-since-baseline': 'before baseline',
};

interface DiffPart {
  text: string;
  binary: boolean;
  truncated: boolean;
}

interface FileDiff {
  path: string;
  staged: DiffPart | null;
  unstaged: DiffPart | null;
  untracked: DiffPart | null;
  unavailable: string | null;
}

interface Snapshot {
  branch: string | null;
  head: string | null;
  changes: ChangeEntry[];
  hasMore: boolean;
  diff: FileDiff | null;
  baseline: { capturedAt: string; headMoved: boolean; cleared: string[]; uncompared: number; truncated: boolean } | null;
}

async function loadChanges(taskId: string, file?: string, fresh = false): Promise<Snapshot> {
  const params = new URLSearchParams();
  if (file) params.set('file', file);
  // Refresh asks Git again, never a status read a moment ago for the page.
  if (fresh) params.set('fresh', '1');
  const query = params.size ? `?${params}` : '';
  const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/changes${query}`, { cache: 'no-store' });
  const body = await response.json() as Snapshot | { error?: string };
  if (!response.ok) {
    const reason = 'error' in body && body.error ? body.error : '';
    const messages: Record<string, string> = {
      'root-unavailable': 'The registered project folder is missing or has changed. Review its registration before reading changes.',
      'not-a-repository': 'The registered folder is not a Git repository.',
      'repository-root-mismatch': 'The registered folder contains a different Git repository root. Changes are unavailable.',
      'status-unavailable': 'Git could not read the repository status.',
      'file-not-changed': 'That file no longer appears as changed. Refresh the repository status.',
      'diff-unavailable': 'Git could not read this file diff.',
    };
    throw new Error((messages[reason] ?? reason) || `Request failed (${response.status})`);
  }
  return body as Snapshot;
}

/**
 * The task's working-tree changes, read from Git and never written. In the side panel
 * (`panel`) the list and the selected diff are stacked; as the Code view's main surface
 * (`main`) they sit side by side when there is room, with an empty state for the diff.
 */
export function TaskChanges({ taskId, layout = 'panel' }: { taskId: string; layout?: 'panel' | 'main' }) {
  const main = layout === 'main';
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const codeAvailable = useCodeSurfaceAvailable();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [hasBaseline, setHasBaseline] = useState(false);
  const [onlySinceBaseline, setOnlySinceBaseline] = useState(true);
  const [baselineBusy, setBaselineBusy] = useState(false);
  const [baselineError, setBaselineError] = useState<string | null>(null);

  const loadReview = useCallback(() => get<{ review: TaskReviewRecord }>(`/api/tasks/${encodeURIComponent(taskId)}/review`), [taskId]);

  async function refresh(path = selected ?? undefined, fresh = false) {
    const request = ++requestSequence.current;
    setLoading(true);
    setError(null);
    if (path) setSnapshot(current => current ? { ...current, diff: null } : current);
    try {
      const next = await loadChanges(taskId, path, fresh);
      if (request !== requestSequence.current) return;
      setSnapshot(next);
      if (path && !next.diff) setSelected(null);
    } catch (cause) {
      if (request !== requestSequence.current) return;
      // A selected file may have been committed or reverted since the previous read.
      if (path) {
        setSelected(null);
        try {
          const fallback = await loadChanges(taskId);
          if (request === requestSequence.current) setSnapshot(fallback);
          return;
        } catch (fallbackCause) {
          if (request === requestSequence.current) setError(fallbackCause instanceof Error ? fallbackCause.message : 'Unable to read repository changes.');
        }
      } else {
        if (request === requestSequence.current) setError(cause instanceof Error ? cause.message : 'Unable to read repository changes.');
      }
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    const request = ++requestSequence.current;
    loadChanges(taskId).then(value => { if (request === requestSequence.current) setSnapshot(value); })
      .catch(cause => { if (request === requestSequence.current) setError(cause instanceof Error ? cause.message : 'Unable to read repository changes.'); })
      .finally(() => { if (request === requestSequence.current) setLoading(false); });
    return () => { if (request === requestSequence.current) requestSequence.current += 1; };
  }, [taskId]);

  useEffect(() => {
    let current = true;
    const apply = (result: Awaited<ReturnType<typeof loadReview>>) => {
      if (!current || !result.ok) return;
      setFindings(result.data.review.findings);
      setHasBaseline(result.data.review.baseline !== null);
    };
    void loadReview().then(apply);
    const changed = () => { void loadReview().then(apply); };
    window.addEventListener(REVIEW_CHANGED, changed);
    return () => {
      current = false;
      window.removeEventListener(REVIEW_CHANGED, changed);
    };
  }, [loadReview]);

  async function recordBaseline() {
    setBaselineBusy(true);
    setBaselineError(null);
    const result = await send('POST', `/api/tasks/${encodeURIComponent(taskId)}/review`, { action: 'baseline' });
    setBaselineBusy(false);
    if (!result.ok) {
      setBaselineError(result.error);
      return;
    }
    announceReviewChange();
    await refresh();
  }

  const scoped = snapshot?.baseline && onlySinceBaseline;
  const inScope = (snapshot?.changes ?? []).filter(change => !scoped || change.sinceBaseline !== 'unchanged-since-baseline');
  const visible = inScope
    .filter(change => matchesStatus(change, statusFilter))
    .filter(change => change.path.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const counts = {
    staged: inScope.filter(change => change.staged).length,
    untracked: inScope.filter(change => change.kind === 'untracked').length,
    conflicted: inScope.filter(change => change.kind === 'conflicted').length,
  };
  // The working-tree file is the new side of an unstaged or untracked diff, and of a
  // staged one when nothing else changed after staging; only then can it fill in gaps.
  const readWorktree = (path: string) => async () => {
    const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/files?path=${encodeURIComponent(path)}`, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return null;
    const body = await response.json().catch(() => null) as { text?: unknown } | null;
    return typeof body?.text === 'string' ? body.text : null;
  };
  const open = codeAvailable ? (path: string, line: number | null) => openInCode(path, line) : undefined;
  const openFindings = (path: string) => findings.filter(finding => finding.path === path && finding.status === 'open').length;

  return (
    <section aria-labelledby="task-changes-heading" className={main ? 'grid min-w-0 gap-4' : 'grid min-w-0 gap-4 border-t pt-6'}>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="task-changes-heading" className="text-sm font-semibold">Changes</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Read-only Git snapshot{snapshot?.branch ? ` · ${snapshot.branch}` : ''}{snapshot?.head ? ` · ${snapshot.head.slice(0, 8)}` : ''}
          </p>
          {snapshot ? (
            <p className="mt-1 text-xs text-muted-foreground" data-testid="changes-summary">
              {inScope.length} {inScope.length === 1 ? 'file' : 'files'}{snapshot.hasMore ? '+' : ''}
              {counts.staged ? ` · ${counts.staged} staged` : ''}
              {counts.untracked ? ` · ${counts.untracked} untracked` : ''}
              {counts.conflicted ? ` · ${counts.conflicted} conflicted` : ''}
              {scoped ? ' · since this task started' : ' · all working-tree changes'}
            </p>
          ) : null}
        </div>
        <button type="button" onClick={() => void refresh(undefined, true)} disabled={loading} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          Refresh
        </button>
      </div>

      {snapshot?.baseline ? (
        <div className="grid gap-1 text-xs text-muted-foreground">
          <p>Compared with the baseline recorded {formatWhen(snapshot.baseline.capturedAt)}. A baseline shows what changed after it, not who changed it.</p>
          {snapshot.baseline.headMoved ? <p className="text-warning">HEAD has moved since the baseline. Committed changes no longer appear here.</p> : null}
          {snapshot.baseline.uncompared ? <p>{snapshot.baseline.uncompared} secret-looking path{snapshot.baseline.uncompared === 1 ? ' is' : 's are'} never read, so not compared.</p> : null}
          {snapshot.baseline.truncated ? <p>More than 2000 paths changed; the comparison is incomplete.</p> : null}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">
          <p>{hasBaseline ? 'The baseline could not be compared with the current tree.' : 'Earlier changes may be included.'}</p>
          <details className="mt-1">
            <summary className="w-fit cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-ring">Why</summary>
            <p className="mt-1">{hasBaseline ? '' : 'No baseline yet, so these changes may predate this task. '}Approving an implementation session records a baseline, or record it now. This view only reads Git status and file contents; it never stages, switches, resets or edits files.</p>
          </details>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="outline" onClick={() => void recordBaseline()} disabled={baselineBusy}>
          {baselineBusy ? 'Recording…' : hasBaseline ? 'Record a new baseline' : 'Record baseline now'}
        </Button>
        {snapshot?.baseline ? (
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={onlySinceBaseline} onChange={event => setOnlySinceBaseline(event.target.checked)} />
            Only changes since this task started
          </label>
        ) : null}
      </div>
      <FormError message={baselineError} />
      {error ? <p role="status" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      {loading && !snapshot ? <p role="status" className="text-sm text-muted-foreground">Reading repository status…</p> : null}

      {snapshot ? (
        <div className={main ? 'grid min-w-0 gap-4 @3xl:grid-cols-[minmax(15rem,22rem)_minmax(0,1fr)] @3xl:items-start' : 'contents'}>
          <div className="grid min-w-0 gap-3">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <label className="grid min-w-0 gap-1 text-xs font-medium" htmlFor={`change-search-${taskId}`}>
                Find a changed file
                <input id={`change-search-${taskId}`} value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter paths" className="min-h-9 min-w-0 rounded-md border bg-background px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="grid gap-1 text-xs font-medium" htmlFor={`change-status-${taskId}`}>
                Status
                <select id={`change-status-${taskId}`} value={statusFilter} onChange={event => setStatusFilter(event.target.value as StatusFilter)} className="min-h-9 rounded-md border bg-background px-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {STATUS_FILTERS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
            </div>
            {snapshot.changes.length === 0 ? (
              <p className="rounded-lg border px-3 py-4 text-sm text-muted-foreground">No visible working-tree changes.</p>
            ) : (
              <ul aria-label="Changed files" className="grid min-w-0 gap-1 rounded-lg border p-1">
                {visible.map(change => (
                  <li key={change.path} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={selected === change.path}
                      onClick={() => { setSelected(change.path); void refresh(change.path); }}
                      className="flex min-h-10 w-full min-w-0 items-start justify-between gap-3 rounded-md px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
                    >
                      <span className="min-w-0 break-all font-mono text-xs">{change.path}</span>
                      <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        {KIND_LABEL[change.kind] ?? change.kind}{change.staged ? ' · staged' : ''}{change.sinceBaseline ? ` · ${SINCE_LABEL[change.sinceBaseline]}` : ''}{openFindings(change.path) ? ` · ${openFindings(change.path)} open finding${openFindings(change.path) === 1 ? '' : 's'}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
                {visible.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No paths match this search.</li> : null}
              </ul>
            )}
            {snapshot.hasMore ? <p className="text-xs text-muted-foreground">Showing the first 200 changed paths.</p> : null}
            {snapshot.baseline?.cleared.length ? (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">{snapshot.baseline.cleared.length} path{snapshot.baseline.cleared.length === 1 ? '' : 's'} changed at the baseline {snapshot.baseline.cleared.length === 1 ? 'is' : 'are'} no longer changed</summary>
                <ul className="mt-1 grid gap-0.5 font-mono">{snapshot.baseline.cleared.map(path => <li key={path} className="break-all">{path}</li>)}</ul>
              </details>
            ) : null}
          </div>

          {selected ? (
            <div className="grid min-w-0 gap-4 rounded-lg border p-3 sm:p-4">
              <h3 className="break-all font-mono text-xs font-semibold">{selected}</h3>
              {!snapshot.diff ? <p role="status" className="text-sm text-muted-foreground">{loading ? 'Loading diff…' : 'Select this path again to read its diff.'}</p> : null}
              {snapshot.diff?.unavailable ? <p role="status" className="text-sm text-muted-foreground">Diff unavailable: {snapshot.diff.unavailable}.</p> : null}
              {snapshot.diff ? <>
                {([['Staged', snapshot.diff.staged], ['Unstaged', snapshot.diff.unstaged], ['Untracked', snapshot.diff.untracked]] as const).map(([title, part]) => {
                  if (!part || (!part.binary && !part.text && !part.truncated)) return null;
                  const worktreeIsNewSide = title !== 'Staged' || !snapshot.diff?.unstaged;
                  // Each part's own header (new file, deleted file) says what it is; untracked is Git's word.
                  const status: DiffStatus | undefined = title === 'Untracked' ? 'untracked' : undefined;
                  return (
                    <DiffView
                      key={`${selected}:${title}`}
                      path={selected}
                      label={title}
                      text={part.text}
                      binary={part.binary}
                      truncated={part.truncated}
                      status={status}
                      loadFileText={worktreeIsNewSide ? readWorktree(selected) : undefined}
                      onOpenInCode={open}
                    />
                  );
                })}
                {!snapshot.diff.staged && !snapshot.diff.unstaged && !snapshot.diff.untracked ? <p className="text-sm text-muted-foreground">No text diff is available for this change.</p> : null}
              </> : null}
              <div className="grid gap-2 border-t pt-3">
                <h4 className="text-xs font-semibold text-muted-foreground">Review findings</h4>
                <FindingList taskId={taskId} findings={findings.filter(finding => finding.path === selected)} showPath={false} />
                <AddFinding key={selected} taskId={taskId} path={selected} />
              </div>
            </div>
          ) : main ? (
            <p role="status" className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
              {snapshot.changes.length === 0 ? 'Nothing to inspect: the working tree has no visible changes.' : 'Select a changed file to read its recorded diff. Diffs are read-only; edit in your own editor.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
