/**
 * Where the repository's current branch stands for a TRD. Read-only advice: Axio never
 * switches, creates, resets, stashes or deletes a branch. It only suggests a command the
 * person may copy.
 *
 * WE-ADP names a TRD's branch (seen: feature/<DR>-<TRD>/<user>); other teams use
 * feature/<FRD>/<TRD>/<user>. Either way a TRD number in a branch name says which TRD it
 * belongs to, so a branch naming a different TRD belongs to another task.
 */
export type BranchKind = 'unknown' | 'match' | 'other-task' | 'base' | 'different';

export interface BranchSituation {
  kind: BranchKind;
  current: string | null;
  expected: string | null;
  /** TRD numbers the current branch names, when they are not this TRD. */
  otherTasks: string[];
  /** A short sentence for the header; null when all is well or unknown. */
  message: string | null;
  /** A command to copy, never run. */
  command: string | null;
}

const TRD_NUMBER = /TRD-\d{6}-\d{3}/gi;
const BASE = /^(main|master|develop|development|dev|staging|release(\/.+)?|hotfix)$/i;
/** A branch name safe to put in a copied command: no spaces, quotes or shell characters. */
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

export function branchSituation(input: { current: string | null | undefined; expected: string | null | undefined; externalId: string }): BranchSituation {
  const current = input.current?.trim() || null;
  const expected = input.expected?.trim() || null;
  const command = expected && SAFE_REF.test(expected) && !expected.includes('..') ? `git switch ${expected}` : null;
  const base = { current, expected, otherTasks: [] as string[], command };
  if (!current) return { ...base, kind: 'unknown', message: null };
  if (expected && current === expected) return { ...base, kind: 'match', message: null, command: null };

  const own = input.externalId.toUpperCase();
  const named = [...new Set((current.match(TRD_NUMBER) ?? []).map(id => id.toUpperCase()))];
  if (named.length > 0 && !named.includes(own)) {
    return { ...base, kind: 'other-task', otherTasks: named, message: `Current branch may belong to another task (${named.join(', ')}).` };
  }
  if (BASE.test(current)) {
    return {
      ...base, kind: 'base',
      message: `You are on the base branch ${current}. ${expected ? `WE-ADP names ${expected} for this TRD.` : 'Work for a TRD usually happens on its own feature branch.'}`,
    };
  }
  if (named.includes(own)) {
    return expected
      ? { ...base, kind: 'different', message: `The branch names this TRD, but WE-ADP names ${expected}.` }
      : { ...base, kind: 'match', message: null, command: null };
  }
  return {
    ...base, kind: 'different',
    message: expected ? `WE-ADP names ${expected}; the repository is on ${current}.` : `The current branch ${current} does not mention ${input.externalId}.`,
  };
}
