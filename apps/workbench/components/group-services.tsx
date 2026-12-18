'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Play, RotateCw, ScrollText, Settings2, Square } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { DropdownMenuItem } from '@ax-harness/reference/components/ui/dropdown-menu';
import { CopyButton } from '@/components/copy-button';
import { Dialog } from '@/components/dialog';
import { Field, FormError, Select, TextInput } from '@/components/fields';
import { IconButton, MoreMenu } from '@/components/icon-button';
import { LivePreview } from '@/components/live-preview';
import { StatusIndicator } from '@/components/page';
import { ServiceLogs } from '@/components/running-list';
import { announceServices, SERVICES_CHANGED } from '@/components/use-services';
import { get, send } from '@/lib/client/api';
import type { GroupMemberView, GroupView } from '@/lib/group-types';
import { MODE_CHANGED } from '@/lib/mode';
import type { Readiness } from '@/lib/readiness';
import { hostLabel, isLive, stateLabel, type ServiceView, type Tone } from '@/lib/services-view';

export interface RunChoice { id: string; label: string; display: string; approved: boolean }

interface RunStep { projectId: string; name: string; state: string; message: string | null }
interface GroupRunView { op: 'start' | 'stop' | 'restart'; steps: RunStep[]; finishedAt: string | null }
interface Snapshot { services: ServiceView[]; run: GroupRunView | null; busy: boolean }

const STEP_WORDS: Record<string, { label: string; tone: Tone }> = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  starting: { label: 'Starting', tone: 'running' },
  ready: { label: 'Ready', tone: 'success' },
  'already-running': { label: 'Already running', tone: 'success' },
  'not-ready': { label: 'Not ready', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
  skipped: { label: 'Not started', tone: 'warning' },
  'not-configured': { label: 'No command set', tone: 'neutral' },
  stopping: { label: 'Stopping', tone: 'neutral' },
  stopped: { label: 'Stopped', tone: 'neutral' },
  'not-running': { label: 'Was not running', tone: 'neutral' },
};

/** The group's services, polled while something is live or an operation runs, never while the tab is hidden. */
function useGroupServices(groupId: string) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    void get<Snapshot>(`/api/groups/${groupId}/services`).then(reply => {
      if (reply.ok) { setSnapshot(reply.data); setError(null); } else setError(reply.error);
    });
  }, [groupId]);
  const active = Boolean(snapshot?.busy || snapshot?.services.some(service => isLive(service.state) && (service.state !== 'running' || service.ready === false)));
  const live = Boolean(snapshot?.services.some(service => isLive(service.state)));
  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, active ? 1000 : live ? 3000 : 10_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener(SERVICES_CHANGED, refresh);
    window.addEventListener(MODE_CHANGED, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(SERVICES_CHANGED, refresh);
      window.removeEventListener(MODE_CHANGED, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, active, live]);
  return { snapshot, error, refresh };
}

function memberService(member: GroupMemberView, services: ServiceView[]): ServiceView | null {
  const actionId = member.service?.actionId;
  const mine = services.filter(service => service.projectId === member.projectId && service.service && (!actionId || service.actionId === actionId));
  return mine.find(service => isLive(service.state)) ?? mine[0] ?? null;
}

function readinessText(readiness: Readiness | undefined): string {
  switch (readiness?.kind) {
    case 'http': return `ready when ${readiness.path} answers`;
    case 'log': return `ready when the log shows “${readiness.text}”`;
    case 'manual': return 'ready when you confirm it';
    default: return 'ready when its port answers';
  }
}

/**
 * Start, stop and preview the group's services together. Each repository runs only the
 * command the person approved on its project page; this section picks which one, what it
 * waits for, and how readiness is judged. A closed preview loads nothing.
 */
export function GroupServices({ group, runChoices }: { group: GroupView; runChoices: Record<string, RunChoice[]> }) {
  const router = useRouter();
  const { snapshot, error: readError, refresh } = useGroupServices(group.id);
  const [error, setError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [editing, setEditing] = useState<GroupMemberView | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const services = snapshot?.services ?? [];
  const configured = group.members.filter(member => member.service?.actionId);
  const anyLive = group.members.some(member => { const service = memberService(member, services); return service ? isLive(service.state) : false; });
  const busy = posting || Boolean(snapshot?.busy);

  const operate = async (op: 'start' | 'stop' | 'restart', projectIds?: string[]) => {
    setPosting(true);
    setError(null);
    const reply = await send('POST', `/api/groups/${group.id}/services`, projectIds ? { op, projectIds } : { op });
    setPosting(false);
    if (!reply.ok) setError(reply.error);
    refresh();
    announceServices();
  };

  const confirmReady = async (service: ServiceView) => {
    const reply = await send('POST', `/api/services/${service.id}`, { op: 'ready' });
    if (!reply.ok) setError(reply.error);
    refresh();
  };

  const previewCandidates = group.members.flatMap(member => {
    const service = memberService(member, services);
    return service && isLive(service.state) && service.portConfirmed && service.url ? [{ service, name: member.name }] : [];
  });
  const defaultPreview = previewCandidates.find(candidate => candidate.service.projectId === group.previewProjectId)?.service.id ?? null;
  const steps = new Map((snapshot?.run?.steps ?? []).map(step => [step.projectId, step]));

  return (
    <section aria-labelledby="group-services-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="group-services-heading" className="text-sm font-semibold">Services</h2>
        <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Group services">
          <Button type="button" size="sm" disabled={busy || group.archived || configured.length === 0} onClick={() => void operate('start')}><Play aria-hidden />Start all</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || !anyLive} onClick={() => void operate('stop')}><Square aria-hidden />Stop all</Button>
          <Button type="button" size="sm" variant="ghost" aria-pressed={previewOpen} disabled={previewCandidates.length === 0 && !previewOpen} onClick={() => setPreviewOpen(value => !value)}>
            {previewOpen ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{previewOpen ? 'Close preview' : 'Preview'}
          </Button>
          <MoreMenu label="More for group services">
            <DropdownMenuItem disabled={busy || !anyLive} onSelect={() => void operate('restart')}><RotateCw aria-hidden />Restart all</DropdownMenuItem>
          </MoreMenu>
        </div>
      </div>
      <FormError message={error ?? readError} />
      {snapshot?.busy ? <p role="status" className="text-xs text-muted-foreground">{snapshot.run?.op === 'stop' ? 'Stopping' : snapshot.run?.op === 'restart' ? 'Restarting' : 'Starting'} in order, waiting for each to be ready…</p> : null}

      {group.members.length === 0 ? <p className="text-sm text-muted-foreground">Add repositories to run them together.</p> : (
        <ul aria-label="Group services" className="grid divide-y divide-border/60 rounded-md border">
          {group.members.map(member => {
            const service = memberService(member, services);
            const live = service ? isLive(service.state) : false;
            const step = steps.get(member.projectId);
            const choice = (runChoices[member.projectId] ?? []).find(item => item.id === member.service?.actionId);
            const word = !member.service?.actionId ? { label: 'No command set', tone: 'neutral' as Tone }
              : service && (live || !step) ? stateLabel(service)
                : step ? STEP_WORDS[step.state] ?? { label: step.state, tone: 'neutral' as Tone } : { label: 'Stopped', tone: 'neutral' as Tone };
            const host = service && live ? hostLabel(service) : null;
            const waitsOn = (member.service?.dependsOn ?? []).map(id => group.members.find(entry => entry.projectId === id)?.name).filter(Boolean);
            return (
              <li key={member.projectId} data-service-member={member.projectId} className="grid gap-2 px-3 py-2.5">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <StatusIndicator tone={word.tone} className="min-w-28 shrink-0">{word.label}</StatusIndicator>
                    <span className="grid min-w-0 gap-0.5">
                      <span className="truncate text-sm font-medium">{member.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {choice ? <span className="font-mono">{choice.display}</span> : member.service?.actionId ? 'Its command is no longer offered or approved.' : 'No run command yet: choose one in its service settings.'}
                        {member.service?.actionId ? ` · ${readinessText(member.service.readiness)}` : ''}
                        {waitsOn.length ? ` · after ${waitsOn.join(', ')}` : ''}
                      </span>
                    </span>
                    {host ? <a href={service!.url!} target="_blank" rel="noreferrer" className="font-mono text-xs underline-offset-2 hover:underline">{host}</a> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {live ? (
                      <>
                        {service!.readiness === 'manual' && !service!.ready && service!.state !== 'stopping' ? <Button type="button" size="sm" variant="outline" onClick={() => void confirmReady(service!)}>Mark ready</Button> : null}
                        <IconButton label={`Stop ${member.name}`} compact disabled={busy || service!.state === 'stopping'} onClick={() => void operate('stop', [member.projectId])}><Square aria-hidden /></IconButton>
                        <IconButton label={`Restart ${member.name}`} compact disabled={busy || service!.state === 'stopping'} onClick={() => void operate('restart', [member.projectId])}><RotateCw aria-hidden /></IconButton>
                        {service!.url ? <CopyButton value={service!.url} label={`Copy address of ${member.name}`} /> : null}
                      </>
                    ) : (
                      <IconButton label={`Start ${member.name}`} compact disabled={busy || group.archived || !member.service?.actionId} onClick={() => void operate('start', [member.projectId])}><Play aria-hidden /></IconButton>
                    )}
                    {service ? <IconButton label={logsFor === member.projectId ? `Hide logs of ${member.name}` : `Show logs of ${member.name}`} aria-expanded={logsFor === member.projectId} compact onClick={() => setLogsFor(value => value === member.projectId ? null : member.projectId)}><ScrollText aria-hidden /></IconButton> : null}
                    <IconButton label={`Service settings of ${member.name}`} compact disabled={busy} onClick={() => setEditing(member)}><Settings2 aria-hidden /></IconButton>
                  </div>
                </div>
                {step?.message && (!service || !live || step.state === 'not-ready') ? <p className="text-xs text-muted-foreground">{step.message}</p> : service?.message && live ? <p className="text-xs text-muted-foreground">{service.message}</p> : null}
                {logsFor === member.projectId && service ? <ServiceLogs id={service.id} live={live} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Start all runs each repository’s approved command after the ones it depends on are ready, at most two starting at once. Stop all stops only what Axio started, dependents first. Nothing restarts on its own.
      </p>

      {previewOpen ? (
        previewCandidates.length > 0
          ? <LivePreview candidates={previewCandidates} defaultServiceId={defaultPreview} />
          : <p className="text-sm text-muted-foreground">Nothing to preview: no service of this group has a confirmed address.</p>
      ) : null}

      {editing ? (
        <ServiceSettings
          key={editing.projectId}
          group={group}
          member={editing}
          choices={runChoices[editing.projectId] ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); router.refresh(); }}
        />
      ) : null}
    </section>
  );
}

function ServiceSettings({ group, member, choices, onClose, onSaved }: { group: GroupView; member: GroupMemberView; choices: RunChoice[]; onClose: () => void; onSaved: () => void }) {
  const current = member.service;
  const [actionId, setActionId] = useState(current?.actionId ?? choices.find(choice => choice.approved)?.id ?? '');
  const [dependsOn, setDependsOn] = useState<string[]>(current?.dependsOn ?? []);
  const [kind, setKind] = useState<Readiness['kind']>(current?.readiness.kind ?? 'port');
  const [path, setPath] = useState(current?.readiness.kind === 'http' ? current.readiness.path : '/');
  const [text, setText] = useState(current?.readiness.kind === 'log' ? current.readiness.text : '');
  const [timeout, setTimeoutSeconds] = useState(String(current?.timeoutSeconds ?? 180));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const others = group.members.filter(entry => entry.projectId !== member.projectId);
  const chosen = choices.find(choice => choice.id === actionId);

  const save = async () => {
    setSaving(true);
    setError(null);
    const readiness = kind === 'http' ? { kind, path } : kind === 'log' ? { kind, text } : { kind };
    const reply = await send('PATCH', `/api/groups/${group.id}`, { op: 'service', projectId: member.projectId, actionId: actionId || null, dependsOn, readiness, timeoutSeconds: Number(timeout) });
    setSaving(false);
    if (!reply.ok) { setError(reply.error); return; }
    onSaved();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Service settings: ${member.name}`}
      footer={(
        <>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={saving} onClick={() => void save()}>Save</Button>
        </>
      )}
    >
      <div className="grid gap-4">
        <Field label="Run command" htmlFor="service-action" hint="Only commands its project offers. Approve one on the project page first.">
          {choices.length === 0 ? (
            <p className="text-sm text-muted-foreground">This repository offers no run command. <Link href={`/projects/${member.projectId}`} className="underline underline-offset-2">Open the project</Link></p>
          ) : (
            <Select id="service-action" value={actionId} onChange={event => setActionId(event.target.value)}>
              <option value="">None</option>
              {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label} · {choice.display}{choice.approved ? '' : ' (not approved)'}</option>)}
            </Select>
          )}
        </Field>
        {chosen && !chosen.approved ? (
          <p className="text-sm text-muted-foreground">This command is not approved for {member.name}, so it will not start. <Link href={`/projects/${member.projectId}`} className="underline underline-offset-2">Review it on the project page</Link>.</p>
        ) : null}
        {others.length > 0 ? (
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-sm font-medium">Starts after</legend>
            {others.map(entry => (
              <label key={entry.projectId} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={dependsOn.includes(entry.projectId)} onChange={event => setDependsOn(list => event.target.checked ? [...list, entry.projectId] : list.filter(id => id !== entry.projectId))} />
                {entry.name} is ready
              </label>
            ))}
          </fieldset>
        ) : null}
        <Field label="Ready when" htmlFor="service-readiness">
          <Select id="service-readiness" value={kind} onChange={event => setKind(event.target.value as Readiness['kind'])}>
            <option value="port">Its port answers</option>
            <option value="http">An HTTP path answers (below 500)</option>
            <option value="log">Its log shows a line of text</option>
            <option value="manual">I confirm it</option>
          </Select>
        </Field>
        {kind === 'http' ? (
          <Field label="Path" htmlFor="service-path" hint="On the service’s own port, for example /actuator/health.">
            <TextInput id="service-path" value={path} maxLength={200} onChange={event => setPath(event.target.value)} className="font-mono" />
          </Field>
        ) : null}
        {kind === 'log' ? (
          <Field label="Text in its output" htmlFor="service-text" hint="Plain text, matched exactly. For example: Started Application">
            <TextInput id="service-text" value={text} maxLength={200} onChange={event => setText(event.target.value)} className="font-mono" />
          </Field>
        ) : null}
        <Field label="Timeout (seconds)" htmlFor="service-timeout" hint="When it is not ready by then, it keeps running and what depends on it does not start.">
          <TextInput id="service-timeout" type="number" min={5} max={900} value={timeout} onChange={event => setTimeoutSeconds(event.target.value)} className="w-28" />
        </Field>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}
