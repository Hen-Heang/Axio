import type { NextActionId } from './next-action';
import type { ReviewState } from './review-state';

/**
 * What the Work pages show of a TRD. Plain data built on the server, so the browser
 * never receives more than a row needs.
 */

/**
 * The WE-ADP status values and their Korean names, as the `list_my_trds` tool itself
 * documents them (WAIT 대기 · RUNNING 개발중 · DONE 완료). Any other value is shown
 * verbatim and falls under "All" only.
 */
export const OFFICIAL_STATUS: Record<string, string> = { WAIT: '대기', RUNNING: '개발중', DONE: '완료' };

/**
 * Where a TRD came from, as people read it. Only a WE-ADP record carries an official
 * status; a manual import has none, and demo data is synthetic and said to be.
 */
export const SOURCE_LABEL: Record<string, string> = { 'we-adp': 'WE-ADP', demo: 'Demo data', manual: 'Manual task' };

export function sourceLabel(provider: string): string {
  return SOURCE_LABEL[provider] ?? provider;
}

/** The official status line, or null when the source has no official status (a manual task). */
export function officialStatusLabel(provider: string, status: string | undefined): string | null {
  if (provider === 'manual') return null;
  return `${provider === 'demo' ? 'Demo' : 'WE-ADP'}: ${statusLabel(status)}`;
}

export function statusLabel(status: string | undefined): string {
  if (!status) return 'Unknown';
  const korean = OFFICIAL_STATUS[status.toUpperCase()];
  return korean ? `${status} · ${korean}` : status;
}

export interface TrdRow {
  key: string;
  externalId: string;
  /** Related document numbers (DR, SRT…), for search. */
  documents?: string[];
  title: string;
  provider: string;
  /** WE-ADP's project name, else its repository name. */
  externalProject: string | null;
  /** The registered local project it is mapped to. */
  localProject: string | null;
  status: string | null;
  revisionRound: string | null;
  dueDate: string | null;
  updatedAt: string | null;
  lastSyncedAt: string | null;
  missing: boolean;
  requirementsChanged: boolean;
  taskId: string | null;
  verified: number;
  total: number;
  failed: number;
  blocked: number;
  reviewOpen: number;
  /** The review's status, apart from the official status (lib/work/review-state.ts). */
  review: ReviewState;
  reviewReason: string;
  /** Axio's own activity on this TRD. */
  local: LocalActivity;
  /** The task to resume in one click: set only when it exists in the TRD's connected repository. */
  workspace?: string | null;
  /** The one recommended next step (lib/work/next-action.ts); null for completed TRDs. */
  next?: { id: NextActionId; label: string } | null;
  /** Where its local repository stands (lib/work/matching.ts), with the name to show. */
  repository?: { state: RepositoryState; name: string | null; module: string | null; root: string | null };
  /** The person archived it in Axio (lib/work/reconcile.ts); WE-ADP is unchanged. */
  archived?: boolean;
}

/** The repository column: Connected, Suggested, Needs selection or Missing. */
export type RepositoryState = 'connected' | 'suggested' | 'needs-selection' | 'missing';
export const REPOSITORY_STATE_LABEL: Record<RepositoryState, string> = { connected: 'Connected', suggested: 'Suggested', 'needs-selection': 'Needs selection', missing: 'Missing' };

export function repositoryState(match: 'confirmed' | 'suggested' | 'ambiguous' | 'not-connected' | 'missing' | 'conflict'): RepositoryState {
  if (match === 'confirmed') return 'connected';
  if (match === 'suggested') return 'suggested';
  if (match === 'missing' || match === 'conflict') return 'missing';
  return 'needs-selection';
}

/**
 * What the person has done in Axio. "Verified locally" only when every criterion has a
 * passing result backed by evidence; a TRD never opened in Axio is "Not started locally".
 */
export type LocalActivity = 'not-started' | 'in-progress' | 'needs-verification' | 'verified';
export const LOCAL_ACTIVITY_LABEL: Record<LocalActivity, string> = {
  'not-started': 'Not started locally',
  'in-progress': 'In progress',
  'needs-verification': 'Needs verification',
  verified: 'Verified locally',
};

export function localActivity(input: { total: number; verified: number; failed: number; blocked: number; reverify: number; recorded: number; taskId: string | null; notes: boolean }): LocalActivity {
  if (input.total > 0 && input.verified === input.total) return 'verified';
  if (input.failed > 0 || input.blocked > 0 || input.reverify > 0) return 'needs-verification';
  if (input.taskId || input.recorded > 0 || input.notes) return 'in-progress';
  return 'not-started';
}

export const FILTERS = [
  { id: 'active', label: 'Active', hint: 'WE-ADP status WAIT or RUNNING' },
  { id: 'review', label: 'Review', hint: 'Review failed, pending or resolution unknown, or a revision round; overlaps Active and Completed' },
  { id: 'done', label: 'Completed', hint: 'WE-ADP status DONE' },
  { id: 'repository', label: 'Needs repository', hint: 'Open TRDs without a confirmed local repository' },
  { id: 'all', label: 'All', hint: 'Every TRD' },
] as const;
export type FilterId = (typeof FILTERS)[number]['id'];

/** Review states that need the person's attention. An archived TRD was put away by the person. */
export function reviewAttention(row: TrdRow): boolean {
  if (row.archived) return false;
  return row.review === 'failed' || row.review === 'pending' || row.review === 'unknown' || !!row.revisionRound;
}

/** The Review filter's TRDs by WE-ADP status, to say plainly where they overlap. */
export function reviewOverlap(rows: readonly TrdRow[]): { active: number; done: number } {
  const review = rows.filter(reviewAttention);
  const done = review.filter(row => row.status?.toUpperCase() === 'DONE').length;
  return { active: review.length - done, done };
}

/**
 * What the TRD list area shows instead of (or above) the table. Each case is distinct, so
 * "nothing to do" is never confused with "could not load" or "your search found nothing".
 */
export type ListState =
  | 'loading' | 'not-configured' | 'auth-required' | 'unreachable' | 'failed'
  | 'empty' | 'caught-up' | 'no-match' | 'list';

export function listState(input: {
  rows: number;
  shown: number;
  filter: FilterId;
  query: string;
  active: number;
  connection: string;
  syncError: string | null;
  refreshing: boolean;
  synced: boolean;
}): ListState {
  if (input.rows === 0) {
    if (input.refreshing) return 'loading';
    if (input.connection === 'not-configured' || input.connection === 'disabled') return 'not-configured';
    if (input.connection === 'auth-required') return 'auth-required';
    if (input.connection === 'unavailable') return 'unreachable';
    if (input.connection === 'error' || input.syncError) return 'failed';
    return input.synced ? 'empty' : 'loading';
  }
  if (input.query.trim() && input.shown === 0) return 'no-match';
  if (input.filter === 'active' && input.active === 0 && !input.query.trim()) return 'caught-up';
  return input.shown === 0 ? 'no-match' : 'list';
}

/**
 * Active and Completed follow WE-ADP's own status and never overlap. Review is about
 * the review, so it overlaps them: a DONE TRD whose review still lists failed items is
 * both Completed and Review. Nothing here changes the official status.
 */
export function matchesFilter(row: TrdRow, filter: FilterId): boolean {
  const status = row.status?.toUpperCase();
  switch (filter) {
    case 'all': return true;
    case 'active': return status !== 'DONE';
    case 'done': return status === 'DONE';
    case 'review': return reviewAttention(row);
    case 'repository': return status !== 'DONE' && !!row.repository && row.repository.state !== 'connected';
  }
}

export function matchesSearch(row: TrdRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [row.externalId, row.title, row.externalProject, row.localProject, ...(row.documents ?? [])].some(value => value?.toLowerCase().includes(needle));
}

export type SortId = 'updated' | 'due' | 'id';

/** Unfinished work first: a completed TRD never sorts above an open one, whatever the order. */
export function sortRows(rows: TrdRow[], sort: SortId): TrdRow[] {
  const done = (row: TrdRow) => (row.status?.toUpperCase() === 'DONE' ? 1 : 0);
  const order = sort === 'id'
    ? (a: TrdRow, b: TrdRow) => b.externalId.localeCompare(a.externalId)
    : sort === 'due'
      ? (a: TrdRow, b: TrdRow) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
      : (a: TrdRow, b: TrdRow) => (b.updatedAt ?? b.lastSyncedAt ?? '').localeCompare(a.updatedAt ?? a.lastSyncedAt ?? '');
  return [...rows].sort((a, b) => done(a) - done(b) || order(a, b));
}
