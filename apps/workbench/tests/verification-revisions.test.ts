import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WorkbenchStore } from '../lib/server/store';
import { WorkService } from '../lib/server/work/service';
import { mergeRemote, WorkStore } from '../lib/server/work/work-store';
import { summaryDraft } from '../lib/work/summary';
import { compareCriteria, revisionSince } from '../lib/work/revisions';
import { assembleContext, contextSections } from '../lib/work/context';
import type { AcceptanceCriterion, WorkRecord } from '../lib/work/types';
import {
  applyResult, criterionRevision, currentEvidence, effectiveState, EVIDENCE_LIMIT, isResolved, readiness, STALE_EVIDENCE_ERROR, textHash,
  type CriterionResult, type ResultInput,
} from '../lib/work/verification';

/*
 * Verification evidence belongs to the requirement revision it was recorded against.
 * Synthetic criteria only. The numbered cases follow the V2.6 brief's list.
 */

const ORIGINAL: AcceptanceCriterion = { id: 'AC-01', text: 'A signed-out user → Login is required', given: 'A signed-out user', expected: 'Login is required', verifyMethod: 'Open the page signed out' };
const CHANGED: AcceptanceCriterion = { ...ORIGINAL, text: 'A signed-out user → Login and 2FA are required', expected: 'Login and 2FA are required' };
const T0 = '2026-12-17T01:00:00.000Z';
const T1 = '2026-12-17T02:00:00.000Z';
const T2 = '2026-12-17T03:00:00.000Z';
const T3 = '2026-12-17T04:00:00.000Z';
const JUNIT = { kind: 'tool', category: 'junit', text: 'JUnit LoginTest.redirectsAnonymous passed' } as const;
const HUMAN = { kind: 'human', text: 'Opened the page signed out, saw the login form' } as const;

function apply(previous: CriterionResult | undefined, input: ResultInput, criterion: AcceptanceCriterion, at: string, since?: string): CriterionResult {
  const result = applyResult(previous, input, criterion, at, since);
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.value;
}

function rejected(previous: CriterionResult | undefined, input: ResultInput, criterion: AcceptanceCriterion, at: string, since?: string): string {
  const result = applyResult(previous, input, criterion, at, since);
  assert.equal(result.ok, false, 'expected the result to be rejected');
  return result.ok ? '' : result.error;
}

test('1. original requirement + JUnit evidence = Passed', () => {
  const result = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  assert.equal(effectiveState(result, ORIGINAL), 'passed');
  assert.equal(isResolved(result, ORIGINAL), true);
  assert.equal(result.evidence[0]!.revision, criterionRevision(ORIGINAL));
});

test('2. original requirement + human evidence = Passed', () => {
  const result = apply(undefined, { state: 'passed', evidence: HUMAN }, ORIGINAL, T0);
  assert.equal(effectiveState(result, ORIGINAL), 'passed');
});

test('3. no evidence = rejected', () => {
  assert.match(rejected(undefined, { state: 'passed' }, ORIGINAL, T0), /needs tool-observed or human-confirmed evidence/);
});

test('4. AI suggestion only = rejected', () => {
  assert.match(rejected(undefined, { state: 'passed', evidence: { kind: 'ai', text: 'The assistant says it works' } }, ORIGINAL, T0), /AI statement does not count/);
});

test('5–6. Gradle or Maven build only = rejected', () => {
  for (const category of ['gradle-build', 'maven-build']) {
    assert.match(rejected(undefined, { state: 'passed', evidence: { kind: 'tool', category, text: 'BUILD SUCCESSFUL' } }, ORIGINAL, T0), /compiles, not that this criterion is met/);
  }
});

test('7. changed requirement = Needs re-verification', () => {
  const result = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  assert.equal(effectiveState(result, CHANGED), 'needs-reverify');
  assert.equal(isResolved(result, CHANGED), false);
});

test('8. changed requirement + old evidence only = rejected (the reported bug)', () => {
  const original = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  assert.equal(rejected(original, { state: 'passed' }, CHANGED, T1, T1), STALE_EVIDENCE_ERROR);
  // Even without the since time (a revision change alone), the old evidence does not count.
  assert.equal(rejected(original, { state: 'passed' }, CHANGED, T1), STALE_EVIDENCE_ERROR);
});

test('9. changed requirement + new JUnit evidence = Passed, and only the new evidence counts', () => {
  const original = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  const again = apply(original, { state: 'passed', evidence: { ...JUNIT, text: 'JUnit LoginTest.requires2fa passed' } }, CHANGED, T2, T1);
  assert.equal(effectiveState(again, CHANGED, T1), 'passed');
  assert.deepEqual(currentEvidence(again, CHANGED, T1).map(entry => entry.text), ['JUnit LoginTest.requires2fa passed']);
  assert.equal(again.evidence.length, 2, 'the earlier evidence is kept as history');
});

test('10. changed requirement + old human evidence = rejected', () => {
  const original = apply(undefined, { state: 'passed', evidence: HUMAN }, ORIGINAL, T0);
  assert.equal(rejected(original, { state: 'passed' }, CHANGED, T1, T1), STALE_EVIDENCE_ERROR);
});

test('11. an unchanged requirement keeps a valid verification, also when saved again without new evidence', () => {
  const original = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  assert.equal(effectiveState(original, ORIGINAL), 'passed');
  const resaved = apply(original, { state: 'passed' }, ORIGINAL, T1);
  assert.equal(effectiveState(resaved, ORIGINAL), 'passed');
});

test('12. repeated synchronization does not erase evidence or invalidate an unchanged criterion', () => {
  let record = baseRecord([ORIGINAL]);
  record = { ...record, local: { ...record.local, results: { 'AC-01': apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0) } } };
  for (const at of [T1, T2, T3]) record = mergeRemote(record, task([ORIGINAL]), true, at);
  assert.equal(record.requirementsChangedAt, null);
  assert.equal(record.local.results['AC-01']!.evidence.length, 1);
  assert.equal(readiness([ORIGINAL], record.local.results, 0, revisionSince(record)).ready, true);
});

test('13. historical evidence remains accessible after a change', () => {
  let record = baseRecord([ORIGINAL]);
  record = { ...record, local: { ...record.local, results: { 'AC-01': apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0) } } };
  record = mergeRemote(record, task([CHANGED]), true, T1);
  assert.equal(record.local.results['AC-01']!.evidence[0]!.text, JUNIT.text);
  assert.equal(record.previousCriteria?.['AC-01']?.expected, 'Login is required', 'the previous requirement is kept for comparison');
  assert.equal(record.previousCriteria?.['AC-01']?.replacedAt, T1);
});

test('14. changed verification instructions invalidate the result', () => {
  const result = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  const moved = { ...ORIGINAL, verifyMethod: 'Call GET /api/me without a session' };
  assert.notEqual(criterionRevision(moved), criterionRevision(ORIGINAL));
  assert.equal(effectiveState(result, moved), 'needs-reverify');
  assert.equal(rejected(result, { state: 'passed' }, moved, T1), STALE_EVIDENCE_ERROR);
});

test('15. reverting to an earlier requirement does not revive superseded evidence', () => {
  let record = baseRecord([ORIGINAL]);
  record = { ...record, local: { ...record.local, results: { 'AC-01': apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0) } } };
  record = mergeRemote(record, task([CHANGED]), true, T1);
  record = mergeRemote(record, task([ORIGINAL]), true, T2);
  const since = revisionSince(record);
  assert.equal(since['AC-01'], T2);
  assert.equal(effectiveState(record.local.results['AC-01'], ORIGINAL, since['AC-01']), 'needs-reverify');
  assert.equal(rejected(record.local.results['AC-01'], { state: 'passed' }, ORIGINAL, T3, since['AC-01']), STALE_EVIDENCE_ERROR);
  const fresh = apply(record.local.results['AC-01'], { state: 'passed', evidence: HUMAN }, ORIGINAL, T3, since['AC-01']);
  assert.equal(effectiveState(fresh, ORIGINAL, since['AC-01']), 'passed');
});

test('16. the summary and the AI context never report stale evidence as current', () => {
  let record = baseRecord([ORIGINAL]);
  record = { ...record, local: { ...record.local, results: { 'AC-01': apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0) } } };
  record = mergeRemote(record, task([CHANGED]), true, T1);
  for (const format of ['quick', 'review', 'detailed'] as const) {
    for (const language of ['en', 'ko'] as const) {
      const text = summaryDraft({ externalId: 'TRD-000000-001', title: 'Login', criteria: [CHANGED], results: record.local.results, since: revisionSince(record) }, language, format);
      assert.doesNotMatch(text, /LoginTest\.redirectsAnonymous/, `${format}/${language} reported stale evidence`);
      assert.doesNotMatch(text, /AC-01 verified|AC-01 확인 완료/);
    }
  }
  const status = readiness([CHANGED], record.local.results, 0, revisionSince(record));
  const context = assembleContext(contextSections({ record, projectName: 'demo', branch: null, review: { state: 'none', reason: '', open: 0, total: 0 } as never, readiness: status }), ['verification']);
  assert.match(context, /AC-01: Needs re-verification/);
  assert.doesNotMatch(context, /redirectsAnonymous/);
});

test('17. outstanding review issues prevent review readiness', () => {
  const result = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  assert.equal(readiness([ORIGINAL], { 'AC-01': result }, 0).ready, true);
  assert.equal(readiness([ORIGINAL], { 'AC-01': result }, 1).ready, false);
});

test('18. legacy records migrate safely', () => {
  // Written before revisions: a text hash on the result, no revision on the evidence.
  const legacy: CriterionResult = { state: 'passed', evidence: [{ kind: 'tool', text: 'gradle test LoginTest passed', at: T0 }], at: T0, textHash: textHash(ORIGINAL.text) };
  assert.equal(effectiveState(legacy, ORIGINAL), 'passed', 'an unchanged legacy result stays valid');
  // Saved again unchanged: the legacy evidence is stamped with the current revision and still counts.
  const resaved = apply(legacy, { state: 'passed' }, ORIGINAL, T1);
  assert.equal(resaved.evidence[0]!.revision, criterionRevision(ORIGINAL));
  // The buggy path stored a new text hash over old evidence; with an unacknowledged change on the record, it does not count.
  const buggy: CriterionResult = { ...legacy, textHash: textHash(CHANGED.text) };
  const since = revisionSince({ requirementsChangedAt: T1, remote: task([CHANGED]) });
  assert.equal(effectiveState(buggy, CHANGED, since['AC-01']), 'needs-reverify');
  // A legacy result for a changed text is never current.
  assert.equal(effectiveState(legacy, CHANGED), 'needs-reverify');
  // A legacy record's first detailed refresh does not raise a false "requirement changed".
  const old = { ...baseRecord([ORIGINAL]), criteriaHashes: { 'AC-01': textHash(ORIGINAL.text) } } as WorkRecord;
  delete old.criteriaRevisions;
  delete old.criteriaSince;
  assert.deepEqual(compareCriteria(old, [ORIGINAL], T1).changed, []);
  assert.deepEqual(compareCriteria(old, [CHANGED], T1).changed, ['AC-01']);
});

test('19. a direct API submission cannot bypass validation, and a submitted revision is ignored', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'ax-verify-')));
  test.after(() => rm(home, { recursive: true, force: true }));
  const service = new WorkService(new WorkStore(home), new WorkbenchStore(home));
  const imported = await service.importManual({ externalId: 'TRD-000000-900', title: 'Synthetic', criteria: 'AC-01: Login is required' });
  assert.ok(imported.ok);
  const key = imported.value.key;
  assert.ok((await service.setResult(key, 'AC-01', { state: 'passed', evidence: JUNIT })).ok);
  // The requirement changes (imported again with a new text).
  assert.ok((await service.importManual({ externalId: 'TRD-000000-900', title: 'Synthetic', criteria: 'AC-01: Login and 2FA are required' })).ok);
  const stale = await service.setResult(key, 'AC-01', { state: 'passed' });
  assert.equal(stale.ok, false);
  assert.equal(stale.ok ? '' : stale.error, STALE_EVIDENCE_ERROR);
  // Forging the revision of the evidence changes nothing: Axio stamps its own.
  const record = (await service.get(key))!;
  const forged = await service.setResult(key, 'AC-01', { state: 'passed', evidence: { kind: 'ai', text: 'AI says fine', revision: record.criteriaRevisions?.['AC-01'] } });
  assert.equal(forged.ok, false);
  const fresh = await service.setResult(key, 'AC-01', { state: 'passed', evidence: { kind: 'human', text: 'Checked 2FA prompt' } });
  assert.ok(fresh.ok);
  assert.equal(effectiveState(fresh.value.local.results['AC-01'], fresh.value.remote!.acceptanceCriteria[0]!, revisionSince(fresh.value)['AC-01']), 'passed');
});

test('20. trimming the evidence history never removes the evidence that justifies the current result', () => {
  let result = apply(undefined, { state: 'passed', evidence: JUNIT }, ORIGINAL, T0);
  // Many later notes that do not count (AI suggestions) push the history over its limit.
  for (let index = 0; index < EVIDENCE_LIMIT + 10; index += 1) {
    result = apply(result, { state: 'passed', evidence: { kind: 'ai', text: `suggestion ${index}` } }, ORIGINAL, `2026-12-17T05:${String(index % 60).padStart(2, '0')}:00.000Z`);
  }
  assert.equal(result.evidence.length, EVIDENCE_LIMIT);
  assert.ok(result.evidence.some(entry => entry.text === JUNIT.text), 'the JUnit evidence was trimmed away');
  assert.equal(effectiveState(result, ORIGINAL), 'passed');
});

test('blocked needs a reason and not applicable needs a justification, also after a change', () => {
  assert.match(rejected(undefined, { state: 'blocked' }, CHANGED, T1), /what blocks it/);
  assert.match(rejected(undefined, { state: 'not-applicable' }, CHANGED, T1), /does not apply/);
  const na = apply(undefined, { state: 'not-applicable', note: 'No login on this screen' }, ORIGINAL, T0);
  assert.equal(isResolved(na, ORIGINAL), true);
  assert.equal(isResolved(na, CHANGED), false, 'a justification for an earlier requirement does not carry over');
});

function task(criteria: AcceptanceCriterion[]) {
  return { provider: 'manual', externalId: 'TRD-000000-001', title: 'Synthetic', acceptanceCriteria: criteria };
}

function baseRecord(criteria: AcceptanceCriterion[]): WorkRecord {
  return new WorkStore('unused').fresh('manual', 'manual', task(criteria), true);
}

test('a legacy record keeps its conservative change time through the first refresh and an acknowledgement', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const criteria: AcceptanceCriterion[] = [{ id: 'AC-01', text: 'A' }];
  const legacy = { criteriaHashes: { 'AC-01': textHash('A') }, requirementsChangedAt: at, detailed: true, remote: { acceptanceCriteria: criteria } } as unknown as WorkRecord;
  assert.equal(revisionSince(legacy)['AC-01'], at);
  const refreshed = compareCriteria(legacy, criteria, '2026-12-17T00:00:00.000Z');
  assert.deepEqual(refreshed.changed, []);
  assert.equal(refreshed.since['AC-01'], at, 'the first refresh dropped the legacy change time, reviving old evidence');
});
