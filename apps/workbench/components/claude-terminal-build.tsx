'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Eye, FileDiff, RotateCw, Square, SquareTerminal } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { setPreference } from '@/components/shell/preferences';
import { openSide } from '@/components/side-panel';
import { TERMINAL_DOCK_KEY } from '@/components/workspace-views';
import { announceTerminals, startBuildTerminal, type TerminalSummary } from '@/components/use-task-terminals';
import { get, preview, send } from '@/lib/client/api';
import { TERMINALS_CHANGED } from '@/lib/terminal-session';

/*
 * An implementation built in the Claude Code Terminal: the person's own interactive
 * Claude Code, opened by Axio with the approved prompt and no permission flag. This
 * panel says so honestly: Claude Code's activity and its permission questions are in
 * the terminal, where the person answers them; Axio answers none, parses nothing from
 * the terminal's text, and never calls the build finished by itself. When Claude Code
 * exits, the person reviews the changes and the preview, and says when it is done.
 */

export interface BuildRecord { sessionId: string; openedAt: string; opened: number; finishedAt: string | null }

export function useBuildRecord(taskId: string, enabled: boolean) {
  const [build, setBuild] = useState<BuildRecord | null>(null);
  const [loaded, setLoaded] = useState(!enabled);
  const reload = useCallback(async () => {
    const reply = await get<{ build: BuildRecord | null }>(`/api/terminals/claude-build?taskId=${encodeURIComponent(taskId)}`);
    if (reply.ok) setBuild(reply.data.build);
    setLoaded(true);
  }, [taskId]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void get<{ build: BuildRecord | null }>(`/api/terminals/claude-build?taskId=${encodeURIComponent(taskId)}`).then(reply => {
      if (cancelled) return;
      if (reply.ok) setBuild(reply.data.build);
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [taskId, enabled]);
  return { build, loaded, reload, setBuild };
}

/** The task's build terminal, as the server lists it now; re-read whenever terminals change. */
function useBuildTerminal(taskId: string): TerminalSummary | null | undefined {
  const [terminal, setTerminal] = useState<TerminalSummary | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const read = () => get<{ terminals: TerminalSummary[] }>(`/api/terminals?taskId=${encodeURIComponent(taskId)}`).then(reply => {
      if (!cancelled && reply.ok) setTerminal(reply.data.terminals.find(item => item.kind === 'build') ?? null);
    });
    void read();
    window.addEventListener(TERMINALS_CHANGED, read);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void read(); }, 3000);
    return () => { cancelled = true; window.removeEventListener(TERMINALS_CHANGED, read); window.clearInterval(timer); };
  }, [taskId]);
  return terminal;
}

export function ClaudeTerminalBuild({
  taskId, build, onFinished, onChanged,
}: {
  taskId: string;
  build: BuildRecord;
  /** The person said the build is done: the conversation's turn is closed with their words. */
  onFinished: () => Promise<void>;
  onChanged: () => void;
}) {
  const terminal = useBuildTerminal(taskId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const running = terminal?.status === 'running';
  const exited = terminal?.status === 'exited';

  function showTerminal() {
    setPreference(TERMINAL_DOCK_KEY, 'open');
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>('#workspace-view-terminal [data-terminal]:not([hidden]) textarea')?.focus());
  }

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
    setPreference(TERMINAL_DOCK_KEY, 'open');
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

  const state = build.finishedAt
    ? { label: 'Marked done by you', detail: 'Review the changes, preview the result, and commit what you want to keep.' }
    : terminal === undefined
      ? { label: 'Checking the terminal…', detail: '' }
      : running
        ? { label: 'Claude Code is running', detail: 'Its activity and every permission question are in the terminal below. Answer them there; Axio answers none and types nothing.' }
        : exited
          ? { label: terminal.stopped ? 'Stopped' : `Claude Code exited${terminal.exitCode === null ? '' : ` (code ${terminal.exitCode})`}`, detail: 'Axio does not decide from the terminal whether the work is complete. Review the changes and the preview, then mark it done or build again.' }
          : { label: 'The terminal is closed', detail: 'The Claude Code Terminal is no longer open (closed, or Axio restarted). Build again to reopen it with the same approved prompt.' };

  return (
    <section aria-label="Claude Code Terminal" className="grid gap-2 rounded-xl border bg-card p-3 text-sm shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <SquareTerminal className="size-4 text-muted-foreground" aria-hidden />
        <h3 className="font-medium">Claude Code Terminal</h3>
        <span role="status" aria-live="polite" className="text-xs text-muted-foreground" data-testid="build-state">· {state.label}</span>
      </div>
      {state.detail ? <p className="text-xs text-muted-foreground">{state.detail}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <>
            <Button type="button" size="sm" variant="outline" onClick={showTerminal}><SquareTerminal aria-hidden />Show terminal</Button>
            <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => void stop()} disabled={busy}><Square className="size-3 fill-current" aria-hidden />Stop</Button>
          </>
        ) : null}
        {!running && terminal !== undefined ? (
          <Button type="button" size="sm" variant="outline" onClick={() => void retry()} disabled={busy}><RotateCw aria-hidden />{build.finishedAt ? 'Build again' : 'Retry build'}</Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" onClick={() => openSide('preview')}><Eye aria-hidden />Preview</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => openSide('changes')}><FileDiff aria-hidden />Review changes</Button>
        {!build.finishedAt && !running && terminal !== undefined ? (
          <Button type="button" size="sm" onClick={() => void finish()} disabled={busy}><CheckCircle2 aria-hidden />Mark build done</Button>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </section>
  );
}
