'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, RotateCw, ScrollText, Square, X } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { IconButton } from '@/components/icon-button';
import { ErrorState, StatusIndicator } from '@/components/page';
import { get, send } from '@/lib/client/api';
import { formatElapsed } from '@/lib/format';
import { hostLabel, isLive, stateLabel, type ServiceView } from '@/lib/services-view';
import { announceServices, useServices } from './use-services';

/*
 * Services and commands Axio started, one quiet row each: state, what it is, where it
 * answers (only a confirmed port), how long it has run, and the few actions that apply.
 * Logs open under the row and are read from memory; nothing is written anywhere.
 */

function Uptime({ service }: { service: ServiceView }) {
  const [now, setNow] = useState(() => Date.now());
  const live = isLive(service.state);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  const end = service.endedAt ? new Date(service.endedAt).getTime() : now;
  return <span className="tabular-nums">{formatElapsed(end - new Date(service.startedAt).getTime())}</span>;
}

export function ServiceLogs({ id, live }: { id: string; live: boolean }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = () => void get<{ logs: string }>(`/api/services/${id}`).then(reply => { if (!cancelled && reply.ok) setText(reply.data.logs); });
    read();
    const timer = live ? window.setInterval(read, 2000) : null;
    return () => { cancelled = true; if (timer) window.clearInterval(timer); };
  }, [id, live]);
  return (
    <pre
      aria-label="Log output"
      tabIndex={0}
      className="max-h-72 overflow-auto rounded-md bg-muted/50 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {text === null ? 'Loading…' : text || 'No output yet.'}
    </pre>
  );
}

export function ServiceRow({ service, showProject = true, controls = true }: { service: ServiceView; showProject?: boolean; controls?: boolean }) {
  const [logs, setLogs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { label, tone } = stateLabel(service);
  const host = hostLabel(service);
  const live = isLive(service.state);

  async function act(op: 'stop' | 'restart' | 'dismiss') {
    setBusy(true);
    setError(null);
    const reply = await send('POST', `/api/services/${service.id}`, { op });
    setBusy(false);
    if (!reply.ok) setError(reply.error);
    announceServices();
  }

  return (
    <li className="grid gap-2 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusIndicator tone={tone} className="w-24 shrink-0">{label}</StatusIndicator>
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-sm font-medium">{showProject && service.projectName ? service.projectName : service.label}</span>
          <span className="truncate text-xs text-muted-foreground">
            {showProject && service.projectName ? `${service.label} · ` : ''}<span className="font-mono">{service.display}</span>
          </span>
        </span>
        {host ? (
          <a href={service.url!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm font-mono text-xs text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {host}<ExternalLink className="size-3" aria-hidden /><span className="sr-only">(opens a new tab)</span>
          </a>
        ) : null}
        <span className="text-xs text-muted-foreground"><Uptime service={service} /></span>
        <span className="flex items-center gap-0.5">
          <IconButton label={logs ? 'Hide logs' : 'Show logs'} aria-expanded={logs} onClick={() => setLogs(value => !value)} compact><ScrollText /></IconButton>
          {!controls ? null : live ? (
            <>
              {service.service ? <IconButton label="Restart" onClick={() => void act('restart')} disabled={busy || service.state === 'stopping'} compact><RotateCw /></IconButton> : null}
              <IconButton label="Stop" onClick={() => void act('stop')} disabled={busy || service.state === 'stopping'} compact><Square /></IconButton>
            </>
          ) : (
            <IconButton label="Remove from list" onClick={() => void act('dismiss')} disabled={busy} compact><X /></IconButton>
          )}
        </span>
      </div>
      {service.message ? <p className={cn('text-xs', service.state === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{service.message}</p> : null}
      {error ? <ErrorState>{error}</ErrorState> : null}
      {logs ? <ServiceLogs id={service.id} live={live} /> : null}
    </li>
  );
}

export function RunningList({ services, showProject = true, empty, controlsHiddenFor }: { services: ServiceView[]; showProject?: boolean; empty?: ReactNode; controlsHiddenFor?: string | null }) {
  if (services.length === 0) return <>{empty ?? null}</>;
  return (
    <ul aria-label="Running services" className="divide-y divide-border/60">
      {services.map(service => <ServiceRow key={service.id} service={service} showProject={showProject} controls={service.id !== controlsHiddenFor} />)}
    </ul>
  );
}

/** Home's section: only when something runs or has just ended. */
export function RunningSummary({ services }: { services: ServiceView[] }) {
  const recent = services.filter(service => isLive(service.state) || service.state === 'failed').slice(0, 5);
  if (recent.length === 0) return null;
  return (
    <section aria-labelledby="running-heading" className="grid gap-1">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id="running-heading" className="text-section-title">Running</h2>
        <Link href="/running" className="rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">View all</Link>
      </div>
      <RunningList services={recent} />
    </section>
  );
}

/** Home's Running section, read on the client: shown only when a service runs or just failed. */
export function HomeRunning() {
  const { services } = useServices();
  return services ? <RunningSummary services={services} /> : null;
}
