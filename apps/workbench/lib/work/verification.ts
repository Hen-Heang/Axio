/**
 * Acceptance-criteria verification for a Work task. Pure: no I/O, shared by the server
 * and the page.
 *
 * Rules this module enforces:
 * - A criterion counts as verified only when it is Passed with evidence observed by a
 *   tool or confirmed by the person, or Not applicable with a written reason.
 * - An AI-generated statement is recorded as a suggestion and never counts.
 * - A build result is evidence for the build, not for any one criterion; the readiness
 *   is computed per criterion, so a green build with open criteria is still Not ready.
 * - When a criterion's text changes after it was verified, its result becomes
 *   Needs re-verification. The earlier evidence is kept.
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

export interface Evidence {
  kind: EvidenceKind;
  /** Optional: what kind of check produced it. */
  category?: EvidenceCategory;
  /** What was observed: a command and its result, a quality run ID, what the person checked. */
  text: string;
  at: string;
}

export interface CriterionResult {
  state: VerifyState;
  evidence: Evidence[];
  /** Required for Not applicable and Blocked: why. */
  note?: string;
  /** When the state was last set. */
  at?: string;
  /** A hash of the criterion text the state was recorded against. */
  textHash?: string;
}

export type ResultMap = Record<string, CriterionResult>;

/** Small, stable string hash (FNV-1a), enough to notice that a criterion's text changed. */
export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function countsAsEvidence(evidence: Evidence): boolean {
  if (evidence.category && BUILD_ONLY.has(evidence.category)) return false;
  return evidence.kind === 'tool' || evidence.kind === 'human';
}

/** Is this one criterion resolved for review? */
export function isResolved(result: CriterionResult | undefined): boolean {
  if (!result) return false;
  if (result.state === 'not-applicable') return !!result.note?.trim();
  return result.state === 'passed' && result.evidence.some(countsAsEvidence);
}

/** The state shown, taking a changed criterion text into account. */
export function effectiveState(result: CriterionResult | undefined, currentText: string): VerifyState {
  if (!result) return 'not-tested';
  if (result.textHash && result.textHash !== textHash(currentText) && result.state !== 'not-tested') return 'needs-reverify';
  // Passed without counting evidence is not shown as passed.
  if (result.state === 'passed' && !result.evidence.some(countsAsEvidence)) return 'not-tested';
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

export function readiness(criteria: readonly { id: string; text: string }[], results: ResultMap, unresolvedReviewItems = 0): Readiness {
  const counts = Object.fromEntries(VERIFY_STATES.map(state => [state, 0])) as Record<VerifyState, number>;
  let verified = 0;
  for (const criterion of criteria) {
    const result = results[criterion.id];
    const state = effectiveState(result, criterion.text);
    counts[state] += 1;
    if (state !== 'needs-reverify' && isResolved(result)) verified += 1;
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

/** Validates a result a person submits. Returns an error message, or the new result. */
export function applyResult(previous: CriterionResult | undefined, input: ResultInput, criterionText: string, now: string): { ok: true; value: CriterionResult } | { ok: false; error: string } {
  if (!(VERIFY_STATES as readonly unknown[]).includes(input.state)) return { ok: false, error: 'Choose a verification state.' };
  const state = input.state as VerifyState;
  if (state === 'needs-reverify') return { ok: false, error: 'Needs re-verification is set by Axio when a criterion changes.' };
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
  if ((state === 'not-applicable' || state === 'blocked') && !note) return { ok: false, error: state === 'blocked' ? 'Say what blocks it (for example: the development database is unreachable).' : 'Explain why this criterion does not apply.' };
  const evidence = [...(previous?.evidence ?? [])];
  if (input.evidence !== undefined) {
    const item = input.evidence as Partial<Evidence> | null;
    if (!item || !(EVIDENCE_KINDS as readonly unknown[]).includes(item.kind) || typeof item.text !== 'string' || !item.text.trim()) {
      return { ok: false, error: 'Evidence needs a kind and a description.' };
    }
    if (item.category !== undefined && !(EVIDENCE_CATEGORIES as readonly unknown[]).includes(item.category)) return { ok: false, error: 'Unknown evidence category.' };
    evidence.push({ kind: item.kind as EvidenceKind, ...(item.category ? { category: item.category as EvidenceCategory } : {}), text: item.text.trim().slice(0, 2000), at: now });
  }
  if (state === 'passed' && !evidence.some(countsAsEvidence)) {
    const onlyBuild = evidence.some(entry => entry.category && BUILD_ONLY.has(entry.category));
    return {
      ok: false,
      error: onlyBuild
        ? 'A successful build shows the code compiles, not that this criterion is met. Add a test result or a check you made.'
        : 'Passed needs tool-observed or human-confirmed evidence. An AI statement does not count.',
    };
  }
  return { ok: true, value: { state, evidence: evidence.slice(-20), ...(note ? { note } : {}), at: now, textHash: textHash(criterionText) } };
}
