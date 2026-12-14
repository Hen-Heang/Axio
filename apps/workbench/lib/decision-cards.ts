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
  sessions: readonly Pick<SessionRecord, 'approval' | 'result' | 'updatedAt'>[];
  /** Only read for the verify and review phases, or when a decision exists. */
  review: null | {
    decision: null | { outcome: 'accepted' | 'changes-requested'; decidedAt: string; note: string | null; verifiedByEvidence: boolean };
    blockers: string[];
    run: 'none' | 'unavailable' | { current: boolean };
  };
}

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

  if (task.phase === 'plan' && input.forward[0]) {
    const result = newest.find(session => session.result)?.result ?? null;
    cards.push({
      kind: 'plan-approval',
      scope,
      forward: input.forward[0],
      back: input.back[0] ?? null,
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
