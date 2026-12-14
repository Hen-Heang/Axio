import type { SessionRecord } from '@ax-harness/core';

/*
 * Evidence cards: the technical record of a task, as short cards in the conversation.
 * Every card names where its content came from and which of three kinds it is:
 *
 *   observed    Axio read it itself: Git status, a recorded quality run, the
 *               acceptance rules evaluated against them
 *   assistant   an assistant said it about its own work; never a result
 *   human       a person recorded it: findings, check states marked by hand
 *
 * A check counts as passed only from a current recorded run; a gate that did not run
 * says so. Nothing an assistant reported is turned into a verdict here. Pure, with
 * type-only imports, so the page, its client components and the unit tests share it.
 */

export type EvidenceOrigin = 'observed' | 'assistant' | 'human';

export type GateOutcome = 'passed' | 'failed' | 'timed-out' | 'execution-error' | 'unavailable' | 'unrun';
export type CheckVerdict = 'passed' | 'failed' | 'unavailable' | 'unrun' | 'stale';
export type ChangeKind = 'modified' | 'added' | 'deleted' | 'untracked' | 'conflicted' | 'type-changed';

export interface EvidenceInput {
  projectName: string;
  /** null when Git could not be read; the card then says so instead of showing nothing. */
  changes: null | {
    branch: string | null;
    head: string | null;
    files: Array<{ path: string; kind: ChangeKind }>;
    truncated: boolean;
    /** When the implementation approval recorded the tree; files unchanged since are left out. */
    baselineAt: string | null;
  };
  run:
    | { state: 'none' }
    | { state: 'unavailable' }
    | {
      state: 'attached';
      id: string;
      finalStatus: 'pass' | 'fail' | 'incomplete' | null;
      finishedAt: string | null;
      current: boolean;
      startedInWorkbench: boolean;
      gates: Array<{ stage: string; title: string; outcome: GateOutcome; reason: string | null }>;
    };
  /** The acceptance evaluation; null when it could not be read. */
  acceptance: null | {
    checks: Array<{ text: string; source: 'evidence' | 'recorded'; stage: string | null; verdict: CheckVerdict }>;
    blockers: string[];
  };
  findings: Array<{ severity: 'blocking' | 'should-fix' | 'note'; text: string; path: string | null; line: number | null; status: 'open' | 'resolved' }>;
  /** The task's sessions; the newest structured result supplies the assistant's claims. */
  sessions: ReadonlyArray<Pick<SessionRecord, 'id' | 'provider' | 'result' | 'updatedAt'>>;
  /** Whether the phase is one where a decision card already lists the blockers. */
  blockersShownElsewhere: boolean;
  /** Whether a handoff is worth pointing at: the task reached Handoff, or was accepted. */
  handoffReady: boolean;
}

export const CARD_LIMIT = { files: 8, findings: 5, claims: 6 } as const;

export type EvidenceCard =
  | {
    kind: 'changes';
    origin: 'observed';
    source: string;
    state: 'unreadable' | 'clean' | 'changed';
    count: number;
    byKind: Partial<Record<ChangeKind, number>>;
    files: Array<{ path: string; kind: ChangeKind }>;
    more: number;
    truncated: boolean;
    /** When the baseline was recorded, if the comparison used one. */
    at: string | null;
  }
  | {
    kind: 'quality-run';
    origin: 'observed';
    source: string;
    state: 'none' | 'unreadable' | 'current' | 'stale';
    finalStatus: 'pass' | 'fail' | 'incomplete' | null;
    gates: Array<{ stage: string; title: string; outcome: GateOutcome; reason: string | null }>;
    /** When the run finished. */
    at: string | null;
  }
  | {
    kind: 'checklist';
    /** Mixed: each check carries its own origin. */
    origin: 'observed' | 'human';
    source: string;
    checks: Array<{ text: string; verdict: CheckVerdict; origin: 'observed' | 'human'; basis: string }>;
    blockers: string[];
  }
  | {
    kind: 'findings';
    origin: 'human';
    source: string;
    open: number;
    blocking: number;
    resolved: number;
    items: Array<{ severity: 'blocking' | 'should-fix' | 'note'; text: string; where: string | null }>;
  }
  | {
    kind: 'claims';
    origin: 'assistant';
    source: string;
    sessionId: string;
    /** When the assistant produced the result. */
    at: string;
    status: string;
    changedFiles: string[];
    /** Claimed changed files that Git does not show as changed now; null when Git was not read. */
    notInGit: number | null;
    validation: string[];
    blockers: string[];
  }
  | {
    kind: 'handoff';
    origin: 'observed';
    source: string;
  };

const SEVERITY_ORDER = { blocking: 0, 'should-fix': 1, note: 2 } as const;

function runSource(run: Extract<EvidenceInput['run'], { state: 'attached' }>): string {
  const how = run.startedInWorkbench ? 'run from Axio' : 'attached from AX CLI';
  return `Quality run ${run.id} · ${how}`;
}

/** Whether there is anything to show beyond an empty record. */
function hasRecord(input: EvidenceInput): boolean {
  return Boolean(
    (input.changes && input.changes.files.length > 0)
    || input.run.state !== 'none'
    || input.findings.length > 0
    || input.sessions.some(session => session.result)
    || input.acceptance?.checks.some(check => check.verdict !== 'unrun'),
  );
}

export function evidenceCards(input: EvidenceInput): EvidenceCard[] {
  // A task nobody has worked on yet has no evidence; empty cards would only be noise.
  if (!hasRecord(input)) return [];
  const cards: EvidenceCard[] = [];

  // 1. Changed files, as Git reports them now.
  if (input.changes === null) {
    cards.push({ kind: 'changes', origin: 'observed', source: `Git status of ${input.projectName}`, state: 'unreadable', count: 0, byKind: {}, files: [], more: 0, truncated: false, at: null });
  } else {
    const { files, branch, head, baselineAt, truncated } = input.changes;
    const byKind: Partial<Record<ChangeKind, number>> = {};
    for (const file of files) byKind[file.kind] = (byKind[file.kind] ?? 0) + 1;
    const where = [branch ? `branch ${branch}` : null, head ? head.slice(0, 12) : null].filter(Boolean).join(' at ');
    cards.push({
      kind: 'changes',
      origin: 'observed',
      source: `Git status of ${input.projectName}${where ? `, ${where}` : ''}${baselineAt ? ', compared with the baseline recorded at approval' : ''}`,
      state: files.length === 0 ? 'clean' : 'changed',
      count: files.length,
      byKind,
      files: files.slice(0, CARD_LIMIT.files),
      more: Math.max(0, files.length - CARD_LIMIT.files),
      truncated,
      at: baselineAt,
    });
  }

  // 2. The attached quality run: each gate's recorded outcome, never more.
  const run = input.run;
  if (run.state === 'attached') {
    cards.push({ kind: 'quality-run', origin: 'observed', source: runSource(run), state: run.current ? 'current' : 'stale', finalStatus: run.finalStatus, gates: run.gates, at: run.finishedAt });
  } else {
    cards.push({
      kind: 'quality-run',
      origin: 'observed',
      source: run.state === 'none' ? 'No run record is attached to this task' : 'The attached run record could not be read or has changed',
      state: run.state === 'none' ? 'none' : 'unreadable',
      finalStatus: null,
      gates: [],
      at: null,
    });
  }

  // 3. Acceptance checks: a linked check takes the run's verdict, an unlinked one is the person's record.
  if (input.acceptance && input.acceptance.checks.length > 0) {
    const gateName = (stage: string | null) => (run.state === 'attached' ? run.gates.find(gate => gate.stage === stage)?.title : undefined) ?? stage;
    const checks = input.acceptance.checks.map(check => ({
      text: check.text,
      verdict: check.verdict,
      origin: check.source === 'evidence' ? 'observed' as const : 'human' as const,
      basis: check.source === 'evidence'
        ? check.verdict === 'stale' ? `gate ${gateName(check.stage)}, from a run that no longer matches the tree` : check.verdict === 'unrun' && run.state !== 'attached' ? `gate ${gateName(check.stage)}, not run yet` : `gate ${gateName(check.stage)}`
        : 'recorded by you, no run evidence',
    }));
    cards.push({
      kind: 'checklist',
      origin: checks.every(check => check.origin === 'observed') ? 'observed' : 'human',
      source: run.state === 'attached' ? `The task’s acceptance checks, evaluated against ${run.id}` : 'The task’s acceptance checks, evaluated without a run',
      checks,
      blockers: input.blockersShownElsewhere ? [] : input.acceptance.blockers,
    });
  }

  // 4. Review findings a person recorded.
  if (input.findings.length > 0) {
    const open = input.findings.filter(finding => finding.status === 'open');
    cards.push({
      kind: 'findings',
      origin: 'human',
      source: 'Review findings you recorded on this task',
      open: open.length,
      blocking: open.filter(finding => finding.severity === 'blocking').length,
      resolved: input.findings.length - open.length,
      items: [...open]
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
        .slice(0, CARD_LIMIT.findings)
        .map(finding => ({ severity: finding.severity, text: finding.text, where: finding.path ? `${finding.path}${finding.line ? `:${finding.line}` : ''}` : null })),
    });
  }

  // 5. What the assistant said about its own work, kept apart from everything observed.
  const reported = [...input.sessions].filter(session => session.result).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (reported?.result) {
    const result = reported.result;
    const observed = input.changes ? new Set(input.changes.files.map(file => file.path)) : null;
    cards.push({
      kind: 'claims',
      origin: 'assistant',
      source: `Structured result of a ${reported.provider === 'manual' ? 'manual' : 'Claude Code'} session, reported by the assistant`,
      sessionId: reported.id,
      at: result.producedAt,
      status: result.status,
      changedFiles: result.changedFiles.slice(0, CARD_LIMIT.claims),
      notInGit: observed ? result.changedFiles.filter(path => !observed.has(path)).length : null,
      validation: result.validation.slice(0, CARD_LIMIT.claims),
      blockers: result.blockers.slice(0, CARD_LIMIT.claims),
    });
  }

  // 6. The handoff, built from these same records when it is opened.
  if (input.handoffReady) {
    cards.push({ kind: 'handoff', origin: 'observed', source: 'Built from the task, its sessions, the run and the review when you open it' });
  }

  return cards;
}
