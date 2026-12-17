import { formatElapsed, formatWhen } from './format';

/*
 * One project check's state on the Verify view, from what was observed only: the run
 * that just finished on this page, else the run recorded for the task, else nothing.
 * Pure, so the component and its unit tests share it.
 */

export interface CheckOutput {
  stage: string;
  title: string;
  outcome: string;
  tail: string;
  reason: string | null;
  command: string | null;
  exitCode: number | null;
  durationMs: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}

/** The task's recorded run, as the server read it. */
export interface CheckLatest {
  current: boolean;
  finishedAt: string | null;
  gates: Array<{ stage: string; outcome: string; reason: string | null; exitCode: number | null; durationMs: number | null }>;
}

export interface CheckState {
  label: string;
  tone: 'neutral' | 'running' | 'success' | 'danger' | 'warning';
  /** Exit code, duration and when, as recorded. */
  facts: string | null;
  /** Whether it has a result, so its button says Run again. */
  ran: boolean;
}

const OUTCOME: Record<string, { label: string; tone: CheckState['tone'] }> = {
  passed: { label: 'Passed', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  'timed-out': { label: 'Timed out', tone: 'danger' },
  'execution-error': { label: 'Could not run', tone: 'danger' },
  unavailable: { label: 'Unavailable', tone: 'warning' },
};

function facts(exitCode: number | null, durationMs: number | null, at: string | null): string | null {
  const parts = [
    exitCode === null ? null : `exit ${exitCode}`,
    durationMs === null ? null : formatElapsed(durationMs),
    at ? formatWhen(at) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export function checkState(stage: string, input: { running: string | null; output: CheckOutput | null; latest: CheckLatest | null }): CheckState {
  if (input.running === stage || input.running === 'all') return { label: 'Running', tone: 'running', facts: null, ran: false };
  if (input.output) {
    const known = OUTCOME[input.output.outcome];
    if (known) return { ...known, facts: facts(input.output.exitCode, input.output.durationMs, input.output.finishedAt), ran: true };
    if (input.output.reason === 'prior-gate-failed') return { label: 'Skipped: an earlier check failed', tone: 'neutral', facts: null, ran: false };
  }
  const recorded = input.latest?.gates.find(gate => gate.stage === stage && gate.reason !== 'not-selected' && gate.outcome !== 'unrun');
  if (recorded && input.latest) {
    const known = OUTCOME[recorded.outcome] ?? { label: recorded.outcome, tone: 'neutral' as const };
    // A result for an older tree says nothing about this one.
    if (!input.latest.current) return { label: `${known.label} earlier · needs recheck`, tone: 'warning', facts: facts(recorded.exitCode, recorded.durationMs, input.latest.finishedAt), ran: true };
    return { ...known, facts: facts(recorded.exitCode, recorded.durationMs, input.latest.finishedAt), ran: true };
  }
  return { label: 'Not run', tone: 'neutral', facts: null, ran: false };
}

/**
 * What "Ask AI to fix" puts in the composer: the observed failure and a request for a
 * proposal. It asks for no change before the person approves, and it is never sent by
 * itself. The output is the tail the person saw, not more.
 */
export function checkFixRequest(output: CheckOutput, context: { root: string; branch: string | null } | null): string {
  const where = context ? ` in ${context.root}${context.branch ? ` on branch ${context.branch}` : ''}` : '';
  const exit = output.exitCode === null ? output.outcome : `exit code ${output.exitCode}`;
  return [
    `The "${output.title}" check failed (${exit}) running \`${output.command ?? 'its command'}\`${where}.`,
    '',
    'Last lines of its output:',
    '```',
    output.tail.trim() || '(no output)',
    '```',
    '',
    'Find the cause and propose the smallest fix. Do not change any file until I approve it.',
  ].join('\n');
}
