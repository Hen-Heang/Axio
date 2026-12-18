'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState } from 'react';
import { Ban, CheckCircle2, ChevronRight, Circle, CircleDashed, Loader2, MinusCircle, RotateCcw, XCircle, type LucideIcon } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { EmptyState } from '@/components/page';
import { FormError, Select, TextArea } from '@/components/fields';
import { send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';
import type { AcceptanceCriterion, WorkRecord } from '@/lib/work/types';
import {
  ENVIRONMENT_LABEL, EVIDENCE_CATEGORIES, EVIDENCE_CATEGORY_LABEL, EVIDENCE_ENVIRONMENTS, EVIDENCE_LABEL, STALE_EVIDENCE_ERROR, VERIFY_LABEL, codeUnchanged, countsAsEvidence, currentEvidence, effectiveState,
  evidenceIsCurrent, requiredEnvironment, staleByCode, type EvidenceCategory, type EvidenceEnvironment, type EvidenceKind, type Readiness, type VerifyState,
} from '@/lib/work/verification';
import { revisionSince } from '@/lib/work/revisions';
import { JunitImport } from './junit-import';

const STATE_ICON: Record<VerifyState, { Icon: LucideIcon; className: string }> = {
  'not-tested': { Icon: Circle, className: 'text-muted-foreground' },
  running: { Icon: Loader2, className: 'text-status-running motion-safe:animate-spin' },
  passed: { Icon: CheckCircle2, className: 'text-success' },
  failed: { Icon: XCircle, className: 'text-destructive' },
  blocked: { Icon: Ban, className: 'text-warning' },
  'needs-reverify': { Icon: RotateCcw, className: 'text-warning' },
  'not-applicable': { Icon: MinusCircle, className: 'text-muted-foreground' },
};

/** The state as an icon; each state has its own shape, so colour is never the only cue. */
export function StateMark({ state, className }: { state: VerifyState; className?: string }) {
  const { Icon, className: tone } = STATE_ICON[state];
  return <Icon className={cn('size-4 shrink-0', tone, className)} aria-hidden />;
}

/** Given / expected / how to verify, when WE-ADP splits a criterion that way. */
export function CriterionText({ criterion }: { criterion: AcceptanceCriterion }) {
  if (!criterion.expected) return <>{criterion.text}</>;
  return (
    <span className="grid gap-0.5">
      {criterion.given ? <span className="text-muted-foreground"><span className="mr-1.5 font-medium text-foreground/80">Given</span>{criterion.given}</span> : null}
      <span><span className="mr-1.5 font-medium text-foreground/80">Expected</span>{criterion.expected}</span>
      {criterion.verifyMethod ? <span className="text-muted-foreground"><span className="mr-1.5 font-medium text-foreground/80">How to verify</span>{criterion.verifyMethod}</span> : null}
    </span>
  );
}

/** The one line a criterion is listed by: what is expected, else its whole text. */
function headline(criterion: AcceptanceCriterion): string {
  return criterion.expected ?? criterion.text;
}

/**
 * A criterion whose requirement changed since it was verified: the notice, and the
 * earlier text when Axio kept it, so the person can see what changed before verifying again.
 */
function ChangedRequirement({ record, criterion }: { record: WorkRecord; criterion: AcceptanceCriterion }) {
  const [showPrevious, setShowPrevious] = useState(false);
  const previous = record.previousCriteria?.[criterion.id];
  return (
    <div className="grid gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="requirement-changed">
      <p className="flex items-start gap-2 font-medium"><RotateCcw className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />Requirement changed. Verify again.</p>
      <p className="text-body-sm text-muted-foreground">Earlier evidence is kept below as history and does not count. Attach new evidence for the current requirement.</p>
      {previous ? (
        <div className="grid gap-1">
          <button type="button" aria-expanded={showPrevious} onClick={() => setShowPrevious(value => !value)} className="justify-self-start text-body-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {showPrevious ? 'Hide previous requirement' : 'View previous requirement'}
          </button>
          {showPrevious ? (
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Previous</dt><dd className="text-ko break-words line-through decoration-muted-foreground/60">{previous.expected ?? previous.text}</dd>
              {previous.verifyMethod ? <><dt className="text-muted-foreground">Previous check</dt><dd className="text-ko break-words">{previous.verifyMethod}</dd></> : null}
              <dt className="text-muted-foreground">Replaced</dt><dd>{formatWhen(previous.replacedAt)}</dd>
            </dl>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const SETTABLE: VerifyState[] = ['not-tested', 'running', 'passed', 'failed', 'blocked', 'not-applicable'];

function EditResult({ record, criterion, since, worktree, onDone }: { record: WorkRecord; criterion: AcceptanceCriterion; since?: string | undefined; worktree?: string | null | undefined; onDone: () => void }) {
  const router = useRouter();
  const id = criterion.id;
  const ids = { state: useId(), kind: useId(), category: useId(), evidence: useId(), note: useId(), environment: useId() };
  const required = requiredEnvironment(criterion);
  const [environment, setEnvironment] = useState<EvidenceEnvironment>(required ?? 'local');
  const previous = record.local.results[id];
  const [state, setState] = useState<VerifyState>(previous && previous.state !== 'needs-reverify' ? previous.state : 'passed');
  const [kind, setKind] = useState<EvidenceKind>('tool');
  const [category, setCategory] = useState<EvidenceCategory | ''>('');
  const [evidence, setEvidence] = useState('');
  const [note, setNote] = useState(previous?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Passed needs evidence for the requirement as it is now: what is already recorded for it, or new evidence here.
  const hasCurrent = currentEvidence(previous, criterion, since, worktree).length > 0;
  const needsNew = state === 'passed' && !hasCurrent && !evidence.trim();
  const stale = needsNew && !!previous?.evidence.some(countsAsEvidence);

  async function save() {
    setBusy(true);
    setError(null);
    const reply = await send('PUT', `/api/work/trds/${record.key}/results`, {
      criterionId: id, state, note, ...(evidence.trim() ? { evidence: { kind, environment, ...(category ? { category } : {}), text: evidence } } : {}),
    });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    onDone();
    router.refresh();
  }

  return (
    <div className="grid gap-3 rounded-lg bg-muted/50 p-3">
      {required ? <p className="text-meta text-warning" role="note">This criterion asks for production verification. A local or dev check is kept but does not satisfy it.</p> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_11rem_11rem_9rem_minmax(0,1fr)]">
        <label className="grid gap-1 text-meta text-muted-foreground" htmlFor={ids.state}>Result
          <Select id={ids.state} value={state} onChange={event => setState(event.target.value as VerifyState)} className="text-foreground">
            {SETTABLE.map(option => <option key={option} value={option}>{VERIFY_LABEL[option]}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-meta text-muted-foreground" htmlFor={ids.kind}>Evidence kind
          <Select id={ids.kind} value={kind} onChange={event => setKind(event.target.value as EvidenceKind)} className="text-foreground">
            <option value="tool">{EVIDENCE_LABEL.tool}</option>
            <option value="human">{EVIDENCE_LABEL.human}</option>
            <option value="ai">{EVIDENCE_LABEL.ai}</option>
          </Select>
        </label>
        <label className="grid gap-1 text-meta text-muted-foreground" htmlFor={ids.category}>Category
          <Select id={ids.category} value={category} onChange={event => setCategory(event.target.value as EvidenceCategory | '')} className="text-foreground">
            <option value="">—</option>
            {EVIDENCE_CATEGORIES.map(option => <option key={option} value={option}>{EVIDENCE_CATEGORY_LABEL[option]}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-meta text-muted-foreground" htmlFor={ids.environment}>Where checked
          <Select id={ids.environment} value={environment} onChange={event => setEnvironment(event.target.value as EvidenceEnvironment)} className="text-foreground">
            {EVIDENCE_ENVIRONMENTS.map(option => <option key={option} value={option}>{ENVIRONMENT_LABEL[option]}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-meta text-muted-foreground" htmlFor={ids.evidence}>Evidence
          <input id={ids.evidence} value={evidence} onChange={event => setEvidence(event.target.value)} placeholder="e.g. ./gradlew :api:test — ExcelAuthTest 8 passed"
            className="h-input rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50" />
        </label>
      </div>
      {(state === 'blocked' || state === 'not-applicable' || state === 'failed') ? (
        <label className="grid gap-1 text-meta text-muted-foreground" htmlFor={ids.note}>{state === 'blocked' ? 'What blocks it' : state === 'failed' ? 'What failed (optional)' : 'Why it does not apply'}
          <TextArea id={ids.note} value={note} onChange={event => setNote(event.target.value)} className="min-h-16 text-foreground" />
        </label>
      ) : null}
      {stale ? <p className="text-meta text-warning" role="note">{STALE_EVIDENCE_ERROR}</p> : null}
      {environment === 'local' && evidence.trim() ? <p className="text-meta text-muted-foreground">Axio records the commit and working tree with a local check. If the code changes afterwards, this criterion needs verifying again.</p> : null}
      {state === 'passed' && kind === 'ai' ? <p className="text-meta text-warning">An AI statement is kept as a suggestion and does not count as evidence. Passed needs tool-observed or human-confirmed evidence.</p> : null}
      {state === 'passed' && (category === 'gradle-build' || category === 'maven-build') ? <p className="text-meta text-warning">A successful build shows the code compiles, not that this criterion is met. Add a test result or a check you made.</p> : null}
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={save} disabled={busy || needsNew} title={needsNew ? 'Passed needs evidence for the current requirement.' : undefined}>{busy ? 'Saving…' : 'Save result'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

const VIEWS = [
  { id: 'all', label: 'All', has: () => true },
  { id: 'pending', label: 'Pending', has: (state: VerifyState) => state === 'not-tested' || state === 'running' || state === 'needs-reverify' },
  { id: 'failed', label: 'Failed', has: (state: VerifyState) => state === 'failed' },
  { id: 'blocked', label: 'Blocked', has: (state: VerifyState) => state === 'blocked' },
  { id: 'passed', label: 'Passed', has: (state: VerifyState) => state === 'passed' || state === 'not-applicable' },
] as const;
type ViewId = (typeof VIEWS)[number]['id'];

/**
 * Verify: a compact checklist, one row per acceptance criterion. A row shows its state,
 * number and what is expected; opening it shows the full criterion, the evidence behind
 * the result and the form to record one. Readiness comes from these rows only; WE-ADP's
 * status is neither read nor changed, and an AI claim never passes a criterion.
 */
/** Which criterion to verify next: changed or stale first, then failed, blocked, untested. */
const NEXT_ORDER: VerifyState[] = ['needs-reverify', 'failed', 'blocked', 'running', 'not-tested'];

export function TrdVerify({ record, readiness, worktree, focus, issue }: {
  record: WorkRecord;
  readiness: Readiness;
  /** The connected project's current working-tree fingerprint, when read. */
  worktree?: string | null | undefined;
  /** A criterion to open, e.g. from an issue's "Attach evidence". */
  focus?: string | null | undefined;
  /** The current issue, offered as a filter. */
  issue?: { title: string; criteria: string[] } | null | undefined;
}) {
  const criteria = useMemo(() => record.remote?.acceptanceCriteria ?? [], [record.remote]);
  const since = useMemo(() => revisionSince(record), [record]);
  const states = useMemo(() => new Map(criteria.map(criterion => [criterion.id, effectiveState(record.local.results[criterion.id], criterion, since[criterion.id], worktree)])), [criteria, record.local.results, since, worktree]);
  const [view, setView] = useState<ViewId | 'issue'>(issue ? 'issue' : 'all');
  const [open, setOpen] = useState<string | null>(focus ?? null);
  // Mounted when Verify opens, so the criterion to open is its first state; this only scrolls to it.
  useEffect(() => {
    if (!focus) return;
    requestAnimationFrame(() => document.getElementById(`criterion-${focus}`)?.scrollIntoView({ block: 'center' }));
  }, [focus]);
  const [editing, setEditing] = useState<string | null>(null);
  const listId = useId();
  const { counts } = readiness;

  if (criteria.length === 0) {
    return (
      <EmptyState title="No acceptance criteria are loaded">
        {record.provider === 'manual' ? 'Import the TRD again with its criteria.' : 'Refresh the TRD to read them.'} Without them Axio cannot tell whether the TRD is ready for review.
      </EmptyState>
    );
  }

  const inIssue = new Set(issue?.criteria ?? []);
  const shown = view === 'issue' && issue
    ? criteria.filter(criterion => inIssue.has(criterion.id))
    : criteria.filter(criterion => (VIEWS.find(entry => entry.id === view) ?? VIEWS[0]).has(states.get(criterion.id)!));
  // One clear next verification step, inside the current issue when there is one.
  const pool = issue ? criteria.filter(criterion => inIssue.has(criterion.id)) : criteria;
  const nextUp = NEXT_ORDER.map(state => pool.find(criterion => states.get(criterion.id) === state)).find(Boolean) ?? null;
  const staleCount = criteria.filter(criterion => staleByCode(record.local.results[criterion.id], criterion, since[criterion.id], worktree)).length;
  const percent = Math.round((readiness.verified / readiness.total) * 100);

  return (
    <div className="grid gap-4">
      <div className="grid gap-2" role="status">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-sm font-medium tabular-nums">{readiness.verified} of {readiness.total} verified</span>
          <span className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-muted sm:max-w-64" aria-hidden>
            <span className={cn('block h-full rounded-full', readiness.ready ? 'bg-success' : 'bg-primary')} style={{ width: `${percent}%` }} />
          </span>
          <span className={cn('ml-auto inline-flex items-center gap-1.5 text-body-sm font-medium', readiness.ready ? 'text-success' : 'text-muted-foreground')}>
            {readiness.ready ? <CheckCircle2 className="size-4" aria-hidden /> : <CircleDashed className="size-4" aria-hidden />}
            Review readiness: {readiness.ready ? 'Ready' : 'Not ready'}
          </span>
        </div>
        {/* Blockers stay visible; the routine "not tested" count is in the filters below. */}
        {counts.failed || counts.blocked || counts['needs-reverify'] ? (
          <p className="text-body-sm text-warning">{readiness.reasons.filter(reason => !/not tested|running/.test(reason)).join(' · ')}</p>
        ) : null}
      </div>

      {staleCount ? <p className="text-body-sm text-warning" data-testid="code-changed">The code changed after {staleCount} local check{staleCount === 1 ? '' : 's'}. {staleCount === 1 ? 'It needs' : 'They need'} verifying again on the current code.</p> : null}
      {nextUp ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm" data-testid="next-verification">
          <span className="text-muted-foreground">Next to verify:</span>
          <span className="font-mono text-meta">{nextUp.id}</span>
          <span className="text-ko min-w-0 flex-1 truncate font-medium">{headline(nextUp)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => { setOpen(nextUp.id); setEditing(nextUp.id); requestAnimationFrame(() => document.getElementById(`criterion-${nextUp.id}`)?.scrollIntoView({ block: 'center' })); }}>
            {states.get(nextUp.id) === 'needs-reverify' ? 'Verify again' : 'Record evidence'}
          </Button>
        </div>
      ) : null}

      <JunitImport recordKey={record.key} criteria={criteria} projectId={record.local.projectId} />

      <div role="group" aria-label="Show criteria" className="flex flex-wrap gap-1">
        {issue ? (
          <button type="button" aria-pressed={view === 'issue'} onClick={() => setView('issue')}
            className={cn('flex h-control-compact items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring', view === 'issue' ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
            Issue: <span className="max-w-40 truncate">{issue.title}</span><span className="text-meta text-muted-foreground tabular-nums">{issue.criteria.length}</span>
          </button>
        ) : null}
        {VIEWS.map(entry => {
          const count = criteria.filter(criterion => entry.has(states.get(criterion.id)!)).length;
          if (entry.id !== 'all' && entry.id !== 'pending' && count === 0) return null;
          return (
            <button key={entry.id} type="button" aria-pressed={view === entry.id} onClick={() => setView(entry.id)}
              className={cn('flex h-control-compact items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring', view === entry.id ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
              {entry.label}<span className="text-meta text-muted-foreground tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? <p className="text-sm text-muted-foreground">No criteria in this view.</p> : (
        <ul id={listId} aria-label="Acceptance criteria" className="divide-y divide-border/60 border-y border-border/60">
          {shown.map(criterion => {
            const result = record.local.results[criterion.id];
            const state = states.get(criterion.id)!;
            const expanded = open === criterion.id;
            const panel = `${listId}-${criterion.id}`;
            return (
              <li key={criterion.id} id={`criterion-${criterion.id}`}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panel}
                  onClick={() => { setOpen(expanded ? null : criterion.id); setEditing(null); }}
                  className="grid w-full grid-cols-[auto_4.5rem_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <StateMark state={state} />
                  <span className="font-mono text-meta text-muted-foreground">{criterion.id}</span>
                  <span className={cn('text-read min-w-0', expanded ? 'font-medium' : 'line-clamp-1')}>{headline(criterion)}</span>
                  <span className="flex items-center gap-2">
                    <span className={cn('hidden text-body-sm sm:inline', state === 'not-tested' && 'sm:hidden', state === 'failed' ? 'text-destructive' : state === 'passed' ? 'text-foreground' : 'text-muted-foreground')}>{VERIFY_LABEL[state]}</span>
                    <span className={cn('sr-only', state !== 'not-tested' && 'sm:hidden')}>{VERIFY_LABEL[state]}</span>
                    <ChevronRight className={cn('size-4 text-muted-foreground transition-transform motion-reduce:transition-none', expanded && 'rotate-90')} aria-hidden />
                  </span>
                </button>
                <div id={panel} hidden={!expanded} className="grid gap-3 px-2 pt-1 pb-4 sm:pl-[calc(1rem+4.5rem+1.5rem+0.5rem)]">
                  {expanded ? (
                    <>
                      {state === 'needs-reverify' ? <ChangedRequirement record={record} criterion={criterion} /> : null}
                      <dl className="measure grid grid-cols-1 gap-x-4 gap-y-2 text-read sm:grid-cols-[8rem_minmax(0,1fr)]">
                        {criterion.given ? <><dt className="text-muted-foreground">Given</dt><dd className="text-ko">{criterion.given}</dd></> : null}
                        <dt className="text-muted-foreground">{criterion.expected ? 'Expected result' : 'Criterion'}</dt><dd className="text-ko">{criterion.expected ?? criterion.text}</dd>
                        {criterion.verifyMethod ? <><dt className="text-muted-foreground">How to verify</dt><dd className="text-ko">{criterion.verifyMethod}</dd></> : null}
                        {requiredEnvironment(criterion) ? <><dt className="text-muted-foreground">Environment</dt><dd className="text-warning">Production verification required</dd></> : null}
                        <dt className="text-muted-foreground">Evidence</dt>
                        <dd>
                          {result?.evidence.length ? (
                            <ul className="grid gap-1">
                              {[...result.evidence].reverse().map((entry, index) => {
                                const historical = !evidenceIsCurrent(entry, result, criterion, since[criterion.id]);
                                return (
                                <li key={index} className={cn('break-words', historical && 'text-muted-foreground')} data-historical={historical || undefined}>
                                  {historical ? <span className="mr-1.5 rounded border px-1.5 py-0.5 text-meta" title="Recorded for an earlier version of this requirement. Kept, but it does not count now.">Historical</span> : null}
                                  {!historical && !codeUnchanged(entry, worktree) ? <span className="mr-1.5 rounded border border-warning/50 px-1.5 py-0.5 text-meta text-warning" title="The code changed after this local check. Kept, but it does not count now.">Code changed</span> : null}
                                  <span className={cn('mr-1.5 rounded px-1.5 py-0.5 text-meta', countsAsEvidence(entry) ? 'bg-muted' : 'bg-warning/15 text-warning')}>{EVIDENCE_LABEL[entry.kind]}{entry.category ? ` · ${EVIDENCE_CATEGORY_LABEL[entry.category]}` : ''}{entry.environment ? ` · ${ENVIRONMENT_LABEL[entry.environment]}` : ''}</span>
                                  {entry.text}
                                  <span className="ml-1.5 text-meta text-muted-foreground">{formatWhen(entry.at)}</span>
                                </li>
                                );
                              })}
                            </ul>
                          ) : <span className="text-muted-foreground">None recorded</span>}
                        </dd>
                        {result?.note ? <><dt className="text-muted-foreground">Note</dt><dd className="break-words">{result.note}</dd></> : null}
                        <dt className="text-muted-foreground">Last verified</dt><dd>{result?.at ? formatWhen(result.at) : '—'}</dd>
                      </dl>
                      {editing === criterion.id ? (
                        <EditResult record={record} criterion={criterion} since={since[criterion.id]} worktree={worktree} onDone={() => setEditing(null)} />
                      ) : (
                        <Button type="button" size="sm" variant="outline" className="justify-self-start" aria-label={`Record result for ${criterion.id}`} onClick={() => setEditing(criterion.id)}>Attach evidence</Button>
                      )}
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-meta text-muted-foreground">Tool-observed: a command you ran and its result. Human-confirmed: something you checked yourself. An AI suggestion is kept but never counts, and a build alone never passes a criterion.</p>
    </div>
  );
}
