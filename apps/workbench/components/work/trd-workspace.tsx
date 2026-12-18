'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ExternalLink, FolderGit2, GitBranch, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { openAddProject } from '@/components/add-project-dialog';
import { CopyButton } from '@/components/copy-button';
import { FormError, Select, TextInput } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { PROJECT_ADDED } from '@/lib/add-project';
import { formatWhen } from '@/lib/format';
import type { Readiness } from '@/lib/work/verification';
import { officialStatusLabel, sourceLabel } from '@/lib/work/view';
import { reconcile } from '@/lib/work/reconcile';
import { ReconcileNotice } from './reconcile-notice';
import type { WorkRecord } from '@/lib/work/types';
import { DOCUMENT_LABEL, relatedDocuments } from '@/lib/work/documents';
import { REVIEW_STATE_LABEL, type ReviewStatus } from '@/lib/work/review-state';
import { branchSituation } from '@/lib/work/branch';
import type { ContextSection } from '@/lib/work/context';
import { RequirementText } from './requirement-text';
import { CopyText, TrdContextPanel } from './trd-context';
import { TrdReview } from './trd-review';
import { TrdSummary } from './trd-summary';
import { TrdVerify } from './trd-verify';
import { RepositoryPanel } from './repository-panel';
import { TrdIssues } from './trd-issues';
import { resumeIssue, storedIssues, type CriterionState } from '@/lib/work/issues';
import { effectiveState, isResolved } from '@/lib/work/verification';
import { revisionSince } from '@/lib/work/revisions';
import { setPreference, usePreference } from '@/components/shell/preferences';
import type { MatchResult } from '@/lib/work/matching';
import { nextAction, viewFromParam, TRD_VIEWS, TRD_VIEW_LABEL, type TrdView } from '@/lib/work/next-action';

interface ProjectRef { id: string; name: string; root: string }
interface Repository { available: boolean; branch: string | null; changed: number; more: boolean; reason?: string }

export interface TrdWorkspaceProps {
  record: WorkRecord;
  readiness: Readiness;
  unresolvedReview: number;
  review: ReviewStatus;
  /** Work repositories, offered for mapping. */
  projects: ProjectRef[];
  /** Personal repositories, offered only through the explicit "move to Work" action. */
  personal: ProjectRef[];
  project: ProjectRef | null;
  suggested: { projectId: string; module: string | null } | null;
  repository: Repository | null;
  taskExists: boolean;
  sourceActive: boolean;
  sections: ContextSection[];
  /** The repository match (lib/work/matching.ts). */
  match: MatchResult;
  /** The view asked for in the URL (?view=), including the names of the earlier tabs. */
  initialView?: string | undefined;
  /** The connected project's working-tree fingerprint, when read: local checks of older code stop counting. */
  worktree?: string | null | undefined;
}

const REPOSITORY_REASON: Record<string, string> = {
  'root-unavailable': 'Folder not found or not allowed',
  'not-a-repository': 'Not a Git repository',
  'repository-root-mismatch': 'The folder is inside another Git repository',
  'status-unavailable': 'Git status could not be read',
};

const TABS = TRD_VIEWS;
type Tab = TrdView;
const TAB_LABEL = TRD_VIEW_LABEL;

function Notice({ tone = 'warn', children }: { tone?: 'warn' | 'info'; children: ReactNode }) {
  return (
    <p className={cn('flex items-start gap-2 rounded-md border px-3 py-2 text-sm', tone === 'warn' ? 'border-amber-500/40 bg-amber-500/10' : 'bg-muted/40')}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/**
 * Connecting the local repository. Only Work repositories are offered; a remembered
 * choice for the same WE-ADP project is preselected but never applied by itself. Using a
 * Personal repository is a separate, explained action that moves it to Work.
 */
function MapRepository({ record, projects, personal, suggested, current, onDone }: {
  record: WorkRecord; projects: ProjectRef[]; personal: ProjectRef[]; suggested: TrdWorkspaceProps['suggested']; current: ProjectRef | null; onDone: () => void;
}) {
  const ids = { project: useId(), module: useId(), modules: useId(), remember: useId(), personal: useId(), consent: useId() };
  const [projectId, setProjectId] = useState(current?.id ?? (suggested && projects.some(entry => entry.id === suggested.projectId) ? suggested.projectId : ''));
  const [module, setModule] = useState(record.local.module ?? suggested?.module ?? '');
  const [remember, setRemember] = useState(true);
  const [reclassifying, setReclassifying] = useState(false);
  const [personalId, setPersonalId] = useState('');
  const [consent, setConsent] = useState(false);
  const [found, setFound] = useState<{ projectId: string; modules: string[] }>({ projectId: '', modules: [] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const named = record.remote?.externalProjectName ?? record.remote?.repository ?? record.remote?.externalProjectId;
  const chosen = reclassifying ? personalId : projectId;

  // A repository added from here (in Work mode it is registered as Work) is chosen at once.
  useEffect(() => {
    const added = (event: Event) => {
      const project = (event as CustomEvent<{ id?: string }>).detail;
      if (project?.id) { setReclassifying(false); setProjectId(project.id); }
    };
    window.addEventListener(PROJECT_ADDED, added);
    return () => window.removeEventListener(PROJECT_ADDED, added);
  }, []);

  // Module folders of the chosen Work repository, read from its own root only.
  useEffect(() => {
    if (!projectId || reclassifying) return;
    let cancelled = false;
    void get<{ modules: string[] }>(`/api/work/trds/${record.key}/map?projectId=${encodeURIComponent(projectId)}`).then(reply => {
      if (!cancelled) setFound({ projectId, modules: reply.ok ? reply.data.modules : [] });
    });
    return () => { cancelled = true; };
  }, [projectId, reclassifying, record.key]);
  const modules = !reclassifying && found.projectId === projectId ? found.modules : [];

  async function confirm() {
    setBusy(true);
    setError(null);
    const reply = await send('POST', `/api/work/trds/${record.key}/map`, { projectId: chosen, module: module.trim() || null, remember, ...(reclassifying ? { reclassify: true } : {}) });
    setBusy(false);
    if (reply.ok) onDone();
    else setError(reply.error);
  }

  async function remove(forget: boolean) {
    setBusy(true);
    setError(null);
    const reply = await send('POST', `/api/work/trds/${record.key}/map`, { remove: true, forget });
    setBusy(false);
    if (reply.ok) onDone();
    else setError(reply.error);
  }

  return (
    <section aria-labelledby={`${ids.project}-heading`} className="grid gap-3 rounded-lg border p-4" data-testid="connect-repository">
      <div>
        <h2 id={`${ids.project}-heading`} className="text-sm font-semibold">Connect repository</h2>
        {named ? <p className="text-sm text-muted-foreground">WE-ADP project: <span className="font-medium text-foreground">{named}</span></p> : null}
        {suggested && !current && projectId === suggested.projectId ? <p className="text-sm text-muted-foreground">Your earlier choice for this WE-ADP project is selected. Confirm it.</p> : null}
      </div>
      {!reclassifying ? (
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <label className="grid gap-1 text-sm" htmlFor={ids.project}>
            <span className="font-medium">Local repository</span>
            <Select id={ids.project} value={projectId} onChange={event => setProjectId(event.target.value)} disabled={projects.length === 0}>
              <option value="">{projects.length === 0 ? 'No Work repository yet' : 'Select a Work repository…'}</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name} — {project.root}</option>)}
            </Select>
          </label>
          <label className="grid gap-1 text-sm" htmlFor={ids.module}>
            <span className="font-medium">Module <span className="font-normal text-muted-foreground">(optional)</span></span>
            <TextInput id={ids.module} value={module} list={ids.modules} placeholder={modules[0] ?? 'Folder in the repository'} onChange={event => setModule(event.target.value)} />
            <datalist id={ids.modules}>{modules.map(name => <option key={name} value={name} />)}</datalist>
          </label>
        </div>
      ) : (
        <div className="grid gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <p className="font-medium">Use a Personal repository for company work</p>
          <p className="text-muted-foreground">
            The repository moves to Work: it, its tasks, conversations and terminals are then listed only in Work mode. Nothing is deleted or stopped, and you can move it back from its project page in Work mode.
          </p>
          <label className="grid gap-1" htmlFor={ids.personal}>
            <span className="font-medium">Personal repository</span>
            <Select id={ids.personal} value={personalId} onChange={event => setPersonalId(event.target.value)}>
              <option value="">Choose…</option>
              {personal.map(project => <option key={project.id} value={project.id}>{project.name} — {project.root}</option>)}
            </Select>
          </label>
          <label className="flex items-start gap-2" htmlFor={ids.consent}>
            <input id={ids.consent} type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-1" />
            <span>Move it to Work</span>
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={confirm} disabled={!chosen || busy || (reclassifying && !consent)}>{busy ? 'Saving…' : 'Confirm mapping'}</Button>
        {!reclassifying ? <Button type="button" variant="outline" onClick={openAddProject}><Plus className="size-4" aria-hidden />Add repository</Button> : null}
        {named ? (
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground" htmlFor={ids.remember}>
            <input id={ids.remember} type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
            Use for every {named} TRD
          </label>
        ) : null}
        <span className="flex-1" />
        {personal.length > 0 ? (
          <button type="button" onClick={() => { setReclassifying(value => !value); setError(null); }} className="text-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {reclassifying ? 'Back to Work repositories' : 'Use a Personal repository…'}
          </button>
        ) : null}
        {current ? (
          <>
            <Button type="button" size="sm" variant="ghost" onClick={() => remove(false)} disabled={busy}>Remove mapping</Button>
            {named ? <Button type="button" size="sm" variant="ghost" onClick={() => remove(true)} disabled={busy} title={`Also forget the repository remembered for ${named}`}>Remove and forget</Button> : null}
          </>
        ) : null}
      </div>
      <FormError message={error} />
    </section>
  );
}

/**
 * The TRD screen: a compact header, the repository line, then Verify (the default),
 * Requirements, Review, Summary and AI context. The conversation, terminals and changes
 * are in the task workspace that "Open workspace" opens.
 */
export function TrdWorkspace(props: TrdWorkspaceProps) {
  const { record, readiness, project, repository, taskExists, sourceActive, sections } = props;
  const router = useRouter();
  // The view asked for in the link, else the one last used for this TRD in this browser.
  const viewKey = `axio-trd-view:${record.key}`;
  const storedView = usePreference(viewKey);
  const [picked, setPicked] = useState<Tab | null>(props.initialView ? viewFromParam(props.initialView) : null);
  const tab = picked ?? viewFromParam(storedView);
  function setTab(view: Tab) {
    setPicked(view);
    setPreference(viewKey, view);
  }
  const [branchDetails, setBranchDetails] = useState(false);
  const [remapping, setRemapping] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const tablistRef = useRef<HTMLDivElement>(null);
  const autoLoaded = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tabsId = useId();
  const remote = record.remote;
  const criteria = remote?.acceptanceCriteria ?? [];
  const branch = branchSituation({ current: repository?.available ? repository.branch : null, expected: remote?.branch, externalId: record.externalId });
  const [focus, setFocus] = useState<string | null>(null);
  const [showConditions, setShowConditions] = useState(false);
  const issues = storedIssues(record.local.issues);
  const currentIssue = issues ? resumeIssue(issues) : null;
  const since = revisionSince(record);
  const states: Record<string, CriterionState> = Object.fromEntries(criteria.map(criterion => {
    const result = record.local.results[criterion.id];
    if (isResolved(result, criterion, since[criterion.id], props.worktree)) return [criterion.id, 'verified'];
    const state = effectiveState(result, criterion, since[criterion.id], props.worktree);
    return [criterion.id, state === 'failed' || state === 'blocked' || state === 'needs-reverify' ? state : 'unverified'];
  }));

  async function refresh(quiet = false) {
    setBusy(quiet ? 'loading' : 'refresh');
    setError(null);
    const reply = await send('POST', `/api/work/trds/${record.key}`, {});
    setBusy(null);
    // A quiet load that fails keeps the cached copy; the person can still refresh by hand.
    if (!reply.ok) setError(quiet ? `Could not load the latest details: ${reply.error} Showing what Axio has.` : reply.error);
    router.refresh();
  }

  // Opening a TRD loads its requirement and review when only the list row is known, or the
  // copy is older than an hour. Once per visit; the server joins concurrent requests.
  const stale = !record.lastSyncedAt || Date.now() - Date.parse(record.lastSyncedAt) > 60 * 60 * 1000;
  useEffect(() => {
    if (autoLoaded.current || record.provider === 'manual' || !sourceActive || (record.detailed && !stale)) return;
    autoLoaded.current = true;
    void refresh(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record.key]);

  // WE-ADP's status and the local evidence, side by side, when they can disagree.
  const reconciled = reconcile({ official: remote?.status ?? null, verified: readiness.verified, total: readiness.total, review: props.review.state, archived: !!record.local.archivedAt });
  const action = nextAction({
    loading: busy === 'loading',
    detailed: record.detailed || record.provider === 'manual',
    match: props.match.state,
    criteria: criteria.length,
    taskExists,
    reviewFailed: props.review.state === 'failed' && props.unresolvedReview > 0,
    recorded: Object.keys(record.local.results).length,
    ready: readiness.ready,
    closed: reconciled !== null,
  });

  function show(view: Tab) {
    setTab(view);
    requestAnimationFrame(() => document.getElementById(`${tabsId}-${view}`)?.focus());
  }

  function runAction() {
    switch (action.id) {
      case 'connect': case 'confirm':
        if (action.id === 'connect' && (props.match.state === 'not-connected')) setRemapping(true);
        requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('button, select, input')?.focus());
        return;
      case 'requirements': show('overview'); return;
      case 'open': case 'resume': void openWorkspace(); return;
      case 'feedback': show('overview'); return;
      case 'verify': case 'evidence': show('verify'); return;
      case 'report': show('report'); return;
      default:
    }
  }

  async function openWorkspace() {
    setBusy('open');
    setError(null);
    const reply = await send<{ taskId: string }>('POST', `/api/work/trds/${record.key}/open`, {});
    setBusy(null);
    if (reply.ok) {
      // Refresh first, so Back shows "Continue in workspace" rather than a cached "Open workspace".
      router.refresh();
      router.push(`/tasks/${reply.data.taskId}`);
    }
    else setError(reply.error);
  }

  async function acknowledge() {
    const reply = await send('PATCH', `/api/work/trds/${record.key}`, { acknowledgeChanges: true });
    if (!reply.ok) setError(reply.error);
    router.refresh();
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      <header className="grid gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-mono">{record.externalId}</span>
              {relatedDocuments(remote).map(document => <span key={document.id} className="font-mono" title={`${DOCUMENT_LABEL[document.kind]}${document.title ? `: ${document.title}` : ''}`}>{document.id}</span>)}
              {officialStatusLabel(record.provider, remote?.status) ? (
                <span className="rounded border px-1.5 py-0.5" title={record.provider === 'demo' ? 'Synthetic status from demo data.' : 'Official status in WE-ADP. Axio never changes it.'}>{officialStatusLabel(record.provider, remote?.status)}</span>
              ) : null}
              {props.review.state !== 'none' ? <span className={cn('rounded px-1.5 py-0.5', props.review.state === 'failed' ? 'bg-destructive/10 text-destructive' : props.review.state === 'unknown' ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-muted text-muted-foreground')} title={props.review.reason}>{REVIEW_STATE_LABEL[props.review.state]}</span> : null}
              {record.provider === 'demo' ? <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-800 dark:text-amber-200">Demo data</span> : null}
              {record.provider === 'manual' ? <span className="rounded border px-1.5 py-0.5" title="Imported by hand. A manual task has no official WE-ADP status.">Manual task</span> : null}
              {remote?.revisionRound ? <span className="text-amber-700 dark:text-amber-300">Revision {remote.revisionRound}</span> : null}
              <span>{record.lastSyncedAt ? `Synced ${formatWhen(record.lastSyncedAt)}` : 'Not synced'}</span>
            </p>
            <h1 className="mt-1 text-lg font-semibold tracking-tight break-words">{remote?.title ?? record.externalId}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {remote?.originalUrl ? (
              <a href={remote.originalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                <ExternalLink className="size-4" aria-hidden />Open in WE-ADP
              </a>
            ) : null}
            {record.provider !== 'manual' ? (
              <Button type="button" size="sm" variant="outline" onClick={() => refresh()} disabled={busy !== null || !sourceActive} aria-busy={busy === 'refresh'} title={sourceActive ? 'Read this TRD and its review from WE-ADP again. Your local work is kept.' : 'Its source is not the active one in Settings → Connections.'}>
                <RefreshCw className={cn('size-4', busy === 'refresh' && 'motion-safe:animate-spin')} aria-hidden />{busy === 'refresh' ? 'Refreshing…' : 'Refresh'}
              </Button>
            ) : null}
            {project && action.id !== 'open' && action.id !== 'resume' ? (
              <Button type="button" size="sm" variant="outline" onClick={openWorkspace} disabled={busy !== null}>
                {taskExists ? 'Resume workspace' : 'Open workspace'}
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={runAction} disabled={busy !== null && busy !== 'loading' || action.id === 'loading'} aria-busy={action.id === 'loading'} data-testid="next-action" title={action.hint}>
              {action.label}
            </Button>
          </div>
        </div>
        {project && !remapping ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1"><FolderGit2 className="size-3.5" aria-hidden />{project.name}{record.local.module ? ` / ${record.local.module}` : ''}</span>
            {repository?.available ? (
              <>
                <span className={cn('inline-flex items-center gap-1', branch.message && 'text-amber-800 dark:text-amber-300')}><GitBranch className="size-3.5" aria-hidden />{repository.branch ?? 'detached'}</span>
                {branch.expected && branch.kind !== 'match' ? <span>expected <span className="font-mono">{branch.expected}</span></span> : null}
                <span>{repository.changed === 0 ? 'No uncommitted changes' : `${repository.changed}${repository.more ? '+' : ''} changed file${repository.changed === 1 ? '' : 's'}`}</span>
              </>
            ) : <span className="text-destructive">{REPOSITORY_REASON[repository?.reason ?? ''] ?? 'Repository not available'}</span>}
            <button type="button" onClick={() => setRemapping(true)} className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Change</button>
          </p>
        ) : null}
      </header>

      {error ? <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      {reconciled ? <ReconcileNotice recordKey={record.key} state={reconciled} reviewEvidence={() => show('verify')} continueHref={taskExists && record.local.taskId ? `/tasks/${record.local.taskId}?view=verify` : null} /> : null}
      {record.missingSince ? <Notice tone="info">WE-ADP no longer lists this TRD as assigned to you (since {formatWhen(record.missingSince)}). Axio keeps your local work.</Notice> : null}
      {record.requirementsChangedAt ? (
        <Notice>
          <span className="font-medium">Requirement changed. Verify again.</span> The acceptance criteria changed in {record.provider === 'manual' ? 'the imported TRD' : 'WE-ADP'} ({formatWhen(record.requirementsChangedAt)}). Results recorded for the earlier version need fresh evidence; the earlier evidence is kept as history. AI context copied before this change is out of date.{' '}
          <button type="button" onClick={acknowledge} className="font-medium underline underline-offset-4">Got it</button>
        </Notice>
      ) : null}
      {remote?.planStatus && !/^(READY|DONE)$/i.test(remote.planStatus) ? <Notice>WE-ADP plan status is {remote.planStatus}: WE-ADP says not to start development while the plan is being written.</Notice> : null}
      {branch.message ? (
        <div className="grid gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm" data-testid="branch-notice">
          <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{branch.message} Axio does not switch branches.</span></p>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-expanded={branchDetails} onClick={() => setBranchDetails(value => !value)} className="inline-flex h-7 items-center rounded-md border bg-background px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">View branch details</button>
            {branch.command ? <CopyText value={branch.command} className="h-7 bg-background text-xs">Copy suggested command</CopyText> : null}
          </div>
          {branchDetails ? (
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Current</dt><dd className="font-mono break-all">{branch.current}</dd>
              <dt className="text-muted-foreground">Expected</dt><dd className="font-mono break-all">{branch.expected ?? 'WE-ADP names none'}</dd>
              {branch.otherTasks.length ? <><dt className="text-muted-foreground">Belongs to</dt><dd className="font-mono">{branch.otherTasks.join(', ')}</dd></> : null}
              {branch.command ? <><dt className="text-muted-foreground">Suggested</dt><dd><code className="font-mono break-all">{branch.command}</code> <span className="text-muted-foreground">(commit or stash your changes first; use <code>git switch -c</code> if the branch does not exist locally yet)</span></dd></> : null}
            </dl>
          ) : null}
        </div>
      ) : null}
      {!record.detailed && record.provider !== 'manual' ? (
        <Notice tone="info">{busy === 'loading' ? 'Loading the requirement, acceptance criteria and review…' : sourceActive ? 'Only the list entry is loaded. Refresh to read the requirement, acceptance criteria and review.' : 'Only the list entry is cached, and its source is not the active one in Settings → Connections.'}</Notice>
      ) : null}

      <div ref={panelRef} className="grid gap-3">
        {remapping ? (
          <MapRepository record={record} projects={props.projects} personal={props.personal} suggested={props.suggested} current={project} onDone={() => { setRemapping(false); router.refresh(); }} />
        ) : !project || props.match.state === 'missing' || props.match.state === 'conflict' ? (
          <RepositoryPanel recordKey={record.key} match={props.match} named={record.remote?.externalProjectName ?? record.remote?.repository ?? record.remote?.externalProjectId ?? null} onChoose={() => setRemapping(true)} onDone={() => router.refresh()} />
        ) : null}
        {remapping && !project ? <button type="button" onClick={() => setRemapping(false)} className="justify-self-start text-body-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Back to suggestions</button> : null}
      </div>

      <div>
        <div ref={tablistRef} role="tablist" aria-label="TRD" className="flex gap-1 overflow-x-auto border-b">
          {TABS.map(entry => (
            <button
              key={entry}
              id={`${tabsId}-${entry}`}
              role="tab"
              type="button"
              aria-selected={tab === entry}
              aria-controls={`${tabsId}-${entry}-panel`}
              tabIndex={tab === entry ? 0 : -1}
              onClick={() => setTab(entry)}
              onKeyDown={event => {
                const index = TABS.indexOf(entry);
                const next = event.key === 'ArrowRight' ? TABS[(index + 1) % TABS.length] : event.key === 'ArrowLeft' ? TABS[(index - 1 + TABS.length) % TABS.length] : null;
                if (!next) return;
                event.preventDefault();
                setTab(next);
                document.getElementById(`${tabsId}-${next}`)?.focus();
              }}
              className={cn('-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring', tab === entry ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {TAB_LABEL[entry]}
              {entry === 'verify' && criteria.length ? <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">{readiness.verified}/{readiness.total}</span> : null}
              {entry === 'overview' && props.unresolvedReview ? <span className="ml-1.5 text-xs text-destructive tabular-nums" title="Review items not addressed">{props.unresolvedReview}</span> : null}
            </button>
          ))}
        </div>
        <div id={`${tabsId}-${tab}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} className="pt-4">
          {tab === 'verify' ? <TrdVerify record={record} readiness={readiness} worktree={props.worktree} focus={focus} issue={currentIssue ? { title: currentIssue.title, criteria: currentIssue.criteria } : null} /> : null}
          {tab === 'overview' ? (
            <div className="grid gap-6">
              {props.review.state === 'failed' ? <TrdReview record={record} status={props.review} /> : null}
              {remote?.revisionReason ? <Notice>Revision reason (WE-ADP): {remote.revisionReason}</Notice> : null}
              <section aria-label="Requirement" className="grid gap-1">
                <h2 className="text-sm font-semibold">Requirement <span className="font-normal text-muted-foreground">· from {record.provider === 'manual' ? 'manual import' : sourceLabel(record.provider)}</span></h2>
                {remote?.description ? <RequirementText text={remote.description} /> : <p className="text-sm text-muted-foreground">Not loaded. {record.provider !== 'manual' ? 'Refresh to read it.' : ''}</p>}
              </section>
              <TrdIssues record={record} states={states} onVerify={id => { setFocus(id); setTab('verify'); }} />
              {criteria.length ? (
                <section aria-label="Acceptance criteria" className="grid gap-2">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="text-sm font-semibold">Acceptance criteria <span className="font-normal text-muted-foreground tabular-nums">· {criteria.length}</span></h2>
                    {criteria.some(criterion => criterion.given || criterion.verifyMethod) ? (
                      <button type="button" aria-pressed={showConditions} onClick={() => setShowConditions(value => !value)} className="rounded-sm text-body-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                        {showConditions ? 'Hide conditions and checks' : 'Show conditions and checks'}
                      </button>
                    ) : null}
                  </div>
                  {/* One line of what is expected per criterion; Given and How to verify on request. */}
                  <ol className="divide-y divide-border/70 border-y border-border/70">
                    {criteria.map(criterion => (
                      <li key={criterion.id} className="grid grid-cols-[4.25rem_minmax(0,1fr)] gap-3 py-2.5">
                        <span className="pt-0.5 font-mono text-meta text-muted-foreground">{criterion.id}</span>
                        <div className="measure grid gap-1">
                          <p className="text-read text-foreground">{criterion.expected ?? criterion.text}</p>
                          {showConditions && criterion.given ? <p className="text-read text-body-sm text-muted-foreground"><span className="mr-1.5 font-medium text-foreground/80">Given</span>{criterion.given}</p> : null}
                          {showConditions && criterion.verifyMethod ? <p className="text-read text-body-sm text-muted-foreground"><span className="mr-1.5 font-medium text-foreground/80">How to verify</span>{criterion.verifyMethod}</p> : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}
              <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                {([...relatedDocuments(remote).map(document => [DOCUMENT_LABEL[document.kind], `${document.id}${document.title ? ` ${document.title}` : ''}`] as const), ['Plan status', remote?.planStatus], ['Repository', remote?.repository], ['Branch', remote?.branch], ['Project', remote?.externalProjectName ?? remote?.externalProjectId], ['Due', remote?.dueDate], ['Updated', remote?.updatedAt]] as const)
                  .filter(([, value]) => value).map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
              </dl>
              {props.review.state !== 'failed' && props.review.state !== 'none' ? <TrdReview record={record} status={props.review} /> : null}
            </div>
          ) : null}
          {tab === 'report' ? <TrdSummary record={record} /> : null}
          {tab === 'workspace' ? (
            <div className="grid gap-4">
              {record.requirementsChangedAt ? <Notice>The requirement changed after context may have been copied. Copy it again before asking an assistant.</Notice> : null}
              <TrdContextPanel sections={sections} />
            </div>
          ) : null}
        </div>
      </div>
      {!project ? null : !taskExists ? <p className="text-xs text-muted-foreground">Open workspace creates a task in {project.name} with this TRD&apos;s context and criteria. It starts no session and no terminal.</p> : <p className="text-xs text-muted-foreground"><Link href={`/tasks/${record.local.taskId}`} className="underline underline-offset-4">The workspace</Link> holds this TRD&apos;s conversation, terminals and changes.</p>}
    </div>
  );
}

