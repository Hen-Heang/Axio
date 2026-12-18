/**
 * Acceptance-criteria verification for a Work task. Pure: no I/O, shared by the server
 * and the page.
 *
 * Rules this module enforces:
 * - A criterion counts as verified only when it is Passed with evidence observed by a
 *   tool or confirmed by the person, or Not applicable with a written reason.
 * - Evidence belongs to the requirement revision it was recorded against. When the
 *   criterion changes (its text, given/expected or how to verify it), earlier evidence
 *   stays in the history but never counts toward the new revision: passing it again
 *   needs fresh evidence. Changing back to an earlier text does not revive old evidence,
 *   because a revision only counts from the moment it (again) became current.
 * - An AI-generated statement is recorded as a suggestion and never counts.
 * - A build result is evidence for the build, not for any one criterion; the readiness
 *   is computed per criterion, so a green build with open criteria is still Not ready.
 * - The official status in the external system is never read or written here.
 */

export const VERIFY_STATES = ['not-tested', 'running', 'passed', 'failed', 'blocked', 'needs-reverify', 'not-applicable'] as const;
export type VerifyState = (typeof VERIFY_STATES)[number];

export const VERIFY_LABEL: Record<VerifyState, string> = {
  'not-tested': 'Not tested',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  blocked: 'Blocked',
  'needs-reverify': 'Needs re-verification',
  'not-applicable': 'Not applicable',
};

export const EVIDENCE_KINDS = ['tool', 'human', 'ai', 'review'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  tool: 'Tool-observed',
  human: 'Human-confirmed',
  ai: 'AI suggestion (not evidence)',
  review: 'Imported review feedback',
};

/**
 * What the evidence is, for real Spring Boot work. A build (Gradle or Maven) shows that
 * the code compiles and its own tests ran; it never proves one acceptance criterion on
 * its own, so a criterion cannot pass on build evidence alone.
 */
export const EVIDENCE_CATEGORIES = ['junit', 'api-test', 'manual-test', 'database', 'browser', 'code-inspection', 'gradle-build', 'maven-build'] as const;
export type EvidenceCategory = (typeof EVIDENCE_CATEGORIES)[number];

export const EVIDENCE_CATEGORY_LABEL: Record<EvidenceCategory, string> = {
  junit: 'JUnit result',
  'api-test': 'API test',
  'manual-test': 'Manual test',
  database: 'Database verification',
  browser: 'Browser verification',
  'code-inspection': 'Code inspection',
  'gradle-build': 'Gradle build',
  'maven-build': 'Maven build',
};

const BUILD_ONLY: ReadonlySet<EvidenceCategory> = new Set(['gradle-build', 'maven-build']);

/**
 * Where a check was made. A local check says nothing about a deployed environment, so a
 * criterion that asks for production is satisfied only by evidence marked production.
 */
export const EVIDENCE_ENVIRONMENTS = ['local', 'dev', 'staging', 'production'] as const;
export type EvidenceEnvironment = (typeof EVIDENCE_ENVIRONMENTS)[number];
export const ENVIRONMENT_LABEL: Record<EvidenceEnvironment, string> = { local: 'Local', dev: 'Dev server', staging: 'Staging', production: 'Production' };

/** How many evidence entries a result keeps. Trimming never drops the entries that justify the current result. */
export const EVIDENCE_LIMIT = 30;

export interface Evidence {
  kind: EvidenceKind;
  /** Optional: what kind of check produced it. */
  category?: EvidenceCategory;
  /** What was observed: a command and its result, a quality run ID, what the person checked. */
  text: string;
  at: string;
  /**
   * The requirement revision (criterionRevision) it was recorded against. Absent on
   * evidence recorded before revisions existed; such evidence is judged by its result.
   */
  revision?: string;
  /** Where the check was made. Absent on evidence recorded before environments existed. */
  environment?: EvidenceEnvironment;
  /** Stamped by Axio, never by the browser: the commit and working tree a local check ran against. */
  head?: string | null;
  fingerprint?: string;
}

export interface CriterionResult {
  state: VerifyState;
  evidence: Evidence[];
  /** Required for Not applicable and Blocked: why. */
  note?: string;
  /** When the state was last set. */
  at?: string;
  /** The requirement revision the state was recorded against (criterionRevision). */
  revision?: string;
  /** Legacy: a hash of the criterion text alone. Still written, so an older Axio can read the record. */
  textHash?: string;
}

export type ResultMap = Record<string, CriterionResult>;

/** What identifies one version of a criterion: everything a person verifies against. */
export interface CriterionRef {
  id: string;
  text: string;
  given?: string;
  expected?: string;
  verifyMethod?: string;
}

/**
 * When each criterion's current revision became current, by criterion ID. Evidence or
 * results recorded before that moment belong to an earlier revision, even when the text
 * is identical to it (a requirement changed and then changed back).
 */
export type RevisionSince = Readonly<Record<string, string>>;

/** Small, stable string hash (FNV-1a), enough to notice that a criterion's text changed. */
export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * The criterion's revision: a fingerprint of everything verified against. `text` already
 * holds "given → expected" when the provider splits them; given and expected are added in
 * case a provider changes one without the other. Without those parts it equals the legacy
 * textHash, so records written before revisions keep their meaning.
 */
export function criterionRevision(criterion: Pick<CriterionRef, 'text' | 'given' | 'expected' | 'verifyMethod'>): string {
  const extra = [criterion.given, criterion.expected, criterion.verifyMethod].map(part => part?.trim() ?? '');
  if (extra.every(part => !part)) return textHash(criterion.text);
  return `r${textHash([criterion.text, ...extra].join('\u241E'))}`;
}

/** Evidence of a kind that may pass a criterion: tool-observed or human-confirmed, and not a build alone. */
export function countsAsEvidence(evidence: Evidence): boolean {
  if (evidence.category && BUILD_ONLY.has(evidence.category)) return false;
  return evidence.kind === 'tool' || evidence.kind === 'human';
}

/** Was this result recorded against the criterion's current revision? */
export function resultIsCurrent(result: CriterionResult | undefined, criterion: CriterionRef, since?: string): boolean {
  if (!result) return false;
  const matches = result.revision !== undefined
    ? result.revision === criterionRevision(criterion)
    // Legacy result: only its text hash is known. A later change of anything else is caught by `since`.
    : result.textHash !== undefined && result.textHash === textHash(criterion.text);
  if (!matches) return false;
  return !since || (!!result.at && result.at >= since);
}

/** Was this evidence recorded against the criterion's current revision? */
export function evidenceIsCurrent(evidence: Evidence, result: CriterionResult, criterion: CriterionRef, since?: string): boolean {
  const matches = evidence.revision !== undefined
    ? evidence.revision === criterionRevision(criterion)
    // Legacy evidence carries no revision; it belongs to the result it was kept in.
    : result.revision === undefined && result.textHash !== undefined && result.textHash === textHash(criterion.text);
  if (!matches) return false;
  return !since || evidence.at >= since;
}

const PRODUCTION = /운영\s*(환경|서버|반영|배포|db|데이터)|\bproduction\b|\bprod\b|\blive\s+environment\b/i;

/** The environment a criterion explicitly asks to be verified in, from its own wording. */
export function requiredEnvironment(criterion: Pick<CriterionRef, 'text' | 'expected' | 'verifyMethod'>): EvidenceEnvironment | null {
  return [criterion.text, criterion.expected, criterion.verifyMethod].some(part => part && PRODUCTION.test(part)) ? 'production' : null;
}

const BROWSER = /브라우저|화면|\bbrowser\b|\bon screen\b/i;
/** Results of code-level checks: they say nothing about what a browser shows. */
const CODE_LEVEL = new Set<EvidenceCategory>(['junit', 'api-test', 'gradle-build', 'maven-build']);

/** The criterion asks for what is seen in a browser (its own wording, Korean or English). */
export function requiresBrowser(criterion: Pick<CriterionRef, 'text' | 'expected' | 'verifyMethod'>): boolean {
  return [criterion.text, criterion.expected, criterion.verifyMethod].some(part => part && BROWSER.test(part));
}

/**
 * Evidence made where and how the criterion asks: anything, unless it asks for production
 * (then only production evidence) or for the browser (then not a unit, API or build result).
 */
export function satisfiesEnvironment(evidence: Evidence, criterion: Pick<CriterionRef, 'text' | 'expected' | 'verifyMethod'>): boolean {
  if (requiredEnvironment(criterion) === 'production' && evidence.environment !== 'production') return false;
  return !(requiresBrowser(criterion) && evidence.category !== undefined && CODE_LEVEL.has(evidence.category));
}

/**
 * A local check is tied to the working tree it ran against. When `worktree` (the current
 * fingerprint) is known and differs, the code changed afterwards and the check no longer
 * counts. Evidence from a deployed environment, or without a fingerprint, is not judged here.
 */
export function codeUnchanged(evidence: Evidence, worktree?: string | null): boolean {
  return !worktree || evidence.environment !== 'local' || !evidence.fingerprint || evidence.fingerprint === worktree;
}

/** Evidence that counts for the criterion as it is now. */
export function currentEvidence(result: CriterionResult | undefined, criterion: CriterionRef, since?: string, worktree?: string | null): Evidence[] {
  if (!result) return [];
  return result.evidence.filter(entry => countsAsEvidence(entry) && evidenceIsCurrent(entry, result, criterion, since) && satisfiesEnvironment(entry, criterion) && codeUnchanged(entry, worktree));
}

/** Current evidence that stopped counting only because the code changed after it. */
export function staleByCode(result: CriterionResult | undefined, criterion: CriterionRef, since?: string, worktree?: string | null): boolean {
  if (!result || !worktree || result.state !== 'passed') return false;
  return currentEvidence(result, criterion, since).length > 0 && currentEvidence(result, criterion, since, worktree).length === 0;
}

/** Is this one criterion resolved for review, as it is now? */
export function isResolved(result: CriterionResult | undefined, criterion: CriterionRef, since?: string, worktree?: string | null): boolean {
  if (!result || !resultIsCurrent(result, criterion, since)) return false;
  if (result.state === 'not-applicable') return !!result.note?.trim();
  return result.state === 'passed' && currentEvidence(result, criterion, since, worktree).length > 0;
}

/** The state shown, taking a changed requirement into account. */
export function effectiveState(result: CriterionResult | undefined, criterion: CriterionRef, since?: string, worktree?: string | null): VerifyState {
  if (!result || result.state === 'not-tested') return 'not-tested';
  // Passed with nothing that ever counted (an AI statement) is simply not tested.
  if (result.state === 'passed' && !result.evidence.some(countsAsEvidence)) return 'not-tested';
  if (!resultIsCurrent(result, criterion, since)) return 'needs-reverify';
  // Passed on evidence that no longer counts (an earlier revision) must be verified again.
  if (result.state === 'passed' && currentEvidence(result, criterion, since, worktree).length === 0) return 'needs-reverify';
  return result.state;
}

export interface Readiness {
  total: number;
  verified: number;
  counts: Record<VerifyState, number>;
  ready: boolean;
  /** Plain reasons the task is not ready, most important first. */
  reasons: string[];
}

/** `worktree`: the current working-tree fingerprint, when known; local checks of older code then stop counting. */
export function readiness(criteria: readonly CriterionRef[], results: ResultMap, unresolvedReviewItems = 0, since: RevisionSince = {}, worktree?: string | null): Readiness {
  const counts = Object.fromEntries(VERIFY_STATES.map(state => [state, 0])) as Record<VerifyState, number>;
  let verified = 0;
  for (const criterion of criteria) {
    const result = results[criterion.id];
    const state = effectiveState(result, criterion, since[criterion.id], worktree);
    counts[state] += 1;
    if (isResolved(result, criterion, since[criterion.id], worktree)) verified += 1;
  }
  const reasons: string[] = [];
  if (criteria.length === 0) reasons.push('No acceptance criteria were imported; check the TRD itself before review.');
  if (counts.failed) reasons.push(`${counts.failed} failed`);
  if (counts.blocked) reasons.push(`${counts.blocked} blocked`);
  if (counts['needs-reverify']) reasons.push(`${counts['needs-reverify']} need re-verification`);
  if (counts.running) reasons.push(`${counts.running} running`);
  if (counts['not-tested']) reasons.push(`${counts['not-tested']} not tested`);
  if (unresolvedReviewItems > 0) reasons.push(`${unresolvedReviewItems} review item${unresolvedReviewItems === 1 ? '' : 's'} not addressed`);
  return { total: criteria.length, verified, counts, ready: criteria.length > 0 && verified === criteria.length && unresolvedReviewItems === 0, reasons };
}

export interface ResultInput {
  state: unknown;
  note?: unknown;
  evidence?: unknown;
}

export const STALE_EVIDENCE_ERROR = 'Requirement changed. Verify again: attach new evidence for the current requirement. Earlier evidence is kept as history but does not count.';

/**
 * Keeps at most EVIDENCE_LIMIT entries, dropping the oldest history first. Entries that
 * count for the current revision are dropped only when there are more of them than the
 * limit, and the newest of them is always kept.
 */
function trimEvidence(evidence: Evidence[], keep: (entry: Evidence) => boolean): Evidence[] {
  const list = [...evidence];
  for (let index = 0; list.length > EVIDENCE_LIMIT && index < list.length;) {
    if (!keep(list[index]!)) list.splice(index, 1);
    else index += 1;
  }
  while (list.length > EVIDENCE_LIMIT) list.shift();
  return list;
}

/**
 * Validates a result a person submits (by hand, or from an imported JUnit report). The
 * only way a result is recorded, so every route shares these rules. Returns an error
 * message, or the new result.
 */
export function applyResult(previous: CriterionResult | undefined, input: ResultInput, criterion: CriterionRef, now: string, since?: string, stamp?: { head: string | null; fingerprint: string } | null): { ok: true; value: CriterionResult } | { ok: false; error: string } {
  if (!(VERIFY_STATES as readonly unknown[]).includes(input.state)) return { ok: false, error: 'Choose a verification state.' };
  const state = input.state as VerifyState;
  if (state === 'needs-reverify') return { ok: false, error: 'Needs re-verification is set by Axio when a criterion changes.' };
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
  if ((state === 'not-applicable' || state === 'blocked') && !note) return { ok: false, error: state === 'blocked' ? 'Say what blocks it (for example: the development database is unreachable).' : 'Explain why this criterion does not apply.' };
  const revision = criterionRevision(criterion);
  // Earlier evidence is kept as history, stamped with the revision it belongs to, so it can
  // never be mistaken for evidence of this revision once the result is saved again.
  const previousCurrent = !!previous && resultIsCurrent(previous, criterion, since);
  const evidence: Evidence[] = (previous?.evidence ?? []).map(entry => {
    if (entry.revision !== undefined) return entry;
    const stillCurrent = previousCurrent && evidenceIsCurrent(entry, previous!, criterion, since);
    return { ...entry, revision: stillCurrent ? revision : `legacy-${previous?.textHash ?? 'unknown'}` };
  });
  if (input.evidence !== undefined) {
    const item = input.evidence as Partial<Evidence> | null;
    if (!item || !(EVIDENCE_KINDS as readonly unknown[]).includes(item.kind) || typeof item.text !== 'string' || !item.text.trim()) {
      return { ok: false, error: 'Evidence needs a kind and a description.' };
    }
    if (item.category !== undefined && !(EVIDENCE_CATEGORIES as readonly unknown[]).includes(item.category)) return { ok: false, error: 'Unknown evidence category.' };
    if (item.environment !== undefined && !(EVIDENCE_ENVIRONMENTS as readonly unknown[]).includes(item.environment)) return { ok: false, error: 'Unknown environment.' };
    const environment = item.environment as EvidenceEnvironment | undefined;
    // The revision, commit and fingerprint are always Axio's own; submitted ones are ignored.
    evidence.push({
      kind: item.kind as EvidenceKind, ...(item.category ? { category: item.category as EvidenceCategory } : {}), text: item.text.trim().slice(0, 2000), at: now, revision,
      ...(environment ? { environment } : {}),
      ...(environment === 'local' && stamp ? { head: stamp.head, fingerprint: stamp.fingerprint } : {}),
    });
  }
  const sameRevision = (entry: Evidence) => countsAsEvidence(entry) && entry.revision === revision && (!since || entry.at >= since);
  const counts = (entry: Evidence) => sameRevision(entry) && satisfiesEnvironment(entry, criterion) && codeUnchanged(entry, stamp?.fingerprint);
  if (state === 'passed' && !evidence.some(counts)) {
    const unmet = evidence.some(sameRevision) && !evidence.some(entry => sameRevision(entry) && satisfiesEnvironment(entry, criterion));
    if (unmet && requiresBrowser(criterion) && evidence.some(entry => sameRevision(entry) && entry.category !== undefined && CODE_LEVEL.has(entry.category)) && requiredEnvironment(criterion) !== 'production') {
      return { ok: false, error: 'This criterion asks for a browser check. A unit, API or build result alone does not satisfy it: add what you saw in the browser.' };
    }
    if (unmet && requiredEnvironment(criterion) === 'production') {
      return { ok: false, error: 'This criterion asks for production verification. A local or dev check does not satisfy it: add evidence observed in production.' };
    }
    if (evidence.some(sameRevision)) return { ok: false, error: 'The code changed after this local check. Run it again on the current code.' };
    const stale = evidence.some(countsAsEvidence);
    const onlyBuild = evidence.some(entry => entry.category && BUILD_ONLY.has(entry.category));
    return {
      ok: false,
      error: stale
        ? STALE_EVIDENCE_ERROR
        : onlyBuild
          ? 'A successful build shows the code compiles, not that this criterion is met. Add a test result or a check you made.'
          : 'Passed needs tool-observed or human-confirmed evidence. An AI statement does not count.',
    };
  }
  return { ok: true, value: { state, evidence: trimEvidence(evidence, counts), ...(note ? { note } : {}), at: now, revision, textHash: textHash(criterion.text) } };
}
