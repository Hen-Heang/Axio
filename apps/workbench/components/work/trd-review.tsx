'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { cn } from '@ax-harness/reference/lib/utils';
import { send } from '@/lib/client/api';
import type { WorkRecord } from '@/lib/work/types';
import { isFailing, isPending, REVIEW_SCOPE_LABEL, REVIEW_STATE_LABEL, type ReviewStatus } from '@/lib/work/review-state';

/**
 * Review feedback from WE-ADP, verbatim, with the person's own local remediation note
 * per item. Marking an item addressed is local; it resolves nothing in WE-ADP.
 */
export function TrdReview({ record, status }: { record: WorkRecord; status: ReviewStatus }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const items = record.review?.items ?? [];

  async function mark(index: number, addressed: boolean, note: string) {
    setError(null);
    const reply = await send('PATCH', `/api/work/trds/${record.key}`, { reviewNote: { index, addressed, note } });
    if (!reply.ok) setError(reply.error);
    router.refresh();
  }

  if (!record.review) {
    return <p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">No review feedback{record.provider === 'manual' ? ' (manual imports carry none).' : '. Refresh the TRD to read the latest review.'}</p>;
  }

  const summary = record.review.summary;
  // Judged, failing, or noted by the person: shown. Not judged by WE-ADP yet: folded.
  const indexed = items.map((item, index) => ({ item, index }));
  const notJudged = ({ item, index }: (typeof indexed)[number]) => (!item.verdict?.trim() || isPending(item.verdict)) && !item.reason?.trim() && !record.local.reviewNotes[String(index)];
  const attention = indexed.filter(entry => !notJudged(entry));
  const waiting = indexed.filter(notJudged);
  return (
    <div className="grid gap-3">
      <section aria-label="Review status" className={cn('grid gap-1 rounded-md border px-3 py-2 text-sm', status.state === 'failed' ? 'border-destructive/40 bg-destructive/5' : status.state === 'unknown' ? 'border-amber-500/40 bg-amber-500/5' : 'bg-muted/30')}>
        <p><span className="font-medium">{REVIEW_STATE_LABEL[status.state]}</span> <span className="text-muted-foreground">· {status.reason}</span></p>
        {summary ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            WE-ADP counts: {[['passed', summary.passed], ['failed', summary.failed], ['pending', summary.pending], ['request conditions failed', summary.criteriaFailed], ['security fixes', summary.securityFixes]].filter(([, count]) => typeof count === 'number').map(([label, count]) => `${count} ${label}`).join(' · ')}
            {typeof summary.total === 'number' ? ` of ${summary.total} checks` : ''}
          </p>
        ) : null}
      </section>
      {record.review.reworkPrompt ? (
        <section className="grid gap-1">
          <h2 className="text-sm font-semibold">Rework instruction <span className="font-normal text-muted-foreground">· reviewer text from WE-ADP, not run</span></h2>
          <div className="rounded-md border bg-muted/20 p-3 text-sm whitespace-pre-wrap break-words">{record.review.reworkPrompt}</div>
        </section>
      ) : null}
      {/* Items needing attention are listed; the ones WE-ADP has not judged yet fold into one line. */}
      {attention.length ? <ul className="grid gap-2">{attention.map(renderItem)}</ul> : null}
      {waiting.length ? (
        <details className="group rounded-md border px-3 py-2" data-testid="review-waiting" open={attention.length === 0 && waiting.length <= 3}>
          <summary className="cursor-pointer text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="font-medium">{waiting.length} item{waiting.length === 1 ? '' : 's'} not judged yet</span>
            <span className="text-muted-foreground"> · nothing to do until WE-ADP reviews {waiting.length === 1 ? 'it' : 'them'}</span>
          </summary>
          <ul className="mt-2 grid gap-2">{waiting.map(renderItem)}</ul>
        </details>
      ) : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">After a fix, record the criterion again in Verify. Marking an item addressed does not tell WE-ADP anything.</p>
    </div>
  );

  function renderItem({ item, index }: { item: (typeof items)[number]; index: number }) {
          {
          const local = record.local.reviewNotes[String(index)];
          const failing = isFailing(item.verdict);
          return (
            <li key={index} className={cn('grid gap-2 rounded-md border p-3', failing && !local?.addressed && (status.state === 'failed' ? 'border-destructive/40' : 'border-amber-500/40'))}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {item.scope ? <span className="text-muted-foreground">{REVIEW_SCOPE_LABEL[item.scope]}</span> : null}
                {item.criterionId ? <span className="font-mono">{item.criterionId}</span> : null}
                {item.verdict ? <span className={cn('rounded px-1.5 py-0.5', failing ? 'bg-destructive/10 text-destructive' : /^manual$/i.test(item.verdict.trim()) ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-muted')} title={/^manual$/i.test(item.verdict.trim()) ? 'WE-ADP leaves this for a person to check' : undefined}>{item.verdict}{item.label ? ` · ${item.label}` : ''}</span> : null}
                {item.at ? <span className="text-muted-foreground">{item.at.slice(0, 10)}</span> : null}
                {local?.addressed ? <span className="rounded bg-muted px-1.5 py-0.5">Addressed locally</span> : null}
              </div>
              <p className="text-read measure">{item.text}</p>
              {item.reason ? <p className="text-sm break-words text-muted-foreground">{failing ? 'Reviewer' : 'Evidence'}: {item.reason}</p> : null}
              <ReviewNoteEditor
                initial={local?.note ?? ''}
                addressed={local?.addressed ?? false}
                onSave={(addressed, note) => void mark(index, addressed, note)}
              />
            </li>
          );
          }
  }
}

/**
 * A review item's local note: saved when the field loses focus or on Enter, so there is no
 * button per item. The draft stays in the field until it is saved; Escape restores the saved note.
 */
function ReviewNoteEditor({ initial, addressed, onSave }: { initial: string; addressed: boolean; onSave: (addressed: boolean, note: string) => void }) {
  const [note, setNote] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const dirty = note !== saved;
  const commit = () => { if (!dirty) return; onSave(addressed, note); setSaved(note); };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="min-w-48 flex-1">
        <span className="sr-only">Local remediation note (saved when you leave the field)</span>
        <input value={note} onChange={event => setNote(event.target.value)} onBlur={commit}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } else if (event.key === 'Escape') setNote(saved); }}
          placeholder="Local note: what you changed or checked"
          className="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </label>
      <label className="inline-flex items-center gap-1.5 text-sm">
        <input type="checkbox" checked={addressed} onChange={event => { onSave(event.target.checked, note); setSaved(note); }} className="size-4" />
        Addressed
      </label>
      <span className="w-14 text-meta text-muted-foreground" aria-live="polite">{dirty ? 'Unsaved' : note ? 'Saved' : ''}</span>
    </div>
  );
}
