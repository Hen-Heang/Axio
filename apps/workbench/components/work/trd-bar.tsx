'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AlertTriangle, ClipboardList, Sparkles } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { branchSituation } from '@/lib/work/branch';
import type { ContextSection } from '@/lib/work/context';
import { REVIEW_STATE_LABEL, type ReviewStatus } from '@/lib/work/review-state';
import { AiActions, ProviderNote } from './trd-context';

/**
 * The TRD a workspace belongs to, in the task header: its number (back to the TRD page),
 * local verification, the review's state, a branch warning and the five AI actions.
 * Everything is read-only here; the actions only copy text.
 */
export function TrdBar({ recordKey, externalId, verified, total, review, branch, expectedBranch, module, sections }: {
  recordKey: string; externalId: string; verified: number; total: number; review: ReviewStatus;
  branch: string | null; expectedBranch: string | null; module: string | null; sections: ContextSection[];
}) {
  const [actions, setActions] = useState(false);
  const situation = branchSituation({ current: branch, expected: expectedBranch, externalId });
  return (
    <div className="mt-1 grid gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs" data-testid="trd-bar">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href={`/work/${recordKey}`} className="inline-flex items-center gap-1 rounded-sm font-mono font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          <ClipboardList className="size-3.5" aria-hidden />{externalId}
        </Link>
        {module ? <span className="text-muted-foreground">Module {module}</span> : null}
        <span className="tabular-nums">{total ? `${verified}/${total} verified locally` : 'No acceptance criteria'}</span>
        {review.state !== 'none' ? <span className={cn(review.state === 'failed' ? 'text-destructive' : review.state === 'unknown' || review.state === 'pending' ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground')} title={review.reason}>{REVIEW_STATE_LABEL[review.state]}</span> : null}
        {situation.message ? <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300"><AlertTriangle className="size-3.5" aria-hidden />{situation.message}</span> : null}
        <span className="flex-1" />
        <button type="button" aria-expanded={actions} onClick={() => setActions(value => !value)} className="inline-flex h-7 items-center gap-1 rounded-md border bg-background px-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          <Sparkles className="size-3.5" aria-hidden />AI actions
        </button>
      </div>
      {actions ? (
        <div className="grid gap-2">
          <AiActions sections={sections} />
          <ProviderNote />
        </div>
      ) : null}
    </div>
  );
}
