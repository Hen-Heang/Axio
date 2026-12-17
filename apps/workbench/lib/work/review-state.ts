import type { ExternalReview, ReviewItem } from './types';

/**
 * Review status, kept apart from the official WE-ADP status and from local verification.
 *
 * WE-ADP's review (get_trd_review) holds per-criterion `checks`, the work request's own
 * completion conditions (`requestCriteria`), a `summary` of counts and sometimes a rework
 * instruction. Its items carry no resolution: a failed item says it failed, not whether
 * it was fixed later. So "Review failed" is shown only while the TRD is open (WAIT or
 * RUNNING) — the review is then the current one. On a DONE TRD failed items are
 * "Resolution unknown": Axio cannot tell, and does not guess. Failed items the person
 * marked as addressed in Axio become "Historical feedback".
 */
export const REVIEW_STATES = ['none', 'pending', 'passed', 'failed', 'historical', 'unknown'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const REVIEW_STATE_LABEL: Record<ReviewState, string> = {
  none: 'No review information',
  pending: 'Review pending',
  passed: 'Review passed',
  failed: 'Review failed',
  historical: 'Historical feedback',
  unknown: 'Resolution unknown',
};

const FAILING = /^(fail|failed|n|no|false|reject|rejected|security|미통과|불합격)$/i;
const PENDING = /^(pending|wait|waiting|todo|대기|미확인)$/i;

/** Review verdicts that mean "not passed". Anything else is shown, not counted. */
export function isFailing(verdict: string | undefined): boolean {
  return !!verdict && FAILING.test(verdict.trim());
}

export function isPending(verdict: string | undefined): boolean {
  return !!verdict && PENDING.test(verdict.trim());
}

export interface ReviewStatus {
  state: ReviewState;
  /** Failed items (and security fixes counted only in the summary). */
  failed: number;
  /** Failed items the person has not marked as addressed. */
  open: number;
  pending: number;
  /** One sentence saying why, from the data. */
  reason: string;
}

export function reviewStatus(input: {
  review: ExternalReview | null | undefined;
  officialStatus: string | null | undefined;
  /** Indexes of review items the person marked addressed. */
  addressed: (index: number) => boolean;
}): ReviewStatus {
  const review = input.review;
  if (!review || (review.items.length === 0 && !review.summary && !review.reworkPrompt)) {
    return { state: 'none', failed: 0, open: 0, pending: 0, reason: 'WE-ADP returned no review for this TRD.' };
  }
  const failing = review.items.map((item, index) => ({ item, index })).filter(({ item }) => isFailing(item.verdict));
  // Security fixes counted in the summary without items of their own still count.
  const security = Math.max(0, (review.summary?.securityFixes ?? 0) - review.items.filter(item => item.scope === 'security').length);
  const failed = failing.length + security;
  const open = failing.filter(({ index }) => !input.addressed(index)).length + security;
  const pending = Math.max(review.items.filter(item => isPending(item.verdict)).length, review.summary?.pending ?? 0);
  const done = /^done$/i.test(input.officialStatus?.trim() ?? '');

  if (failed > 0) {
    if (open === 0) return { state: 'historical', failed, open, pending, reason: 'Every failed item is marked as addressed in Axio.' };
    if (done) {
      return {
        state: 'unknown', failed, open, pending,
        reason: `WE-ADP marks this TRD DONE, but its review still lists ${failed} failed item${failed === 1 ? '' : 's'} and says nothing about whether ${failed === 1 ? 'it was' : 'they were'} resolved.`,
      };
    }
    return { state: 'failed', failed, open, pending, reason: `${open} failed review item${open === 1 ? '' : 's'} on an open TRD.` };
  }
  if (pending > 0) return { state: 'pending', failed, open, pending, reason: `${pending} review item${pending === 1 ? '' : 's'} not yet judged.` };
  if (review.items.length === 0) return { state: 'none', failed, open, pending, reason: 'The review lists no items.' };
  return { state: 'passed', failed, open, pending, reason: 'Every review item passed.' };
}

/** Where an item came from, for its heading. */
export const REVIEW_SCOPE_LABEL: Record<NonNullable<ReviewItem['scope']>, string> = {
  criterion: 'TRD acceptance criterion',
  request: 'Work request completion condition',
  security: 'Security review',
};
