import type { ReviewState } from './review-state';

/**
 * WE-ADP's official status and Axio's local evidence are two sources of truth, shown
 * side by side and never merged:
 * - A DONE TRD is "Completed in WE-ADP" whatever Axio holds; Axio never changes that.
 * - Local evidence is complete only when every criterion has a current recorded result.
 *   A clean working tree, a finished conversation or an AI's claim are not evidence.
 * - "Archived locally" is the person's own choice to put a TRD away in Axio. It changes
 *   nothing in WE-ADP and deletes nothing.
 * Pure, so the rules are tested apart from the pages. Returns null for open TRDs that
 * are not archived: their everyday next step applies.
 */

export type ReconcileId = 'archived' | 'done-incomplete' | 'done-complete';
export type ReconcileAction = 'review-evidence' | 'continue-verification' | 'archive' | 'restore';

export interface ReconcileInput {
  official: string | null;
  verified: number;
  total: number;
  review: ReviewState;
  archived: boolean;
}

export interface Reconciled {
  id: ReconcileId;
  headline: string;
  detail: string;
  /** In order; the first is the primary one. */
  actions: ReconcileAction[];
}

export const RECONCILE_ACTION_LABEL: Record<ReconcileAction, string> = {
  'review-evidence': 'Review evidence',
  'continue-verification': 'Continue local verification',
  archive: 'Archive locally',
  restore: 'Restore from archive',
};

export function isOfficiallyDone(status: string | null | undefined): boolean {
  return status?.trim().toUpperCase() === 'DONE';
}

function evidence(verified: number, total: number): string {
  if (total === 0) return 'No acceptance criteria are loaded, so there is no local evidence to compare.';
  return `${verified} of ${total} criteria verified locally.`;
}

export function reconcile(input: ReconcileInput): Reconciled | null {
  const done = isOfficiallyDone(input.official);
  const pending = input.review === 'pending' ? ' The review is still pending in WE-ADP.' : '';
  if (input.archived) {
    return {
      id: 'archived',
      headline: 'Archived locally',
      detail: `Kept out of Continue working and Review in Axio. ${evidence(input.verified, input.total)} WE-ADP is unchanged.`,
      actions: ['restore', 'review-evidence'],
    };
  }
  if (!done) return null;
  const complete = input.total > 0 && input.verified >= input.total;
  if (complete) {
    return {
      id: 'done-complete',
      headline: 'Completed in WE-ADP',
      detail: `Local evidence complete: ${evidence(input.verified, input.total)}${pending}`,
      actions: ['review-evidence', 'archive'],
    };
  }
  return {
    id: 'done-incomplete',
    headline: 'Completed in WE-ADP',
    detail: `Local verification evidence incomplete: ${evidence(input.verified, input.total)}${pending} WE-ADP's status is not changed by Axio, and a clean working tree is not evidence.`,
    actions: ['review-evidence', 'continue-verification', 'archive'],
  };
}
