'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Eye, FileDiff, RotateCw, Square, SquareTerminal } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { openSide } from '@/components/side-panel';
import { openDock } from '@/components/workspace-views';
import { announceTerminals, startBuildTerminal } from '@/components/use-task-terminals';
import { get, preview, send } from '@/lib/client/api';
import { TERMINALS_CHANGED } from '@/lib/terminal-session';
import { activityLabel, turnSettled, type TurnView } from '@/lib/build-activity';

/*
 * An implementation built in the Claude Code Terminal: the person's own interactive
 * Claude Code, opened by Axio with the approved prompt and no permission flag. This
 * panel says so honestly: Claude Code's activity and its permission questions are in
 * the terminal, where the person answers them; Axio answers none, parses nothing from
 * the terminal's text, and never calls the build finished by itself. When Claude Code
 * exits, the person reviews the changes and the preview, and says when it is done.
 */

export interface BuildRecord { sessionId: string; openedAt: string; opened: number; finishedAt: string | null }

/** The two domains the server reports for a task's Build terminal, kept apart. */
export interface BuildActivity extends TurnView {
  process: 'running' | 'exited' | 'stopped' | 'closed';
  terminalId: string | null;
  exitCode: number | null;
}

interface BuildReply { build: BuildRecord | null; activity?: BuildActivity }

/**
 * The task's build record and its terminal's activity, from one route: read on load, when
 * terminals change, and every 2 s while the page is visible and a terminal is open. One
 * poll for the whole page: the conversation, the header and the panel share it.
 */
export function useBuildRecord(taskId: string, enabled: boolean) {
  const [build, setBuild] = useState<BuildRecord | null>(null);
  const [activity, setActivity] = useState<BuildActivity | null>(null);
  const [loaded, setLoaded] = useState(!enabled);
  const url = `/api/terminals/claude-build?taskId=${encodeURIComponent(taskId)}`;
  const reload = useCallback(async () => {
    const reply = await get<BuildReply>(url);
    if (reply.ok) { setBuild(reply.data.build); setActivity(reply.data.activity ?? null); }
    setLoaded(true);
  }, [url]);
  const live = enabled && Boolean(build) && activity?.process === 'running';
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const read = () => get<BuildReply>(url).then(reply => {
      if (cancelled) return;
      if (reply.ok) { setBuild(reply.data.build); setActivity(reply.data.activity ?? null); }
      setLoaded(true);
    });
    void read();
    window.addEventListener(TERMINALS_CHANGED, read);
    return () => { cancelled = true; window.removeEventListener(TERMINALS_CHANGED, read); };
  }, [url, enabled]);
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void get<BuildReply>(url).then(reply => { if (!cancelled && reply.ok) { setBuild(reply.data.build); setActivity(reply.data.activity ?? null); } });
    }, 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [url, live]);
  return { build, activity, loaded, reload, setBuild };
}

const TONE_CLASS: Record<ReturnType<typeof activityLabel>['tone'], string> = {
  neutral: 'border-muted-foreground/60',
  active: 'border-sky-500',
  attention: 'border-amber-500 bg-amber-500',
  done: 'border-emerald-500 bg-emerald-500',
  error: 'border-destructive bg-destructive',
  muted: 'border-muted-foreground/40 bg-muted-foreground/40',
};

function elapsed(since: number | null, now: number): string {
  if (!since) return '';
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/**
 * Claude Code's turn, compact: a shape and a word (never colour alone), animated only while
 * hooks say a turn is in progress, and still under reduced motion. "Unknown" when there is
 * no signal: a live process is never shown as working.
 */
export function AiStatus({ activity, className }: { activity: BuildActivity | null; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  const turn = activity?.turn ?? 'no-signal';
  const process = activity?.process ?? 'unknown';
  const view = activityLabel(turn, process);
  useEffect(() => {
    if (!view.animate) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [view.animate]);
  const time = view.animate ? elapsed(activity?.since ?? null, now) : '';
  const tool = turn === 'working' || turn === 'waiting-approval' ? activity?.tool : null;
  const text = `${view.label}${tool ? ` · ${tool}` : ''}${time ? ` · ${time}` : ''}`;
  return (
    <span role="status" aria-live="polite" aria-label={`Claude Code: ${view.label}${tool ? ` · ${tool}` : ''}`} data-testid="ai-status" data-turn={turn} data-process={process} className={`inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground ${className ?? ''}`}>
      {turn === 'ready' && process === 'running'
        ? <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        : <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full border-2 ${TONE_CLASS[view.tone]} ${view.animate ? 'border-t-transparent motion-safe:animate-spin' : ''}`} />}
      <span className="truncate">{text}</span>
    </span>
  );
}

export function ClaudeTerminalBuild({
  taskId, build, activity, onFinished, onChanged,
}: {
  taskId: string;
  build: BuildRecord;
  activity: BuildActivity | null;
  /** The person said the build is done: the conversation's turn is closed with their words. */
  onFinished: () => Promise<void>;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const terminal = activity && activity.terminalId ? { id: activity.terminalId } : activity ? null : undefined;
  const running = activity?.process === 'running';
  const turn = activity?.turn ?? 'no-signal';
  const settled = turnSettled(turn);

  async function stop() {
    if (!terminal) return;
    setBusy(true);
    setError(null);
    const reply = await preview<unknown>(`/api/terminals/${terminal.id}/stop`, {});
    setBusy(false);
    if (!reply.ok) setError(reply.error);
    announceTerminals();
  }

  async function retry() {
    setBusy(true);
    setError(null);
    // A finished terminal is closed first: one Claude Code per task.
    if (terminal) await preview<unknown>(`/api/terminals/${terminal.id}/close`, {});
    openDock('auto');
    const result = await startBuildTerminal(taskId);
    setBusy(false);
    if (!result.ok) setError(result.error);
    onChanged();
  }

  async function finish() {
    setBusy(true);
    setError(null);
    const reply = await send<unknown>('PATCH', '/api/terminals/claude-build', { taskId, op: 'finished' });
    if (!reply.ok) { setBusy(false); setError(reply.error); return; }
    await onFinished();
    setBusy(false);
    onChanged();
  }

  // Words for what the person can do now. The turn comes from Claude Code's hooks, the
  // process from the terminal; neither is read from the terminal's text.
  const detail = build.finishedAt
    ? 'Review the changes, preview the result, and commit what you want to keep.'
    : activity === null
      ? ''
      : !running
        ? activity.process === 'closed'
          ? 'The terminal is closed. Build again to reopen it with the same approved prompt.'
          : 'Review the changes and the preview, then mark it done or build again.'
        : turn === 'waiting-approval' || turn === 'waiting-input'
          ? 'Claude Code is asking in the terminal. Answer there; Axio answers nothing.'
          : turn === 'no-signal'
            ? 'Claude Code’s activity is not reported yet (for example, its folder-trust question). Check the terminal.'
            : turn === 'ready'
              ? 'Type your next request in the terminal, or review the result.'
              : '';
  return (
    <section aria-label="Claude Code Terminal" className="grid gap-2 rounded-xl border bg-card p-3 text-sm shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <SquareTerminal className="size-4 text-muted-foreground" aria-hidden />
        <h3 className="font-medium">Claude Code Terminal</h3>
        {build.finishedAt
          ? <span role="status" className="text-xs text-muted-foreground" data-testid="build-state">· Marked done by you</span>
          : <span data-testid="build-state" className="min-w-0"><AiStatus activity={activity} /></span>}
      </div>
      {detail ? <p className="text-xs text-muted-foreground">{detail}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <>
            <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => void stop()} disabled={busy}><Square className="size-3 fill-current" aria-hidden />Stop</Button>
          </>
        ) : null}
        {!running && terminal !== undefined ? (
          <Button type="button" size="sm" variant="outline" onClick={() => void retry()} disabled={busy}><RotateCw aria-hidden />{build.finishedAt ? 'Build again' : 'Retry build'}</Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" onClick={() => openSide('preview')}><Eye aria-hidden />Preview</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => openSide('changes')}><FileDiff aria-hidden />Review changes</Button>
        {!build.finishedAt && (!running || settled) && terminal !== undefined ? (
          <Button type="button" size="sm" onClick={() => void finish()} disabled={busy}><CheckCircle2 aria-hidden />Mark build done</Button>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </section>
  );
}
