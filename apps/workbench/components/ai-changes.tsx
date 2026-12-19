'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileDiff, History, Redo2, Undo2 } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Dialog } from '@/components/dialog';
import { DiffView } from '@/components/diff-view';
import { openSide } from '@/components/side-panel';
import { getPreference, setPreference } from '@/components/shell/preferences';
import type { ReactNode } from 'react';
import { get, send } from '@/lib/client/api';

/*
 * AI checkpoints in the Personal workspace (AGENTS.md, *Checkpoints*): what each Claude Code
 * turn changed, read from the checkpoints its hooks captured — its own before and after,
 * even for a file Git does not track yet — and Undo / Redo with a preview of exactly which
 * files change. A checkpoint is not a Git commit: nothing here stages, commits or stashes.
 */

export const CHANGES_MODE_KEY = 'ax-workbench-changes-mode';
export const CHECKPOINTS_CHANGED = 'axio:checkpoints-changed';
const MODE_CHANGED = 'axio:changes-mode';

export function showAiChanges(mode: 'ai' | 'git' = 'ai') {
  setPreference(CHANGES_MODE_KEY, mode);
  window.dispatchEvent(new Event(MODE_CHANGED));
  openSide('changes');
}

const SHELL_ONLY = 'Claude changed files with shell commands in this turn. Axio captures only its file edits, so this change has no AI diff and no Undo here. Git changes show it.';
const shellOnly = (turn: TurnSummary) => turn.files.length === 0 && turn.shell;

export interface TurnSummary {
  id: string;
  number: number;
  startedAt: number;
  endedAt: number | null;
  ended: 'Stop' | 'StopFailure' | 'Interrupt' | null;
  state: 'applied' | 'undone';
  shell: boolean;
  files: { path: string; captured: boolean; note?: string }[];
}

interface FileDiffRecord {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'unchanged' | 'not-captured';
  text: string;
  additions: number;
  deletions: number;
  tooLarge: boolean;
  note?: string;
}

interface Plan {
  turn: string;
  direction: 'undo' | 'redo';
  files: { path: string; action: 'write' | 'delete' | 'none'; ok: boolean; reason?: string }[];
  blocked: string[];
  warnings: string[];
  digest: string;
}

const url = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/checkpoints`;

/** One turn's own diff (the latest with file edits by default), re-read when checkpoints change. */
export function useTurnDiff(projectId: string, turn: string = 'latest', refresh: unknown = null) {
  const [data, setData] = useState<{ turn: TurnSummary | null; files: FileDiffRecord[] } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick(value => value + 1);
    window.addEventListener(CHECKPOINTS_CHANGED, again);
    return () => window.removeEventListener(CHECKPOINTS_CHANGED, again);
  }, []);
  useEffect(() => {
    let cancelled = false;
    void get<{ turn: TurnSummary | null; files: FileDiffRecord[] }>(`${url(projectId)}?turn=${encodeURIComponent(turn)}`).then(reply => {
      if (!cancelled && reply.ok) setData(reply.data);
    });
    return () => { cancelled = true; };
  }, [projectId, turn, refresh, tick]);
  return data;
}

function totals(files: readonly FileDiffRecord[]) {
  const captured = files.filter(file => file.status !== 'not-captured' && file.status !== 'unchanged');
  return {
    changed: captured.length,
    additions: captured.reduce((sum, file) => sum + file.additions, 0),
    deletions: captured.reduce((sum, file) => sum + file.deletions, 0),
    missing: files.filter(file => file.status === 'not-captured').length,
  };
}

/** The compact result after a turn: only counts the checkpoints recorded. */
export function TurnResult({ projectId, refresh }: { projectId: string; refresh: unknown }) {
  const data = useTurnDiff(projectId, 'latest', refresh);
  const [restore, setRestore] = useState<'undo' | 'redo' | null>(null);
  if (!data?.turn) return null;
  const turn = data.turn;
  const sum = totals(data.files);
  const title = turn.state === 'undone' ? 'Change undone' : turn.ended === 'Stop' ? 'Changes ready' : turn.ended ? 'Turn ended early' : 'Changing files…';
  if (shellOnly(turn)) {
    return (
      <div className="grid gap-2 rounded-lg border bg-muted/30 p-2.5 text-xs" data-testid="turn-result" aria-label="Latest AI change">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-foreground">{turn.ended ? 'Changed with shell commands' : 'Working…'}</span>
          <span className="text-muted-foreground">Version {turn.number}</span>
        </div>
        <p className="text-muted-foreground" data-testid="turn-shell-only">{SHELL_ONLY}</p>
        <div><Button type="button" size="sm" variant="outline" onClick={() => showAiChanges('git')}><FileDiff aria-hidden />View Git changes</Button></div>
      </div>
    );
  }
  return (
    <div className="grid gap-2 rounded-lg border bg-muted/30 p-2.5 text-xs" data-testid="turn-result" aria-label="Latest AI change">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-foreground">{title}</span>
        <span className="text-muted-foreground">Version {turn.number}</span>
        <span className="text-muted-foreground" data-testid="turn-counts">
          {sum.changed} file{sum.changed === 1 ? '' : 's'} changed · <span className="text-success">+{sum.additions}</span> <span className="text-destructive">−{sum.deletions}</span>
        </span>
        {sum.missing ? <span className="text-warning">{sum.missing} not captured</span> : null}
        {turn.shell ? <span className="text-muted-foreground" title="Files changed by shell commands are not captured.">shell commands ran</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" size="sm" variant="outline" onClick={() => showAiChanges()}><FileDiff aria-hidden />View changes</Button>
        {turn.ended ? (
          turn.state === 'applied'
            ? <Button type="button" size="sm" variant="outline" onClick={() => setRestore('undo')}><Undo2 aria-hidden />Undo</Button>
            : <Button type="button" size="sm" variant="outline" onClick={() => setRestore('redo')}><Redo2 aria-hidden />Redo</Button>
        ) : null}
      </div>
      {restore ? <RestoreDialog projectId={projectId} turn={turn} direction={restore} onClose={() => setRestore(null)} /> : null}
    </div>
  );
}

/** Undo or Redo of one turn: a preview of exactly what changes, then the person confirms. */
export function RestoreDialog({ projectId, turn, direction, onClose }: { projectId: string; turn: TurnSummary; direction: 'undo' | 'redo'; onClose: () => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    let cancelled = false;
    void send<{ plan: Plan }>('POST', url(projectId), { op: 'preview', turn: turn.id, direction }).then(reply => {
      if (cancelled) return;
      if (reply.ok) { setPlan(reply.data.plan); setError(null); } else setError(reply.error);
    });
    return () => { cancelled = true; };
  }, [projectId, turn.id, direction, version]);

  async function apply() {
    if (!plan) return;
    setBusy(true);
    setError(null);
    const reply = await send<{ plan: Plan }>('POST', url(projectId), { op: 'apply', turn: turn.id, direction, digest: plan.digest });
    setBusy(false);
    if (!reply.ok) { setError(reply.error); load(); return; }
    setDone(true);
    window.dispatchEvent(new Event(CHECKPOINTS_CHANGED));
    onClose();
  }

  const verb = direction === 'undo' ? 'Undo' : 'Redo';
  const changing = plan?.files.filter(file => file.ok && file.action !== 'none') ?? [];
  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
      title={`${verb} version ${turn.number}?`}
      description={direction === 'undo' ? 'Puts these files back as they were before this AI turn.' : 'Puts this AI turn’s changes back.'}
      footer={(
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={() => void apply()} disabled={busy || done || !plan || plan.blocked.length > 0} aria-busy={busy}>
            {direction === 'undo' ? <Undo2 aria-hidden /> : <Redo2 aria-hidden />}{verb} change
          </Button>
        </>
      )}
    >
      <div className="grid gap-3 text-sm" data-testid="restore-plan">
        {!plan && !error ? <p className="text-muted-foreground">Checking the files…</p> : null}
        {plan ? (
          <>
            <ul className="grid gap-1">
              {plan.files.map(file => (
                <li key={file.path} className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono text-xs">{file.path}</span>
                  {file.ok
                    ? <span className="text-xs text-muted-foreground">{file.action === 'delete' ? 'removed (the AI turn created it)' : file.action === 'none' ? 'already as wanted' : direction === 'undo' ? 'restored to before the turn' : 'restored to after the turn'}</span>
                    : <span className="text-xs text-destructive">{file.reason}</span>}
                </li>
              ))}
            </ul>
            {plan.blocked.length === 0
              ? <p>{changing.length} file{changing.length === 1 ? '' : 's'} will be {direction === 'undo' ? 'restored' : 'changed back'}.</p>
              : <div role="alert" className="grid gap-1 text-destructive">{plan.blocked.map(item => <p key={item}>{item}</p>)}<p className="text-muted-foreground">Nothing is overwritten. Compare in Changes and edit by hand if you want part of it.</p></div>}
            <ul className="grid gap-0.5 text-xs text-muted-foreground">{plan.warnings.map(item => <li key={item}>{item}</li>)}</ul>
          </>
        ) : null}
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      </div>
    </Dialog>
  );
}

/**
 * The Changes panel's AI view: the latest AI change, or a chosen version, as its own diff,
 * and the compact history of versions with Undo / Redo. Explains that these are not commits.
 */
export function AiChangesPanel({ projectId }: { projectId: string }) {
  const [history, setHistory] = useState<{ turns: TurnSummary[]; usage: { bytes: number; limit: number } } | null>(null);
  const [chosen, setChosen] = useState<string>('latest');
  const [restore, setRestore] = useState<{ turn: TurnSummary; direction: 'undo' | 'redo' } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick(value => value + 1);
    window.addEventListener(CHECKPOINTS_CHANGED, again);
    return () => window.removeEventListener(CHECKPOINTS_CHANGED, again);
  }, []);
  useEffect(() => {
    let cancelled = false;
    void get<{ turns: TurnSummary[]; usage: { bytes: number; limit: number } }>(url(projectId)).then(reply => { if (!cancelled && reply.ok) setHistory(reply.data); });
    return () => { cancelled = true; };
  }, [projectId, tick]);
  const data = useTurnDiff(projectId, chosen);
  const sum = data ? totals(data.files) : null;

  if (history && history.turns.length === 0) {
    return <p className="text-sm text-muted-foreground" data-testid="ai-changes-empty">No AI change recorded yet. Changes Claude Code makes in the Build terminal appear here, turn by turn.</p>;
  }
  return (
    <div className="grid min-w-0 gap-3" data-testid="ai-changes">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h3 className="font-medium">{chosen === 'latest' ? 'Latest AI change' : `Version ${data?.turn?.number ?? ''}`}</h3>
        {sum ? <span className="text-xs text-muted-foreground" data-testid="ai-change-counts">{sum.changed} file{sum.changed === 1 ? '' : 's'} · <span className="text-success">+{sum.additions}</span> <span className="text-destructive">−{sum.deletions}</span></span> : null}
        {sum?.missing ? <span className="text-xs text-warning">{sum.missing} not captured</span> : null}
        {data?.turn?.state === 'undone' ? <span className="text-xs text-muted-foreground">undone</span> : null}
      </div>
      {data?.turn && shellOnly(data.turn) ? <p className="text-sm text-muted-foreground" data-testid="ai-changes-shell-only">{SHELL_ONLY}</p> : null}
      {data?.files.map(file => (
        file.status === 'not-captured'
          ? <p key={file.path} className="text-xs text-warning"><span className="font-mono">{file.path}</span>: not captured ({file.note}). Its change is not shown and cannot be undone here.</p>
          : file.tooLarge
            ? <p key={file.path} className="text-xs text-muted-foreground"><span className="font-mono">{file.path}</span>: too different to show line by line.</p>
            : file.text
              ? <DiffView key={file.path} path={file.path} text={file.text} label="AI turn" />
              : null
      ))}
      <details className="rounded-md border px-3 py-2 text-sm">
        <summary className="flex cursor-pointer items-center gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"><History className="size-4" aria-hidden />History</summary>
        <p className="mt-2 text-xs text-muted-foreground">AI checkpoints are kept by Axio, outside the repository. They are not Git commits: Git, the index and your commits are unchanged.</p>
        <ol className="mt-2 grid gap-1" aria-label="AI change history">
          {history?.turns.map(turn => (
            <li key={turn.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium">Version {turn.number}</span>
              <span className="text-muted-foreground">{new Date(turn.startedAt).toLocaleString()}</span>
              <span className="text-muted-foreground">{shellOnly(turn) ? 'shell commands only' : `${turn.files.length} file${turn.files.length === 1 ? '' : 's'}`}{turn.state === 'undone' ? ' · undone' : ''}</span>
              <span className="flex-1" />
              <Button type="button" size="sm" variant="ghost" onClick={() => setChosen(turn.id)}>View</Button>
              {turn.ended && !shellOnly(turn) ? (
                turn.state === 'applied'
                  ? <Button type="button" size="sm" variant="ghost" onClick={() => setRestore({ turn, direction: 'undo' })}>Undo</Button>
                  : <Button type="button" size="sm" variant="ghost" onClick={() => setRestore({ turn, direction: 'redo' })}>Redo</Button>
              ) : null}
            </li>
          ))}
        </ol>
        {history ? <p className="mt-2 text-xs text-muted-foreground">Storage: {(history.usage.bytes / 1024).toFixed(0)} KB of {(history.usage.limit / 1024 / 1024).toFixed(0)} MB.</p> : null}
      </details>
      {restore ? <RestoreDialog projectId={projectId} turn={restore.turn} direction={restore.direction} onClose={() => setRestore(null)} /> : null}
    </div>
  );
}

/**
 * The Changes tab: the Git changes (which offer "since the task started" or all), or the
 * latest AI change from Axio's checkpoints (its own diff, even for an untracked file).
 */
export function ChangesModes({ projectId, git }: { projectId: string; git: ReactNode }) {
  // Git changes until the person picks otherwise (or opens View changes on a result card).
  const [mode, setMode] = useState<'ai' | 'git'>(() => (typeof window !== 'undefined' && getPreference(CHANGES_MODE_KEY) === 'ai' ? 'ai' : 'git'));
  useEffect(() => {
    const follow = () => setMode(getPreference(CHANGES_MODE_KEY) === 'ai' ? 'ai' : 'git');
    window.addEventListener(MODE_CHANGED, follow);
    return () => window.removeEventListener(MODE_CHANGED, follow);
  }, []);
  const choose = (next: 'ai' | 'git') => { setMode(next); setPreference(CHANGES_MODE_KEY, next); };
  return (
    <div className="grid min-w-0 gap-3">
      <fieldset className="flex flex-wrap gap-1 text-sm" aria-label="Which changes">
        {([['git', 'Git changes'], ['ai', 'Latest AI change']] as const).map(([value, label]) => (
          <label key={value} className={`cursor-pointer rounded-md border px-2.5 py-1 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${mode === value ? 'border-foreground/40 bg-muted font-medium' : 'text-muted-foreground'}`}>
            <input type="radio" name={`changes-mode-${projectId}`} value={value} checked={mode === value} onChange={() => choose(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </fieldset>
      {mode === 'ai' ? <AiChangesPanel projectId={projectId} /> : git}
    </div>
  );
}
