import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { decisionCards, needsReviewState, type DecisionInput } from '../lib/decision-cards';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

function input(phase: string, extra: Partial<DecisionInput> = {}, task: Partial<TaskRecord> = {}): DecisionInput {
  return {
    task: { title: 'Add order cancellation', phase, status: 'open', acceptanceChecks: [{ id: 'c1', text: 'Tests pass', state: 'unrun' }], ...task },
    projectName: 'Orders',
    forward: [{ id: 'implement', title: 'Implement' }],
    back: [{ id: 'investigate', title: 'Investigate' }],
    sessions: [],
    review: null,
    ...extra,
  };
}

type SessionFacts = Pick<SessionRecord, 'approval' | 'result' | 'updatedAt'>;
const result = (goal: string, nextSteps: string[]): NonNullable<SessionRecord['result']> => ({
  goal, status: 'partial', completed: [], changedFiles: [], decisions: [], blockers: [], failedAttempts: [], nextSteps, validation: [],
  proposedChecks: [], producedAt: at(1), claimsVerified: false,
});

test('nothing is asked of a closed task, or in a phase without a decision', () => {
  assert.deepEqual(decisionCards(input('plan', {}, { status: 'done' })), []);
  assert.deepEqual(decisionCards(input('plan', {}, { status: 'blocked' })), []);
  assert.deepEqual(decisionCards(input('investigate')), []);
  assert.deepEqual(decisionCards(input('requirement')), []);
});

test('plan approval offers the lifecycle’s own moves, with the newest result as unverified claims', () => {
  const sessions: SessionFacts[] = [
    { updatedAt: at(2), result: result('Old goal', []) },
    { updatedAt: at(5), result: result('Cancel PENDING and PAID orders', ['Add the endpoint', 'Test refusals']) },
    { updatedAt: at(9), result: null },
  ];
  const [card] = decisionCards(input('plan', { sessions }));
  assert.equal(card?.kind, 'plan-approval');
  if (card?.kind !== 'plan-approval') return;
  assert.deepEqual(card.forward, { id: 'implement', title: 'Implement' });
  assert.deepEqual(card.back, { id: 'investigate', title: 'Investigate' });
  assert.deepEqual(card.claims, { goal: 'Cancel PENDING and PAID orders', nextSteps: ['Add the endpoint', 'Test refusals'] });
  assert.match(card.risks[0]!, /never edits, stages or commits/);

  const [bare] = decisionCards(input('plan', {}, { acceptanceChecks: [] }));
  assert.ok(bare?.kind === 'plan-approval' && bare.claims === null);
  assert.ok(bare?.kind === 'plan-approval' && bare.risks.some(risk => /No acceptance checks/.test(risk)));
  assert.deepEqual(decisionCards(input('plan', { forward: [] })), [], 'no card when the lifecycle allows no forward move');
});

test('a plan written before the task reached Plan can be approved, walking the lifecycle', () => {
  const toPlan = {
    via: [{ id: 'load-context', title: 'Load context' }, { id: 'investigate', title: 'Investigate' }, { id: 'plan', title: 'Plan' }],
    forward: { id: 'implement', title: 'Implement' },
  };
  const turn = (status: 'completed' | 'running') => ({ status } as NonNullable<SessionRecord['turns']>[number]);
  const planned = { updatedAt: at(4), result: null, template: { id: 'plan-feature', hash: 'h', edited: false }, turns: [turn('completed')] };

  const [card] = decisionCards(input('requirement', { toPlan, forward: [{ id: 'load-context', title: 'Load context' }], sessions: [planned] }));
  assert.equal(card?.kind, 'plan-approval');
  if (card?.kind !== 'plan-approval') return;
  assert.deepEqual(card.via.map(step => step.id), ['load-context', 'investigate', 'plan']);
  assert.deepEqual(card.forward, { id: 'implement', title: 'Implement' });
  assert.equal(card.back, null, 'no return move is offered from before Plan');

  // No card without a finished Plan reply: a running one, another template, or none.
  assert.deepEqual(decisionCards(input('requirement', { toPlan, sessions: [{ ...planned, turns: [turn('running')] }] })), []);
  assert.deepEqual(decisionCards(input('requirement', { toPlan, sessions: [{ ...planned, template: { id: 'investigate', hash: 'h', edited: false } }] })), []);
  assert.deepEqual(decisionCards(input('requirement', { toPlan })), []);
  // Nor when Plan is not ahead.
  assert.deepEqual(decisionCards(input('requirement', { toPlan: { via: [], forward: null }, sessions: [planned] })), []);
  // In Plan itself the card is the usual one, with nothing to pass through.
  const [inPlan] = decisionCards(input('plan', { toPlan: { via: [], forward: null }, sessions: [planned] }));
  assert.ok(inPlan?.kind === 'plan-approval' && inPlan.via.length === 0 && inPlan.back?.id === 'investigate');
});

test('implementation shows the real approval and whether a baseline was recorded', () => {
  const [awaiting] = decisionCards(input('implement'));
  assert.ok(awaiting?.kind === 'implementation' && awaiting.status === 'awaiting' && awaiting.approvedAt === null);

  const withBaseline = decisionCards(input('implement', { sessions: [{ updatedAt: at(3), result: null, approval: { scope: 'implementation', approvedAt: at(3), baselineFingerprint: 'abc' } }] }))[0];
  assert.ok(withBaseline?.kind === 'implementation');
  if (withBaseline?.kind !== 'implementation') return;
  assert.equal(withBaseline.status, 'approved');
  assert.equal(withBaseline.approvedAt, at(3));
  assert.equal(withBaseline.baselineRecorded, true);
  assert.deepEqual(withBaseline.risks, []);

  const without = decisionCards(input('implement', { sessions: [{ updatedAt: at(3), result: null, approval: { scope: 'implementation', approvedAt: at(3), baselineFingerprint: null } }] }))[0];
  assert.ok(without?.kind === 'implementation' && !without.baselineRecorded && /No working-tree baseline/.test(without.risks[0]!));
});

test('verification reports the attached run as it is', () => {
  const status = (run: NonNullable<DecisionInput['review']>['run']) => {
    const [card] = decisionCards(input('verify', { review: { decision: null, blockers: [], run } }));
    return card?.kind === 'verification' ? card.status : null;
  };
  assert.equal(status('none'), 'not-run');
  assert.equal(status('unavailable'), 'unreadable');
  assert.equal(status({ current: true }), 'current');
  assert.equal(status({ current: false }), 'stale');
  assert.deepEqual(decisionCards(input('verify')), [], 'without the review state there is nothing to report');
});

test('acceptance carries the blockers and the recorded decision', () => {
  const blocked = decisionCards(input('human-approval', { review: { decision: null, blockers: ['A check has no current evidence.'], run: 'none' } }))[0];
  assert.ok(blocked?.kind === 'acceptance' && blocked.status === 'awaiting');
  assert.deepEqual(blocked?.kind === 'acceptance' && blocked.blockers, ['A check has no current evidence.']);

  const decided = decisionCards(input('review', {
    review: { decision: { outcome: 'changes-requested', decidedAt: at(7), note: 'Handle SHIPPED', verifiedByEvidence: false }, blockers: [], run: 'none' },
  }))[0];
  assert.ok(decided?.kind === 'acceptance');
  if (decided?.kind !== 'acceptance') return;
  assert.equal(decided.status, 'changes-requested');
  assert.equal(decided.note, 'Handle SHIPPED');
  assert.equal(decided.decidedAt, at(7));
});

test('only the phases whose cards use it read the review state', () => {
  assert.deepEqual(['requirement', 'plan', 'implement', 'verify', 'review', 'evaluate', 'human-approval', 'handoff'].filter(needsReviewState), ['verify', 'review', 'evaluate', 'human-approval']);
});
