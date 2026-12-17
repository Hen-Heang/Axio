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
  { id: 'all', label: 'All', hint: 'Every TRD' },
] as const;
export type FilterId = (typeof FILTERS)[number]['id'];

/** Review states that need the person's attention. */
export function reviewAttention(row: TrdRow): boolean {
  return row.review === 'failed' || row.review === 'pending' || row.review === 'unknown' || !!row.revisionRound;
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
  }
}

export function matchesSearch(row: TrdRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [row.externalId, row.title, row.externalProject, row.localProject, ...(row.documents ?? [])].some(value => value?.toLowerCase().includes(needle));
}

export type SortId = 'updated' | 'due' | 'id';

export function sortRows(rows: TrdRow[], sort: SortId): TrdRow[] {
  const copy = [...rows];
  if (sort === 'id') return copy.sort((a, b) => b.externalId.localeCompare(a.externalId));
  if (sort === 'due') return copy.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  return copy.sort((a, b) => (b.updatedAt ?? b.lastSyncedAt ?? '').localeCompare(a.updatedAt ?? a.lastSyncedAt ?? ''));
}
