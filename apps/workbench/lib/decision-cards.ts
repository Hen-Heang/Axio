import type { SessionRecord, TaskRecord } from '@ax-harness/core';

/*
 * Decision cards: the person's decisions a task is waiting on, shown in the
 * conversation where the work happens. Each card is derived from the records every
 * time and offers only decisions Axio actually enforces:
 *
 *   plan approval        the lifecycle move out of Plan (canTransition decides)
 *   implementation       an implementation session's approval, recorded with the time
 *                        and a working-tree baseline when the session starts
 *   verification         a quality run, authorised by the digest of the reviewed plan
 *   acceptance           the review decision, refused while anything blocks it
 *
 * There is deliberately no card for tool permissions inside an assistant: Axio does
 * not enforce them, so it does not pretend to. Pure, with type-only imports, so the
 * page, its client components and the unit tests share it.
 */

export interface PhaseChoice {
  id: string;
  title: string;
}

export interface ScopeFacts {
  taskTitle: string;
  projectName: string;
  checks: number;
}

/** An assistant's statements about its own work, always marked unverified. */
export interface Claims {
  goal: string;
  nextSteps: string[];
}

export type DecisionCard =
  | {
    kind: 'plan-approval';
    scope: ScopeFacts;
    /**
     * Phases the task passes through on its way to Plan, in order, when a plan was
     * written before the task reached Plan. Empty when the task is already in Plan.
     */
    via: PhaseChoice[];
    forward: PhaseChoice;
    back: PhaseChoice | null;
    risks: string[];
    claims: Claims | null;
  }
  | {
    kind: 'implementation';
    scope: ScopeFacts;
    status: 'awaiting' | 'approved';
    approvedAt: string | null;
    baselineRecorded: boolean;
    risks: string[];
  }
  | {
    kind: 'verification';
    scope: ScopeFacts;
    status: 'not-run' | 'current' | 'stale' | 'unreadable';
    risks: string[];
  }
  | {
    kind: 'acceptance';
    scope: ScopeFacts;
    status: 'awaiting' | 'accepted' | 'changes-requested';
    blockers: string[];
    decidedAt: string | null;
    note: string | null;
    verifiedByEvidence: boolean;
  };

export interface DecisionInput {
  task: Pick<TaskRecord, 'title' | 'phase' | 'status' | 'acceptanceChecks'>;
  projectName: string;
  /** The moves the lifecycle allows from the task's phase. */
  forward: PhaseChoice[];
  back: PhaseChoice[];
  sessions: readonly (Pick<SessionRecord, 'approval' | 'result' | 'updatedAt'> & Partial<Pick<SessionRecord, 'template' | 'turns'>>)[];
  /**
   * When the task is before Plan: the lifecycle's straight path from its phase to Plan
   * (Plan last), and Plan's own next move. Empty when Plan is not ahead of it.
   */
  toPlan?: { via: PhaseChoice[]; forward: PhaseChoice | null };
  /** Only read for the verify and review phases, or when a decision exists. */
  review: null | {
    decision: null | { outcome: 'accepted' | 'changes-requested'; decidedAt: string; note: string | null; verifiedByEvidence: boolean };
    blockers: string[];
    run: 'none' | 'unavailable' | { current: boolean };
  };
}

/** The template the Plan starting point uses. */
export const PLAN_TEMPLATE = 'plan-feature';

const REVIEW_PHASES = new Set(['review', 'evaluate', 'human-approval']);

/** The phases whose cards need the review state; reading it costs a Git status. */
export function needsReviewState(phase: string): boolean {
  return phase === 'verify' || REVIEW_PHASES.has(phase);
}

export function decisionCards(input: DecisionInput): DecisionCard[] {
  const { task } = input;
  if (task.status !== 'open') return [];
  const scope: ScopeFacts = { taskTitle: task.title, projectName: input.projectName, checks: task.acceptanceChecks.length };
  const noChecks = task.acceptanceChecks.length === 0
    ? ['No acceptance checks are recorded, so verification will have nothing to decide.']
    : [];
  const newest = [...input.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cards: DecisionCard[] = [];

  // A plan written while the task was still before Plan (the usual case when a task
  // starts from Home and the person asks for a plan straight away) is approved the
  // same way; approving walks the lifecycle through each phase up to Plan and on.
  const early = task.phase !== 'plan' && input.toPlan?.forward && input.toPlan.via.length
    && newest.some(session => session.template?.id === PLAN_TEMPLATE && (session.turns ?? []).some(turn => turn.status === 'completed'))
    ? input.toPlan : null;
  const forward = task.phase === 'plan' ? input.forward[0] : early?.forward;
  if (forward) {
    const result = newest.find(session => session.result)?.result ?? null;
    cards.push({
      kind: 'plan-approval',
      scope,
      via: early ? early.via : [],
      forward,
      back: early ? null : input.back[0] ?? null,
      risks: [
        `Approving lets an implementation session change files in ${input.projectName}. The changes happen in your own client, which asks before each edit; Axio never edits, stages or commits.`,
        ...noChecks,
      ],
      claims: result ? { goal: result.goal, nextSteps: [...result.nextSteps] } : null,
    });
  }

  if (task.phase === 'implement') {
    const approved = newest.find(session => session.approval);
    cards.push({
      kind: 'implementation',
      scope,
      status: approved ? 'approved' : 'awaiting',
      approvedAt: approved?.approval?.approvedAt ?? null,
      baselineRecorded: Boolean(approved?.approval?.baselineFingerprint),
      risks: approved && !approved.approval?.baselineFingerprint
        ? ['No working-tree baseline was recorded, so changes made before the approval cannot be told apart.']
        : approved ? [] : ['The project’s files will change. Approval records the time and the working tree as it is now, so later changes can be compared.'],
    });
  }

  if (task.phase === 'verify' && input.review) {
    const run = input.review.run;
    cards.push({
      kind: 'verification',
      scope,
      status: run === 'none' ? 'not-run' : run === 'unavailable' ? 'unreadable' : run.current ? 'current' : 'stale',
      risks: [
        'A quality run executes the commands the project declares, as you, in its folder. API keys and the session token are withheld.',
        ...noChecks,
      ],
    });
  }

  if (input.review && (REVIEW_PHASES.has(task.phase) || input.review.decision)) {
    const decision = input.review.decision;
    cards.push({
      kind: 'acceptance',
      scope,
      status: decision ? decision.outcome : 'awaiting',
      blockers: input.review.blockers,
      decidedAt: decision?.decidedAt ?? null,
      note: decision?.note ?? null,
      verifiedByEvidence: decision?.verifiedByEvidence ?? false,
    });
  }

  return cards;
}
