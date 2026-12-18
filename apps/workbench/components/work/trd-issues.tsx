'use client';

import { useRouter } from 'next/navigation';
import { useId, useMemo, useState } from 'react';
import { ArrowRight, Paperclip, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { FormError, Select } from '@/components/fields';
import { send } from '@/lib/client/api';
import type { AcceptanceCriterion, WorkRecord } from '@/lib/work/types';
import {
  ISSUE_PROGRESS, ISSUE_PROGRESS_LABEL, issueStatuses, nextIncompleteIssue, resumeIssue, storedIssues, suggestIssues, unassignedCriteria,
  type CriterionState, type WorkIssue,
} from '@/lib/work/issues';


/**
 * Optional issues: the TRD's acceptance criteria grouped into pieces of work. Lives inside
 * the TRD workspace; the criteria themselves (ids, wording, source) are never changed.
 */
export function TrdIssues({ record, states, onVerify }: {
  record: WorkRecord;
  /** Each criterion's verification state, as the Verify tab computes it. */
  states: Readonly<Record<string, CriterionState>>;
  /** Opens Verify on one criterion, to attach evidence. */
  onVerify: (criterionId: string) => void;
}) {
  const router = useRouter();
  const criteria = useMemo(() => record.remote?.acceptanceCriteria ?? [], [record.remote]);
  const saved = storedIssues(record.local.issues);
  const [draft, setDraft] = useState<WorkIssue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function patch(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const reply = await send('PATCH', `/api/work/trds/${record.key}`, body);
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return false; }
    router.refresh();
    return true;
  }

  if (criteria.length === 0) return null;

  if (draft) {
    return (
      <IssueEditor
        criteria={criteria}
        draft={draft}
        setDraft={setDraft}
        busy={busy}
        error={error}
        onCancel={() => { setDraft(null); setError(null); }}
        onConfirm={async () => {
          const issues = draft.filter(issue => issue.criteria.length > 0);
          const current = saved?.current && issues.some(issue => issue.id === saved.current) ? saved.current : issues[0]?.id ?? null;
          if (await patch({ issues: { issues, current } })) setDraft(null);
        }}
      />
    );
  }

  if (!saved) {
    return (
      <section aria-labelledby="issues-heading" className="grid gap-2 rounded-md border border-dashed px-3 py-3">
        <h2 id="issues-heading" className="text-sm font-semibold">Issues <span className="font-normal text-muted-foreground">· optional</span></h2>
        <p className="text-body-sm text-muted-foreground">Group the {criteria.length} acceptance criteria into smaller pieces of work and take them one at a time. Axio suggests a grouping from the criteria&apos;s wording; you edit and confirm it. Local only, never sent to WE-ADP.</p>
        <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => setDraft(suggestIssues(criteria))} data-testid="suggest-issues">Suggest issues</Button>
      </section>
    );
  }

  const statuses = issueStatuses(saved, states);
  const current = resumeIssue(saved);
  const next = nextIncompleteIssue(saved, current?.id ?? null);
  const unassigned = unassignedCriteria(saved, criteria);
  const done = saved.issues.filter(issue => issue.progress === 'done').length;

  return (
    <section aria-labelledby="issues-heading" className="grid gap-3" data-testid="issues">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="issues-heading" className="text-sm font-semibold">Issues</h2>
        <span className="text-meta text-muted-foreground tabular-nums">{done} of {saved.issues.length} done</span>
        <span className="ml-auto flex gap-1">
          {next ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => patch({ currentIssue: next.id })} data-testid="next-issue">Next issue<ArrowRight className="size-4" aria-hidden /></Button> : null}
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(saved.issues.map(issue => ({ ...issue })))}>Edit grouping</Button>
        </span>
      </div>
      {unassigned.length ? (
        <p className="text-body-sm text-warning" role="note">Not in any issue (added after grouping): {unassigned.join(', ')}. <button type="button" className="underline underline-offset-4" onClick={() => setDraft([...saved.issues.map(issue => ({ ...issue })), { id: freshId(saved.issues), title: 'New criteria', criteria: unassigned, files: [], progress: 'todo' }])}>Group them</button></p>
      ) : null}
      <p className="text-meta text-muted-foreground">Issue progress is your own marker. A criterion counts as verified only from recorded evidence.</p>
      <ul className="grid gap-2">
        {statuses.map(({ issue, verified, total, remaining }) => {
          const isCurrent = issue.id === current?.id;
          return (
            <li key={issue.id} className={cn('grid gap-2 rounded-md border px-3 py-2', isCurrent && 'border-primary/60 bg-primary/5')} data-current={isCurrent || undefined}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ko min-w-0 flex-1 text-sm font-medium break-words">{issue.title}</span>
                {isCurrent ? <span className="rounded bg-primary/10 px-1.5 py-0.5 text-meta text-primary">Current</span> : (
                  <button type="button" disabled={busy} onClick={() => patch({ currentIssue: issue.id })} className="rounded-sm text-meta text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Work on this</button>
                )}
                <span className="text-meta text-muted-foreground tabular-nums" title="Criteria verified with current evidence">{verified}/{total} verified</span>
                <label className="sr-only" htmlFor={`progress-${issue.id}`}>Progress of {issue.title}</label>
                <Select id={`progress-${issue.id}`} value={issue.progress} disabled={busy} onChange={event => void patch({ issueProgress: { id: issue.id, progress: event.target.value } })} className="h-control-compact w-32 text-body-sm">
                  {ISSUE_PROGRESS.map(option => <option key={option} value={option}>{ISSUE_PROGRESS_LABEL[option]}</option>)}
                </Select>
              </div>
              <p className="flex flex-wrap gap-1.5">
                {issue.criteria.map(id => (
                  <button key={id} type="button" onClick={() => onVerify(id)} title={remaining.includes(id) ? `${id}: not verified. Attach evidence.` : `${id}: verified`}
                    className={cn('rounded border px-1.5 py-0.5 font-mono text-meta outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', remaining.includes(id) ? 'text-muted-foreground' : 'border-success/50 text-success')}>
                    {id}
                  </button>
                ))}
              </p>
              {issue.progress === 'done' && remaining.length ? <p className="text-meta text-warning">Marked done, but {remaining.length} criterion{remaining.length === 1 ? ' is' : 's are'} not verified yet.</p> : null}
              <IssueFiles issue={issue} busy={busy} onChange={files => patch({ issues: { issues: saved.issues.map(entry => entry.id === issue.id ? { ...entry, files } : entry), current: saved.current } })} />
            </li>
          );
        })}
      </ul>
      <FormError message={error} />
      <button type="button" disabled={busy} onClick={() => void patch({ issues: null })} className="justify-self-start rounded-sm text-meta text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Remove grouping (criteria and results are kept)</button>
    </section>
  );
}

function freshId(issues: readonly WorkIssue[]): string {
  let index = issues.length + 1;
  while (issues.some(issue => issue.id === `issue-${index}`)) index += 1;
  return `issue-${index}`;
}

/** Relevant files: repository-relative paths the person notes. Axio does not open them here. */
function IssueFiles({ issue, busy, onChange }: { issue: WorkIssue; busy: boolean; onChange: (files: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState('');
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-meta">
      {issue.files.map(file => (
        <span key={file} className="inline-flex max-w-full items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono">
          <span className="truncate" title={file}>{file}</span>
          <button type="button" disabled={busy} aria-label={`Remove ${file}`} onClick={() => onChange(issue.files.filter(entry => entry !== file))} className="rounded-sm outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3" aria-hidden /></button>
        </span>
      ))}
      {adding ? (
        <form className="flex items-center gap-1" onSubmit={event => { event.preventDefault(); const value = path.trim().replace(/\\/g, '/'); if (value) onChange([...issue.files, value]); setPath(''); setAdding(false); }}>
          <label htmlFor={id} className="sr-only">File path in the repository</label>
          <input id={id} autoFocus value={path} onChange={event => setPath(event.target.value)} placeholder="src/main/…/NoticeController.java" className="h-7 w-64 rounded-md border border-input bg-background px-2 font-mono text-meta outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <Button type="submit" size="sm" variant="outline" className="h-7">Add</Button>
          <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setAdding(false)}>Cancel</Button>
        </form>
      ) : (
        <button type="button" disabled={busy} onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"><Paperclip className="size-3" aria-hidden />Attach file</button>
      )}
    </div>
  );
}

/** Edits a proposed or saved grouping. Every criterion stays in exactly one issue. */
function IssueEditor({ criteria, draft, setDraft, busy, error, onCancel, onConfirm }: {
  criteria: readonly AcceptanceCriterion[];
  draft: WorkIssue[];
  setDraft: (next: WorkIssue[]) => void;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const owner = new Map(draft.flatMap(issue => issue.criteria.map(id => [id, issue.id] as const)));
  const order = new Map(criteria.map((criterion, index) => [criterion.id, index]));

  function move(criterionId: string, target: string) {
    let issues = draft.map(issue => ({ ...issue, criteria: issue.criteria.filter(id => id !== criterionId) }));
    if (target === 'new') issues = [...issues, { id: freshId(issues), title: 'New issue', criteria: [criterionId], files: [], progress: 'todo' }];
    else issues = issues.map(issue => issue.id === target ? { ...issue, criteria: [...issue.criteria, criterionId].sort((a, b) => order.get(a)! - order.get(b)!) } : issue);
    setDraft(issues);
  }

  const visible = draft.filter(issue => issue.criteria.length > 0);
  return (
    <section aria-labelledby="issue-editor-heading" className="grid gap-3 rounded-md border px-3 py-3" data-testid="issue-editor">
      <h2 id="issue-editor-heading" className="text-sm font-semibold">Group criteria into issues</h2>
      <p className="text-body-sm text-muted-foreground">A suggestion from the criteria&apos;s wording. Rename issues and move criteria; nothing is saved until you confirm. Each criterion keeps its id and text.</p>
      <ul className="grid gap-3">
        {visible.map(issue => (
          <li key={issue.id} className="grid gap-1.5">
            <label className="sr-only" htmlFor={`title-${issue.id}`}>Issue name</label>
            <input id={`title-${issue.id}`} value={issue.title} maxLength={80} onChange={event => setDraft(draft.map(entry => entry.id === issue.id ? { ...entry, title: event.target.value } : entry))}
              className="text-ko h-8 rounded-md border border-input bg-background px-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <ul className="grid gap-1 pl-2">
              {issue.criteria.map(id => {
                const criterion = criteria.find(entry => entry.id === id);
                return (
                  <li key={id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_10rem] items-center gap-2 text-body-sm">
                    <span className="font-mono text-meta text-muted-foreground">{id}</span>
                    <span className="text-ko truncate" title={criterion?.text}>{criterion?.expected ?? criterion?.text}</span>
                    <label className="sr-only" htmlFor={`move-${id}`}>Issue for {id}</label>
                    <Select id={`move-${id}`} value={owner.get(id)} onChange={event => move(id, event.target.value)} className="h-7 text-meta">
                      {visible.map(option => <option key={option.id} value={option.id}>{option.title || option.id}</option>)}
                      <option value="new">New issue…</option>
                    </Select>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted-foreground tabular-nums">{visible.length} issues · {owner.size} of {criteria.length} criteria grouped</p>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={onConfirm} disabled={busy || visible.some(issue => !issue.title.trim())} data-testid="confirm-issues">{busy ? 'Saving…' : 'Confirm issues'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </section>
  );
}
