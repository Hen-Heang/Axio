'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Loader2, Paperclip, Play, RotateCw, ShieldCheck, Square } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { get, send } from '@/lib/client/api';
import { askAssistant } from '@/lib/client/ask-assistant';
import { goToView } from '@/lib/client/workspace-view';
import { isLive, type ActionView, type ServiceView } from '@/lib/services-view';
import { checkOutcome, evidenceCategory, evidenceText, failureLines, investigateRequest, latestRuns, OUTCOME_LABEL, type CheckOutcome } from '@/lib/verify-checks';
import { ApproveDialog } from './project-actions';
import { announceServices, useServices } from './use-services';

/*
 * Project checks in Verify: the test, build and lint commands found in the project's own
 * files (Gradle modules included), run here without going to Project actions. The same
 * approval, runner and in-memory output as Project actions, so there is one execution
 * system. Enabling a check is approving its exact command once; the approval is kept in
 * Axio's data home, never in the repository. A run is not evidence by itself: the person
 * attaches it to a criterion, and the server decides whether that evidence can count.
 */

interface ActionsReply { root: string; actions: ActionView[]; found: string[] }

export interface VerifyTrd { key: string; criteria: { id: string; text: string }[] }

const TONE: Record<CheckOutcome, string> = {
  'not-run': 'text-muted-foreground',
  running: 'text-primary',
  passed: 'text-success',
  failed: 'text-destructive',
  stopped: 'text-muted-foreground',
};

const WHOLE_BUILD = '(whole build)';

export function VerifyChecks({ projectId, trd = null }: { projectId: string; trd?: VerifyTrd | null }) {
  const [data, setData] = useState<ActionsReply | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [asking, setAsking] = useState<ActionView | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [module, setModule] = useState<string>('all');
  const [sequence, setSequence] = useState<{ waiting: number } | null>(null);
  const cancelled = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { services, refresh: refreshServices } = useServices();
  const moduleId = useId();

  const load = useCallback(async () => {
    const reply = await get<ActionsReply>(`/api/projects/${encodeURIComponent(projectId)}/actions`);
    if (reply.ok) { setData(reply.data); setLoadError(null); } else setLoadError(reply.error);
    return reply.ok ? reply.data : null;
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    void get<ActionsReply>(`/api/projects/${encodeURIComponent(projectId)}/actions`).then(reply => {
      if (cancelled) return;
      if (reply.ok) setData(reply.data); else setLoadError(reply.error);
    });
    return () => { cancelled = true; };
  }, [projectId]);

  const checks = useMemo(() => (data?.actions ?? []).filter(action => !action.service), [data]);
  const modules = useMemo(() => [...new Set(checks.map(action => action.module).filter((value): value is string => !!value))], [checks]);
  const shown = checks.filter(action => module === 'all' || (module === WHOLE_BUILD ? !action.module : action.module === module));
  const runs = latestRuns(services ?? [], projectId);
  const busy = checks.some(action => { const run = runs.get(action.id); return run ? isLive(run.state) : false; });
  // When a check ends, the page's own facts (changed files, the next step) are read again.
  const router = useRouter();
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) router.refresh();
    wasBusy.current = busy;
  }, [busy, router]);

  async function start(action: ActionView): Promise<ServiceView | null> {
    if (action.approval !== 'approved') { setAsking(action); return null; }
    setError(null);
    const reply = await send<{ service: ServiceView }>('POST', '/api/services', { projectId, actionId: action.id });
    announceServices();
    refreshServices();
    if (!reply.ok) {
      setError(reply.error);
      if (/changed|Approve/.test(reply.error)) void load();
      return null;
    }
    setOpen(action.id);
    return reply.data.service;
  }

  // Several checks run one after another, never at once: two Gradle runs would wait on each other's locks.
  async function runSequence(actions: ActionView[]) {
    cancelled.current = false;
    for (let index = 0; index < actions.length && !cancelled.current; index += 1) {
      setSequence({ waiting: actions.length - index - 1 });
      const run = await start(actions[index]!);
      if (!run) break;
      while (!cancelled.current) {
        await new Promise(resolve => window.setTimeout(resolve, 1000));
        const reply = await get<{ service: ServiceView }>(`/api/services/${run.id}`);
        if (!reply.ok || !isLive(reply.data.service.state)) break;
      }
      refreshServices();
    }
    setSequence(null);
  }

  function runMany(ids: string[]) {
    const wanted = checks.filter(action => ids.includes(action.id));
    const unapproved = wanted.filter(action => action.approval !== 'approved');
    if (unapproved.length) {
      setError(`${unapproved.length} of these ${unapproved.length === 1 ? 'check is' : 'checks are'} not enabled yet. Enable ${unapproved.length === 1 ? 'it' : 'them'} first: each command is approved once, as you read it.`);
      setAsking(unapproved[0]!);
      return;
    }
    setError(null);
    void runSequence(wanted);
  }

  async function stop(run: ServiceView) {
    cancelled.current = true;
    const reply = await send('POST', `/api/services/${run.id}`, { op: 'stop' });
    if (!reply.ok) setError(reply.error);
    announceServices();
    refreshServices();
  }

  if (loadError) return <p className="text-sm text-destructive" role="alert">{loadError}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Reading the project’s build files…</p>;
  if (!checks.length) return <p className="text-meta text-muted-foreground">No Gradle, Maven, npm, pnpm or yarn test or build command was found in this project’s files.</p>;

  const enabled = shown.filter(action => action.approval === 'approved');
  const chosen = shown.filter(action => selected.has(action.id));

  return (
    <section aria-labelledby={`${moduleId}-heading`} className="grid gap-3" data-testid="verify-checks">
      <div className="grid gap-1">
        <h3 id={`${moduleId}-heading`} className="text-sm font-medium">Project checks detected{data.found.length ? <span className="font-normal text-muted-foreground"> · {data.found.join(', ')}</span> : null}</h3>
        <p className="text-meta text-muted-foreground">
          Choose which checks to enable. Enabling one approves its exact command once; the approval is kept in Axio on this computer, and nothing is added to the repository.
        </p>
      </div>

      <div role="toolbar" aria-label="Run checks" className="flex flex-wrap items-center gap-2">
        {modules.length ? (
          <label htmlFor={moduleId} className="flex items-center gap-2 text-body-sm text-muted-foreground">
            Module
            <select id={moduleId} value={module} onChange={event => setModule(event.target.value)} className="h-control rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <option value="all">All</option>
              <option value={WHOLE_BUILD}>Whole build</option>
              {modules.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        ) : null}
        <Button type="button" size="sm" variant="outline" disabled={!chosen.length || busy || sequence !== null} onClick={() => runMany(chosen.map(action => action.id))}>
          <Play aria-hidden />Run selected{chosen.length ? ` (${chosen.length})` : ''}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!enabled.length || busy || sequence !== null} onClick={() => runMany(enabled.map(action => action.id))} title="Runs every enabled check shown, one after another.">
          <Play aria-hidden />Run all enabled{enabled.length ? ` (${enabled.length})` : ''}
        </Button>
        {sequence?.waiting ? <span className="text-meta text-muted-foreground" role="status">{sequence.waiting} waiting</span> : null}
      </div>

      {error ? <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      <ul aria-label="Detected checks" className="divide-y divide-border/70 rounded-md border">
        {shown.map(action => {
          const run = runs.get(action.id) ?? null;
          const outcome = checkOutcome(run);
          const expanded = open === action.id;
          return (
            <li key={action.id} className="grid gap-2 px-3 py-2.5" data-check={action.id} data-outcome={outcome}>
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
                <input
                  type="checkbox"
                  aria-label={`Select ${action.label}`}
                  checked={selected.has(action.id)}
                  onChange={event => setSelected(current => { const next = new Set(current); if (event.target.checked) next.add(action.id); else next.delete(action.id); return next; })}
                  className="mt-1 size-4 accent-[var(--primary)]"
                />
                <span className="grid min-w-0 gap-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium">{action.label}</span>
                    <code className="font-mono text-meta break-all">{action.display}</code>
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {action.module ? `Module ${action.module}` : 'Whole build'} · from {action.source}
                    {action.approval === 'approved' ? ' · enabled' : action.approval === 'changed' ? ' · changed since you enabled it' : ' · not enabled'}
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className={cn('text-meta font-medium', TONE[outcome])} data-testid="check-outcome">
                    {OUTCOME_LABEL[outcome]}{run && run.exitCode !== null && outcome !== 'running' ? ` · exit ${run.exitCode}` : ''}
                  </span>
                  {outcome === 'running' && run ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => void stop(run)} disabled={run.state === 'stopping'}><Square aria-hidden />Stop</Button>
                  ) : action.approval !== 'approved' ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setAsking(action)}><ShieldCheck aria-hidden />Enable…</Button>
                  ) : (
                    <Button type="button" size="sm" variant="outline" disabled={busy || sequence !== null} onClick={() => void start(action)}>
                      {outcome === 'not-run' ? <><Play aria-hidden />Run</> : <><RotateCw aria-hidden />{outcome === 'failed' ? 'Retry' : 'Run again'}</>}
                    </Button>
                  )}
                  {run ? (
                    <Button type="button" size="sm" variant="ghost" aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} output of ${action.label}`} onClick={() => setOpen(expanded ? null : action.id)}>
                      {expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}Output
                    </Button>
                  ) : null}
                </span>
              </div>
              {expanded && run ? <CheckOutput action={action} run={run} root={data.root} trd={trd} /> : null}
            </li>
          );
        })}
      </ul>
      <p className="text-meta text-muted-foreground">
        Runs without a shell, in the project folder, with Axio’s token and your API keys withheld; Axio stops only what it started. A run shows its exit code here; it counts for a criterion only when you attach it as evidence.
      </p>

      <ApproveDialog
        projectId={projectId}
        action={asking}
        root={data.root}
        onClose={() => setAsking(null)}
        onApproved={action => { setAsking(null); void load().then(next => { const fresh = next?.actions.find(item => item.id === action.id); if (fresh) void start(fresh); }); }}
      />
    </section>
  );
}

/** One run's output, kept in memory by Axio: follows while it runs, then the failure, evidence and AI help. */
function CheckOutput({ action, run, root, trd }: { action: ActionView; run: ServiceView; root: string; trd: VerifyTrd | null }) {
  const [log, setLog] = useState('');
  const box = useRef<HTMLPreElement>(null);
  const live = isLive(run.state);
  const outcome = checkOutcome(run);

  useEffect(() => {
    let cancelled = false;
    const read = () => void get<{ logs: string }>(`/api/services/${run.id}`).then(reply => { if (!cancelled && reply.ok) setLog(reply.data.logs); });
    read();
    const timer = live ? window.setInterval(read, 1000) : null;
    return () => { cancelled = true; if (timer) window.clearInterval(timer); };
  }, [run.id, live]);

  const lines = log.split(/\r?\n/);
  const failures = new Set(failureLines(log));

  function viewFailure() {
    const first = box.current?.querySelector<HTMLElement>('[data-failure]');
    if (first && box.current) box.current.scrollTop = first.offsetTop - box.current.offsetTop - 24;
  }

  return (
    <div className="grid gap-2 pl-7">
      <pre ref={box} aria-label={`Output of ${action.label}`} tabIndex={0} className="max-h-72 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-[0.75rem] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {log ? lines.slice(-800).map((line, index, shownLines) => {
          const at = lines.length - shownLines.length + index;
          return <span key={at} data-failure={failures.has(at) ? '' : undefined} className={cn('block whitespace-pre-wrap break-all', failures.has(at) && 'bg-destructive/10 text-destructive')}>{line || ' '}</span>;
        }) : <span className="text-muted-foreground">{live ? 'Waiting for output…' : 'No output.'}</span>}
      </pre>
      {!live ? (
        <div className="flex flex-wrap gap-2">
          {outcome === 'failed' && failures.size ? <Button type="button" size="sm" variant="outline" onClick={viewFailure}>View failure</Button> : null}
          {outcome === 'failed' ? (
            <Button type="button" size="sm" variant="outline" onClick={() => { askAssistant(investigateRequest(action, run, log, root)); goToView('agent'); }} title="Puts a request in the Agent message box. Nothing is sent until you send it.">
              <Bot aria-hidden />Ask AI to investigate
            </Button>
          ) : null}
          {trd && trd.criteria.length && (outcome === 'passed' || outcome === 'failed') ? <AttachEvidence action={action} run={run} log={log} trd={trd} /> : null}
        </div>
      ) : (
        <p className="flex items-center gap-1.5 text-meta text-muted-foreground"><Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />Running {action.display}</p>
      )}
    </div>
  );
}

/** Records this run as evidence for one criterion, as the person chooses. The server applies every rule. */
function AttachEvidence({ action, run, log, trd }: { action: ActionView; run: ServiceView; log: string; trd: VerifyTrd }) {
  const router = useRouter();
  const [opened, setOpened] = useState(false);
  const [criterion, setCriterion] = useState(trd.criteria[0]!.id);
  const passed = checkOutcome(run) === 'passed';
  const [state, setState] = useState<'passed' | 'failed'>(passed ? 'passed' : 'failed');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  if (!opened) return <Button type="button" size="sm" variant="outline" onClick={() => setOpened(true)}><Paperclip aria-hidden />Attach evidence</Button>;

  async function attach() {
    setBusy(true);
    setMessage(null);
    const category = evidenceCategory(action);
    const reply = await send('PUT', `/api/work/trds/${encodeURIComponent(trd.key)}/results`, {
      criterionId: criterion,
      state,
      evidence: { kind: 'tool', ...(category ? { category } : {}), environment: 'local', text: evidenceText(action, run, log) },
    });
    setBusy(false);
    if (!reply.ok) { setMessage({ ok: false, text: reply.error }); return; }
    setMessage({ ok: true, text: `Recorded for ${criterion}.` });
    router.refresh();
  }

  return (
    <div className="grid w-full gap-2 rounded-md border px-3 py-2" data-testid="attach-evidence">
      <p className="text-meta text-muted-foreground">Attach this run ({action.display}, exit {run.exitCode ?? run.state}) to a criterion. Axio records the working tree it ran against; a later code change makes it stale.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={`${id}-criterion`} className="grid gap-1 text-meta text-muted-foreground">Criterion
          <select id={`${id}-criterion`} value={criterion} onChange={event => setCriterion(event.target.value)} className="h-control max-w-80 rounded-md border border-input bg-background px-2 text-sm text-foreground">
            {trd.criteria.map(item => <option key={item.id} value={item.id}>{item.id} · {item.text.slice(0, 60)}</option>)}
          </select>
        </label>
        <label htmlFor={`${id}-state`} className="grid gap-1 text-meta text-muted-foreground">Result
          <select id={`${id}-state`} value={state} onChange={event => setState(event.target.value as 'passed' | 'failed')} className="h-control rounded-md border border-input bg-background px-2 text-sm text-foreground">
            {passed ? <option value="passed">Passed</option> : null}
            <option value="failed">Failed</option>
          </select>
        </label>
        <Button type="button" size="sm" disabled={busy} onClick={() => void attach()}>Record evidence</Button>
      </div>
      {message ? <p role={message.ok ? 'status' : 'alert'} className={cn('text-body-sm', message.ok ? 'text-muted-foreground' : 'text-destructive')}>{message.text}</p> : null}
    </div>
  );
}
