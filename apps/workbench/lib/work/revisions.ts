import type { AcceptanceCriterion, WorkRecord } from './types';
import { criterionRevision, type RevisionSince } from './verification';

/**
 * When each criterion's current revision became current (see lib/work/verification.ts).
 *
 * Records written before revisions were tracked have no `criteriaSince`. If such a record
 * still shows an unacknowledged requirement change, every criterion is treated as changed
 * at that moment: the conservative reading, because the old record cannot say which one
 * changed. Otherwise nothing is constrained and the legacy text hashes decide.
 */
export function revisionSince(record: Pick<WorkRecord, 'criteriaSince' | 'requirementsChangedAt' | 'remote'>): RevisionSince {
  if (record.criteriaSince) return record.criteriaSince;
  if (!record.requirementsChangedAt) return {};
  return Object.fromEntries((record.remote?.acceptanceCriteria ?? []).map(criterion => [criterion.id, record.requirementsChangedAt!]));
}

export interface CriteriaChange {
  revisions: Record<string, string>;
  hashes: Record<string, string>;
  since: Record<string, string>;
  previous: Record<string, PreviousCriterion>;
  changed: string[];
}

/** The text a criterion had before its latest change, for "View previous requirement". */
export interface PreviousCriterion {
  text: string;
  given?: string;
  expected?: string;
  verifyMethod?: string;
  replacedAt: string;
}

/**
 * Compares a freshly read set of criteria with what the record knew. A criterion whose
 * revision differs, a new one (on an already detailed record) or a removed one counts as
 * a change; a changed criterion's revision becomes current `now`, and its earlier text is
 * kept as the previous requirement.
 */
export function compareCriteria(record: Pick<WorkRecord, 'criteriaHashes' | 'criteriaRevisions' | 'criteriaSince' | 'requirementsChangedAt' | 'previousCriteria' | 'detailed' | 'remote'>, criteria: readonly AcceptanceCriterion[], now: string): CriteriaChange {
  const hashes: Record<string, string> = { ...record.criteriaHashes };
  const revisions: Record<string, string> = { ...record.criteriaRevisions };
  // A legacy record's conservative reading (see revisionSince) is carried into the new field, never dropped.
  const since: Record<string, string> = { ...revisionSince(record) };
  const previous: Record<string, PreviousCriterion> = { ...record.previousCriteria };
  const known = new Map((record.remote?.acceptanceCriteria ?? []).map(criterion => [criterion.id, criterion]));
  const changed: string[] = [];
  const seen = new Set<string>();
  for (const criterion of criteria) {
    seen.add(criterion.id);
    const revision = criterionRevision(criterion);
    const hash = criterionRevision({ text: criterion.text });
    // A record from before revisions has only text hashes; its first revision is taken as is.
    const differs = revisions[criterion.id] !== undefined ? revisions[criterion.id] !== revision : hashes[criterion.id] !== undefined && hashes[criterion.id] !== hash;
    const added = hashes[criterion.id] === undefined && revisions[criterion.id] === undefined && record.detailed;
    if (differs || added) {
      changed.push(criterion.id);
      since[criterion.id] = now;
      const old = known.get(criterion.id);
      if (differs && old) previous[criterion.id] = { text: old.text, ...(old.given ? { given: old.given } : {}), ...(old.expected ? { expected: old.expected } : {}), ...(old.verifyMethod ? { verifyMethod: old.verifyMethod } : {}), replacedAt: now };
    }
    hashes[criterion.id] = hash;
    revisions[criterion.id] = revision;
  }
  for (const id of new Set([...Object.keys(hashes), ...Object.keys(revisions)])) {
    if (seen.has(id)) continue;
    changed.push(id);
    delete hashes[id];
    delete revisions[id];
    // If it comes back later, it starts again from that moment.
    since[id] = now;
  }
  return { revisions, hashes, since, previous, changed };
}
