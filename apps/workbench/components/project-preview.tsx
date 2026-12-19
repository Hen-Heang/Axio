'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { LivePreview } from '@/components/live-preview';
import { announceServices } from '@/components/use-services';
import { get, send } from '@/lib/client/api';
import type { ServiceView } from '@/lib/services-view';

/*
 * The preview of one Personal project, whichever way it can be shown
 * (GET /api/projects/[id]/preview):
 * - service: a service Axio started is running: the frame shows it;
 * - static: no run command and an index.html: Axio serves the files itself (no process);
 * - command: the project has a run command: started only once the person approved it;
 * - none: why there is nothing to show yet.
 * It asks again when the window regains focus, and every few seconds while nothing is
 * running, so a Build that writes index.html makes the preview available (and, with
 * `autoStart`, starts it). A running static preview reloads when its files change.
 */

export type PreviewStrategy =
  | { strategy: 'service'; reason: string; service: ServiceView }
  | { strategy: 'static'; reason: string; service?: ServiceView; version?: string | null }
  | { strategy: 'command'; reason: string; command: { actionId: string; label: string; display: string; approved: boolean } }
  | { strategy: 'none'; reason: string };

const IDLE_POLL_MS = 3_000;
const SERVICE_POLL_MS = 5_000;
const VERSION_POLL_MS = 1_500;

const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

export function ProjectPreview({ projectId, autoStart = false, staticOnly = false, fill = false }: {
  projectId: string;
  autoStart?: boolean;
  /** Fill the container's height (the side panel). */
  fill?: boolean;
  /** Render only the static strategy (the project page, where Project actions show the rest). */
  staticOnly?: boolean;
}) {
  const [state, setState] = useState<PreviewStrategy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  // Started once by itself at most: after a stop or a failure, only a click starts it again.
  const autoTried = useRef(false);
  const base = `/api/projects/${encodeURIComponent(projectId)}/preview`;

  const load = useCallback(() => get<PreviewStrategy>(base).then(reply => {
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setError(null);
    setState(reply.data);
    if (reply.data.strategy === 'static') setVersion(reply.data.version ?? null);
  }), [base]);

  const startStatic = useCallback(async () => {
    autoTried.current = true;
    setBusy(true);
    const reply = await send<{ service: ServiceView }>('POST', base, { op: 'start' });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setAnnouncement('Preview started.');
    announceServices();
    await load();
  }, [base, load]);

  const startCommand = async (actionId: string) => {
    setBusy(true);
    const reply = await send<{ service: ServiceView }>('POST', '/api/services', { projectId, actionId });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setAnnouncement('Starting. The preview opens once its port answers.');
    announceServices();
    await load();
  };

  const stop = async (service: ServiceView) => {
    // The same stop route as every service Axio started; a static preview has no process.
    autoTried.current = true;
    const reply = await send('POST', `/api/services/${encodeURIComponent(service.id)}`, { op: 'stop' });
    if (!reply.ok) setError(reply.error);
    else setAnnouncement('Preview stopped.');
    announceServices();
    await load();
  };

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  const staticRunning = state?.strategy === 'static' && Boolean(state.service);
  const kind = state?.strategy ?? null;

  // Ask again while nothing is shown (or a started service is awaited); less often while one runs.
  useEffect(() => {
    if (kind === null || staticRunning) return;
    const timer = window.setInterval(() => { if (visible()) void load(); }, kind === 'service' ? SERVICE_POLL_MS : IDLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [kind, staticRunning, load]);

  // A running static preview: follow its change token, so the frame reloads when files change.
  useEffect(() => {
    if (!staticRunning) return;
    const timer = window.setInterval(() => {
      if (!visible()) return;
      void get<{ running: boolean; version: string | null }>(`${base}?only=version`).then(reply => {
        if (!reply.ok) return;
        if (!reply.data.running) void load();
        else setVersion(reply.data.version);
      });
    }, VERSION_POLL_MS);
    return () => window.clearInterval(timer);
  }, [staticRunning, base, load]);

  useEffect(() => {
    if (autoStart && !autoTried.current && !busy && state?.strategy === 'static' && !state.service) void startStatic();
  }, [autoStart, busy, state, startStatic]);

  if (staticOnly && state?.strategy !== 'static') return null;

  return (
    <section className={fill ? 'flex h-full min-h-0 min-w-0 flex-col gap-2' : 'grid min-w-0 gap-2'} aria-label="Project preview" data-testid="project-preview" data-strategy={state?.strategy ?? 'loading'}>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      {state === null ? (
        error ? null : <p className="text-sm text-muted-foreground" role="status">Checking how this project can be previewed…</p>
      ) : state.strategy === 'service' ? (
        <LivePreview candidates={[{ service: state.service, name: state.service.projectName ?? 'this project' }]} onStop={stop} fill={fill} />
      ) : state.strategy === 'static' ? (
        state.service ? (
          <LivePreview candidates={[{ service: state.service, name: state.service.projectName ?? 'this project' }]} version={version} onStop={stop} fill={fill} />
        ) : (
          <div className="grid gap-2 rounded-md border border-dashed p-4 text-sm">
            <p className="font-medium">Ready to preview</p>
            <p className="text-muted-foreground">{state.reason} Nothing from the project runs: Axio serves only the files Git lists, on this computer.</p>
            <div><Button size="sm" disabled={busy} onClick={() => void startStatic()}><Play aria-hidden />{busy ? 'Starting…' : 'Start preview'}</Button></div>
          </div>
        )
      ) : state.strategy === 'command' ? (
        <div className="grid gap-2 rounded-md border border-dashed p-4 text-sm">
          <p className="font-medium">{state.command.approved ? 'Not running' : 'Approve the run command first'}</p>
          <p className="min-w-0 break-words text-muted-foreground">{state.reason}</p>
          {state.command.approved ? (
            <div><Button size="sm" disabled={busy} onClick={() => void startCommand(state.command.actionId)}><Play aria-hidden />{busy ? 'Starting…' : `Start ${state.command.label}`}</Button></div>
          ) : (
            <p><Link href={`/projects/${encodeURIComponent(projectId)}`} className="text-sm font-medium underline underline-offset-4">Review commands on the project page</Link></p>
          )}
        </div>
      ) : (
        <div className="grid gap-1 rounded-md border border-dashed p-4 text-sm" data-testid="project-preview-none">
          <p className="font-medium">Nothing to preview yet</p>
          <p className="text-muted-foreground">{state.reason}</p>
        </div>
      )}
    </section>
  );
}
