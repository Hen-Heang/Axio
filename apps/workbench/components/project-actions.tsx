'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { ChevronDown, ExternalLink, Eye, EyeOff, FlaskConical, Loader2, Play, RotateCw, ShieldCheck, Square } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@ax-harness/reference/components/ui/dropdown-menu';
import { Dialog } from '@/components/dialog';
import { Field, TextInput } from '@/components/fields';
import { MoreMenu } from '@/components/icon-button';
import { ErrorState } from '@/components/page';
import { get, send } from '@/lib/client/api';
import { approvalNote, hostLabel, isLive, mainService, type ActionView, type ServiceView } from '@/lib/services-view';
import { LivePreview } from './live-preview';
import { RunningList } from './running-list';
import { announceServices, useServices } from './use-services';

/*
 * A project's everyday actions, in one quiet row: Run (or Stop, Restart and Preview while
 * it runs), then Test, Build and Lint behind More, and Open in the person's own apps.
 *
 * Every command comes from the project's metadata and runs only after the person
 * approved it once, in the dialog below, which shows the exact command, the folder and
 * where it comes from. A command that changed since it was approved asks again. Nothing
 * runs on page load, and Axio stops only what it started.
 */

interface ActionsReply { root: string; actions: ActionView[]; found: string[]; skipped: string[] }
interface App { id: 'files' | 'vscode' | 'idea'; label: string }

export function ApproveDialog({ projectId, action, root, onClose, onApproved }: { projectId: string; action: ActionView | null; root: string; onClose: () => void; onApproved: (action: ActionView) => void }) {
  if (!action) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  // Keyed by the action, so the port and any error start fresh for each command.
  return <ApproveBody key={`${action.id}:${action.digest}`} projectId={projectId} action={action} root={root} onClose={onClose} onApproved={onApproved} />;
}

function ApproveBody({ projectId, action, root, onClose, onApproved }: { projectId: string; action: ActionView; root: string; onClose: () => void; onApproved: (action: ActionView) => void }) {
  const [port, setPort] = useState(action.port ? String(action.port) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const portId = useId();
  const note = approvalNote(action);

  return (
    <Dialog
      open
      onClose={onClose}
      title={action.service ? `Run ${action.display}?` : `${action.label}: ${action.display}?`}
      testId="approve-action"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const ok = await approveAction(projectId, action, port);
              setBusy(false);
              if (ok === true) onApproved(action); else setError(ok);
            }}
          >
            {busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <ShieldCheck aria-hidden />}
            Approve and {action.service ? 'run' : 'start'}
          </Button>
        </>
      )}
    >
      <div className="grid gap-4 text-sm">
        {note ? <p className={action.approval === 'changed' ? 'rounded-md bg-warning/10 px-3 py-2 text-foreground' : 'text-muted-foreground'}>{note}</p> : null}
        <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2">
          <dt className="text-muted-foreground">Command</dt>
          <dd className="font-mono text-xs break-all">{action.display}</dd>
          <dt className="text-muted-foreground">Folder</dt>
          <dd className="font-mono text-xs break-all">{root}</dd>
          <dt className="text-muted-foreground">From</dt>
          <dd className="font-mono text-xs break-all">{action.source}</dd>
        </dl>
        {action.service ? (
          <Field label="Port (optional)" htmlFor={portId} hint="If you know it, Axio checks it is free first and passes it as PORT. Otherwise the port the service announces is used.">
            <TextInput id={portId} inputMode="numeric" placeholder="3000" value={port} onChange={event => setPort(event.target.value.replace(/[^0-9]/g, '').slice(0, 5))} className="w-32" />
          </Field>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Runs without a shell, with Axio’s token and your API keys withheld. Axio stops only what it started.
          {action.service ? '' : ' Its result is shown here but is not verification evidence; use Verify on a task for that.'}
        </p>
        {error ? <ErrorState>{error}</ErrorState> : null}
      </div>
    </Dialog>
  );
}

async function approveAction(projectId: string, action: ActionView, port: string): Promise<true | string> {
  const reply = await send('POST', `/api/projects/${encodeURIComponent(projectId)}/actions`, { actionId: action.id, digest: action.digest, port: port === '' ? null : Number(port) });
  return reply.ok ? true : reply.error;
}

/**
 * `embedPreview` (Personal only) adds the in-page live preview of the project's running
 * service; Work keeps opening it in the browser.
 */
export function ProjectActions({ projectId, embedPreview = false }: { projectId: string; embedPreview?: boolean }) {
  const [showPreview, setShowPreview] = useState(false);
  const [data, setData] = useState<ActionsReply | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [apps, setApps] = useState<App[]>([]);
  const [asking, setAsking] = useState<ActionView | null>(null);
  const [error, setError] = useState<{ text: string; url?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { services } = useServices();

  const load = useCallback(() => get<ActionsReply>(`/api/projects/${encodeURIComponent(projectId)}/actions`).then(reply => {
    if (reply.ok) { setData(reply.data); setLoadError(null); } else setLoadError(reply.error);
  }), [projectId]);

  useEffect(() => {
    let cancelled = false;
    void get<ActionsReply>(`/api/projects/${encodeURIComponent(projectId)}/actions`).then(reply => {
      if (cancelled) return;
      if (reply.ok) setData(reply.data); else setLoadError(reply.error);
    });
    void get<{ apps: App[] }>(`/api/projects/${encodeURIComponent(projectId)}/open`).then(reply => { if (!cancelled && reply.ok) setApps(reply.data.apps); });
    return () => { cancelled = true; };
  }, [projectId]);

  const mine = (services ?? []).filter(service => service.projectId === projectId);
  const main = mainService(mine, projectId);
  const runAction = data?.actions.find(action => action.kind === 'run') ?? null;
  const others = data?.actions.filter(action => action.kind !== 'run') ?? [];

  async function start(action: ActionView) {
    if (action.approval !== 'approved') { setAsking(action); return; }
    setBusy(action.id);
    setError(null);
    const reply = await send<{ service: ServiceView }>('POST', '/api/services', { projectId, actionId: action.id });
    setBusy(null);
    if (!reply.ok) {
      const url = /already in use/.test(reply.error) && action.port ? `http://localhost:${action.port}` : undefined;
      setError(url ? { text: reply.error, url } : { text: reply.error });
      if (/changed|Approve/.test(reply.error)) void load();
    }
    announceServices();
  }

  async function serviceOp(service: ServiceView, op: 'stop' | 'restart') {
    setBusy(service.id);
    setError(null);
    const reply = await send('POST', `/api/services/${service.id}`, { op });
    setBusy(null);
    if (!reply.ok) setError({ text: reply.error });
    announceServices();
  }

  async function open(app: App) {
    setError(null);
    const reply = await send('POST', `/api/projects/${encodeURIComponent(projectId)}/open`, { app: app.id });
    if (!reply.ok) setError({ text: reply.error });
  }

  if (loadError) return <ErrorState>{loadError}</ErrorState>;

  const running = main && isLive(main.state) ? main : null;
  const host = running ? hostLabel(running) : null;

  return (
    <div id="actions" className="grid gap-3" data-testid="project-actions">
      <div role="toolbar" aria-label="Project actions" className="flex flex-wrap items-center gap-2">
        {data === null ? (
          <span className="text-sm text-muted-foreground">Reading the project…</span>
        ) : running ? (
          <>
            {host ? (
              <Button asChild variant="outline" size="sm">
                <a href={running.url!} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />Preview<span className="sr-only"> {host} (opens a new tab)</span></a>
              </Button>
            ) : null}
            {host && embedPreview ? (
              <Button variant="outline" size="sm" aria-pressed={showPreview} onClick={() => setShowPreview(value => !value)}>
                {showPreview ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{showPreview ? 'Close preview' : 'Preview here'}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={busy === running.id || running.state === 'stopping'} onClick={() => void serviceOp(running, 'restart')}><RotateCw aria-hidden />Restart</Button>
            <Button variant="outline" size="sm" disabled={busy === running.id || running.state === 'stopping'} onClick={() => void serviceOp(running, 'stop')}><Square aria-hidden />Stop</Button>
          </>
        ) : runAction ? (
          <Button size="sm" disabled={busy === runAction.id} onClick={() => void start(runAction)} title={runAction.display}>
            {busy === runAction.id ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <Play aria-hidden />}Run
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">No run command found in this project’s metadata.</span>
        )}
        {others.length > 0 ? (
          <span className="flex flex-wrap items-center gap-1">
            {others.filter(action => action.kind === 'test').map(action => (
              <Button key={action.id} variant="ghost" size="sm" disabled={busy === action.id} onClick={() => void start(action)} title={action.display}><FlaskConical aria-hidden />{action.label}</Button>
            ))}
            {others.some(action => action.kind !== 'test') ? (
              <MoreMenu label="More commands" compact>
                <DropdownMenuLabel>Commands</DropdownMenuLabel>
                {others.filter(action => action.kind !== 'test').map(action => (
                  <DropdownMenuItem key={action.id} onSelect={() => void start(action)}>
                    {action.label}<span className="ml-auto pl-3 font-mono text-xs text-muted-foreground">{action.display}</span>
                  </DropdownMenuItem>
                ))}
              </MoreMenu>
            ) : null}
          </span>
        ) : null}
        {apps.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground">Open in<ChevronDown aria-hidden /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {apps.map(app => <DropdownMenuItem key={app.id} onSelect={() => void open(app)}>{app.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {error ? (
        <ErrorState action={error.url ? <a className="underline underline-offset-4" href={error.url} target="_blank" rel="noreferrer">Open {error.url.replace('http://', '')}</a> : undefined}>{error.text}</ErrorState>
      ) : null}
      {embedPreview && showPreview && running && host ? <LivePreview candidates={[{ service: running, name: 'this project' }]} /> : null}
      {mine.length > 0 ? <RunningList services={mine} showProject={false} controlsHiddenFor={running?.id ?? null} /> : null}
      {data && data.actions.length === 0 && data.found.length === 0 ? (
        <p className="text-xs text-muted-foreground">Axio found no package.json, Gradle or Maven build here. You can still open a terminal from a task.</p>
      ) : null}
      {data ? (
        <ApproveDialog
          projectId={projectId}
          action={asking}
          root={data.root}
          onClose={() => setAsking(null)}
          onApproved={action => { setAsking(null); void load().then(() => start({ ...action, approval: 'approved' })); }}
        />
      ) : null}
    </div>
  );
}
