'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileDiff, GitCommitHorizontal, Minus, Plus, RefreshCw, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { openInCode, useCodeSurfaceAvailable } from '@/components/code-surface';
import { Dialog } from '@/components/dialog';
import { DiffView } from '@/components/diff-view';
import { Field, FormError, TextArea } from '@/components/fields';
import { get, send } from '@/lib/client/api';

/*
 * Stage, unstage and commit in a Personal repository (decision of 2026-12-18). Every
 * change is one click on files the person chose; a commit opens a confirmation that
 * shows the repository, branch and exactly the staged files, and records only those.
 * There is no push, discard, reset or "stage all" here.
 */

interface ChangeFile { path: string; kind: 'tracked' | 'untracked' | 'conflict'; index: string; worktree: string; staged: boolean; unstaged: boolean; secret: boolean }
interface Changes { branch: string | null; detached: boolean; head: string | null; upstream: string | null; ahead: number | null; behind: number | null; files: ChangeFile[]; staged: string[]; conflicts: number }
interface DiffPart { text: string; binary: boolean; truncated: boolean }
interface FileDiffRead { path: string; staged: DiffPart | null; unstaged: DiffPart | null; untracked: DiffPart | null; unavailable: string | null }
interface Committed { head: string | null; branch: string | null; files: string[]; output: string; changes: Changes }

const LETTER: Record<string, string> = { M: 'Modified', A: 'Added', D: 'Deleted', T: 'Type changed', U: 'Conflict', '?': 'New' };

function label(file: ChangeFile, side: 'index' | 'worktree'): string {
  if (file.kind === 'untracked') return 'New';
  if (file.kind === 'conflict') return 'Conflict';
  return LETTER[file[side]] ?? 'Changed';
}

export function GitCommitPanel({ projectId, projectName, root }: { projectId: string; projectName: string; root: string }) {
  const router = useRouter();
  const url = `/api/projects/${encodeURIComponent(projectId)}/git`;
  const [changes, setChanges] = useState<Changes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState<Changes | null>(null);
  const [done, setDone] = useState<Committed | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [diff, setDiff] = useState<FileDiffRead | null>(null);
  const [diffNote, setDiffNote] = useState<string | null>(null);
  const diffRequest = useRef(0);
  const codeAvailable = useCodeSurfaceAvailable();

  // Looking at a diff only reads; choosing files to stage stays the checkbox's job.
  const showDiff = useCallback(async (path: string | null) => {
    const request = ++diffRequest.current;
    setViewing(path);
    setDiff(null);
    setDiffNote(path ? 'Reading the diff…' : null);
    if (!path) return;
    const reply = await get<{ diff: FileDiffRead }>(`${url}?path=${encodeURIComponent(path)}`);
    if (request !== diffRequest.current) return;
    if (reply.ok) {
      setDiff(reply.data.diff);
      setDiffNote(reply.data.diff.unavailable ? `The diff is unavailable (${reply.data.diff.unavailable}).` : null);
    } else setDiffNote(reply.error);
  }, [url]);

  const load = useCallback(async () => {
    const reply = await get<{ changes: Changes }>(url);
    if (reply.ok) {
      setChanges(reply.data.changes);
      setError(null);
    } else setError(reply.error);
  }, [url]);

  useEffect(() => {
    let live = true;
    void get<{ changes: Changes }>(url).then(reply => {
      if (!live) return;
      if (reply.ok) setChanges(reply.data.changes);
      else setError(reply.error);
    });
    return () => { live = false; };
  }, [url]);

  async function act(op: 'stage' | 'unstage', paths: string[]) {
    setBusy(true);
    setError(null);
    setDone(null);
    const reply = await send<{ changes: Changes }>('POST', url, { op, paths });
    setBusy(false);
    setChosen(new Set());
    if (viewing) void showDiff(viewing);
    if (reply.ok) setChanges(reply.data.changes);
    else {
      setError(reply.error);
      await load();
    }
    router.refresh();
  }

  async function review() {
    setError(null);
    // The confirmation shows what is staged right now, read again, never the list on screen.
    const reply = await get<{ changes: Changes }>(url);
    if (!reply.ok) return setError(reply.error);
    setChanges(reply.data.changes);
    if (reply.data.changes.staged.length === 0) return setError('Nothing is staged. Stage the files to commit first.');
    setConfirming(reply.data.changes);
  }

  async function commit() {
    if (!confirming) return;
    setBusy(true);
    const reply = await send<{ commit: Committed }>('POST', url, { op: 'commit', message, staged: confirming.staged, head: confirming.head });
    setBusy(false);
    setConfirming(null);
    if (reply.ok) {
      setDone(reply.data.commit);
      setChanges(reply.data.commit.changes);
      setMessage('');
      void showDiff(null);
    } else {
      setError(reply.error);
      await load();
    }
    router.refresh();
  }

  const staged = changes?.files.filter(file => file.staged) ?? [];
  const unstaged = changes?.files.filter(file => file.unstaged || file.kind === 'conflict') ?? [];
  const pick = (path: string, on: boolean) => setChosen(current => {
    const next = new Set(current);
    if (on) next.add(path); else next.delete(path);
    return next;
  });
  const chosenStaged = staged.filter(file => chosen.has(file.path)).map(file => file.path);
  const chosenUnstaged = unstaged.filter(file => chosen.has(file.path) && !file.secret).map(file => file.path);
  const sync = changes && changes.upstream
    ? [changes.ahead ? `${changes.ahead} to push` : null, changes.behind ? `${changes.behind} behind` : null].filter(Boolean).join(' · ') || `up to date with ${changes.upstream}`
    : 'no upstream';

  return (
    <section aria-labelledby="git-commit-title" className="grid min-w-0 gap-4 rounded-md border p-4" data-testid="git-commit">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="git-commit-title" className="text-sm font-semibold">Stage and commit</h2>
          <p className="text-sm text-muted-foreground">
            {changes ? <>On <span className="font-mono">{changes.detached ? 'detached HEAD' : changes.branch ?? 'no branch'}</span> · {sync}</> : 'Reading Git…'}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { setDone(null); void load(); }}>
          <RefreshCw className="size-4" aria-hidden /> Refresh
        </Button>
      </div>

      {changes && changes.files.length === 0 ? <p className="text-sm text-muted-foreground">No uncommitted changes.</p> : null}

      {staged.length > 0 ? (
        <FileGroup title="Staged" files={staged} side="index" chosen={chosen} onPick={pick} busy={busy} viewing={viewing} onView={path => void showDiff(path)}
          action={<Button type="button" variant="outline" size="sm" disabled={busy || chosenStaged.length === 0} onClick={() => void act('unstage', chosenStaged)}><Minus className="size-4" aria-hidden /> Unstage selected</Button>} />
      ) : null}
      {unstaged.length > 0 ? (
        <FileGroup title="Not staged" files={unstaged} side="worktree" chosen={chosen} onPick={pick} busy={busy} viewing={viewing} onView={path => void showDiff(path)}
          action={<Button type="button" variant="outline" size="sm" disabled={busy || chosenUnstaged.length === 0} onClick={() => void act('stage', chosenUnstaged)}><Plus className="size-4" aria-hidden /> Stage selected</Button>} />
      ) : null}

      {viewing ? (
        <div className="grid min-w-0 gap-3 rounded-md border p-3" data-testid="commit-diff">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <h3 className="min-w-0 break-all font-mono text-xs font-semibold">{viewing}</h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => void showDiff(null)} aria-label={`Close the diff of ${viewing}`}>
              <X className="size-4" aria-hidden />
            </Button>
          </div>
          {diffNote ? <p className="text-sm text-muted-foreground">{diffNote}</p> : null}
          {diff ? ([['Staged', diff.staged], ['Unstaged', diff.unstaged], ['Untracked', diff.untracked]] as const).map(([title, part]) => (
            part && (part.binary || part.text || part.truncated) ? (
              <DiffView
                key={`${viewing}:${title}`}
                path={viewing}
                label={title}
                text={part.text}
                binary={part.binary}
                truncated={part.truncated}
                status={title === 'Untracked' ? 'untracked' : undefined}
                onOpenInCode={codeAvailable ? (path, line) => openInCode(path, line) : undefined}
              />
            ) : null
          )) : null}
          {diff && !diff.unavailable && !diff.staged && !diff.unstaged && !diff.untracked ? <p className="text-sm text-muted-foreground">No text diff is available for this change.</p> : null}
        </div>
      ) : null}

      {staged.length > 0 ? (
        <div className="grid gap-2">
          <Field label="Commit message" htmlFor={`commit-message-${projectId}`} hint="Commits only the staged files. Hooks and signing run as your repository is set up. Nothing is pushed.">
            <TextArea id={`commit-message-${projectId}`} rows={3} maxLength={5000} value={message} onChange={event => setMessage(event.target.value)} />
          </Field>
          <div>
            <Button type="button" disabled={busy || message.trim() === ''} onClick={() => void review()}>
              <GitCommitHorizontal className="size-4" aria-hidden /> Review commit…
            </Button>
          </div>
        </div>
      ) : null}

      {done ? (
        <p role="status" className="text-sm">
          Committed <span className="font-mono">{done.head?.slice(0, 7)}</span> on <span className="font-mono">{done.branch}</span> ({done.files.length} {done.files.length === 1 ? 'file' : 'files'}). Not pushed.
        </p>
      ) : null}
      <FormError message={error} />

      {confirming ? (
        <Dialog
          open
          onClose={() => setConfirming(null)}
          title="Commit these files?"
          description="Only these staged files are committed. Anything else stays as it is."
          testId="commit-confirm"
          footer={(
            <>
              <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
              <Button type="button" disabled={busy} onClick={() => void commit()}>Commit {confirming.staged.length} {confirming.staged.length === 1 ? 'file' : 'files'}</Button>
            </>
          )}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Repository</dt><dd className="min-w-0 break-all">{projectName} <span className="font-mono text-muted-foreground">{root}</span></dd>
            <dt className="text-muted-foreground">Branch</dt><dd className="font-mono">{confirming.branch}</dd>
            <dt className="text-muted-foreground">Message</dt><dd className="min-w-0 whitespace-pre-wrap break-words">{message.trim()}</dd>
          </dl>
          <h3 className="mt-3 text-sm font-medium">Staged files ({confirming.staged.length})</h3>
          <ul aria-label="Staged files" className="mt-1 grid max-h-64 gap-1 overflow-auto font-mono text-sm">
            {confirming.staged.map(path => <li key={path} className="break-all">{path}</li>)}
          </ul>
        </Dialog>
      ) : null}
    </section>
  );
}

function FileGroup({ title, files, side, chosen, onPick, busy, action, viewing, onView }: {
  title: string; files: ChangeFile[]; side: 'index' | 'worktree'; chosen: Set<string>; onPick: (path: string, on: boolean) => void; busy: boolean; action: React.ReactNode;
  viewing: string | null; onView: (path: string | null) => void;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title} <span className="text-muted-foreground">({files.length})</span></h3>
        {action}
      </div>
      <ul aria-label={`${title} files`} className="grid gap-0.5">
        {files.map(file => (
          <li key={`${side}:${file.path}`} className="flex min-w-0 items-center gap-1 text-sm">
            <label className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1 hover:bg-muted has-disabled:cursor-default has-disabled:hover:bg-transparent">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              aria-label={`Select ${file.path}`}
              checked={chosen.has(file.path)}
              disabled={busy || (file.secret && side === 'worktree')}
              onChange={event => onPick(file.path, event.target.checked)}
            />
            <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>{file.path}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{file.secret ? 'Credential-like: use your own Git' : label(file, side)}</span>
            </label>
            {file.secret ? null : (
              <button
                type="button"
                aria-pressed={viewing === file.path}
                aria-label={`Show diff of ${file.path}`}
                title="Show diff"
                onClick={() => onView(viewing === file.path ? null : file.path)}
                className="inline-grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:text-foreground"
              >
                <FileDiff className="size-4" aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
