import type { WorkIssues } from './issues';
/**
 * Work-mode data shapes shared by the server and the pages. Types only.
 * See lib/server/work/external-task.ts for the provider contract.
 */
import type { ResultMap } from './verification';
import type { RelatedDocument } from './documents';
import type { PreviousCriterion } from './revisions';

export interface AcceptanceCriterion {
  /** As the provider numbers it, e.g. AC-01. */
  id: string;
  /** What is compared and hashed: "given → expected" when the provider splits them. */
  text: string;
  given?: string;
  expected?: string;
  /** How WE-ADP says to verify it (e.g. a query or a screen check). */
  verifyMethod?: string;
}

export interface ReviewItem {
  /** The criterion this item refers to, when the provider says so. */
  criterionId?: string;
  text: string;
  /** The provider's own verdict word, e.g. FAIL, kept verbatim. */
  verdict?: string;
  reason?: string;
  /** The provider's own label for the verdict, e.g. 통과. */
  label?: string;
  at?: string;
  /** criterion: the TRD's own check; request: the work request's completion condition; security: a security finding. */
  scope?: 'criterion' | 'request' | 'security';
}

export interface ExternalReview {
  items: ReviewItem[];
  /** WE-ADP's own counts, as given. */
  summary?: { total?: number; passed?: number; failed?: number; pending?: number; criteriaFailed?: number; securityFixes?: number };
  /** The provider's rework instruction, shown as the reviewer's text, never run. */
  reworkPrompt?: string;
}

export interface ExternalTask {
  provider: string;
  externalId: string;
  title: string;
  description?: string;
  acceptanceCriteria: AcceptanceCriterion[];
  /** The provider's status value, verbatim (e.g. WAIT, RUNNING, DONE). */
  status?: string;
  externalProjectId?: string;
  externalProjectName?: string;
  /** Repository and branch named by the provider; matched to a local root only by the person. */
  repository?: string;
  branch?: string;
  /** Legacy: one related number from records cached before `documents`. Read through relatedDocuments(). */
  frdId?: string;
  /** Related documents (SRT, DR, FRD, TRD), each typed by its own number. */
  documents?: RelatedDocument[];
  /** Revision round, when the task came back from a review. */
  revisionRound?: string;
  revisionReason?: string;
  dueDate?: string;
  /** A link the provider returned for a person to open (e.g. a design view). */
  originalUrl?: string;
  updatedAt?: string;
  /** WE-ADP's plan status (READY, PLANNING, QA_PLANNING…). WE-ADP says not to start while planning. */
  planStatus?: string;
  /** The title of the request document (DR) the TRD belongs to. */
  requestTitle?: string;
}

export interface ReviewNote {
  addressed: boolean;
  note: string;
  at: string;
}

export interface WorkLocal {
  projectId: string | null;
  module: string | null;
  taskId: string | null;
  /** The repository identity (remote, else folder) when the mapping was confirmed; a later mismatch asks again. */
  repositoryIdentity?: string | null;
  /** Repository candidates the person turned down for this TRD (lib/work/matching.ts keys). */
  rejectedRepositories?: string[];
  notes: string;
  results: ResultMap;
  reviewNotes: Record<string, ReviewNote>;
  summary: { language: 'ko' | 'en'; text: string; savedAt: string } | null;
  /** Optional local grouping of the criteria into issues (lib/work/issues.ts). Never sent to WE-ADP. */
  issues?: WorkIssues | null;
  /** When the person archived this TRD in Axio (lib/work/reconcile.ts). Local only; WE-ADP is unchanged. */
  archivedAt?: string | null;
}

export interface WorkRecord {
  schemaVersion: 1;
  key: string;
  provider: string;
  scope: string;
  externalId: string;
  /** The last list row or detail WE-ADP returned. Null when not cached on disk. */
  remote: ExternalTask | null;
  review: ExternalReview | null;
  /** Whether `remote` holds the detail (criteria, body), not just a list row. */
  detailed: boolean;
  /** Hash of each criterion's text (legacy change detection; still written). */
  criteriaHashes: Record<string, string>;
  /** Each criterion's current revision (lib/work/verification.ts criterionRevision). Absent on older records. */
  criteriaRevisions?: Record<string, string>;
  /** When each criterion's current revision became current; evidence from before it never counts. */
  criteriaSince?: Record<string, string>;
  /** The text a changed criterion had before, for "View previous requirement". WE-ADP text: cached like `remote`. */
  previousCriteria?: Record<string, PreviousCriterion>;
  /** Set when a refresh found changed criteria; cleared when the person acknowledges. */
  requirementsChangedAt: string | null;
  firstSeenAt: string;
  lastSyncedAt: string | null;
  /** Set when a list refresh no longer returned this TRD. The record is kept. */
  missingSince: string | null;
  local: WorkLocal;
}

