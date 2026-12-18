import type { ActionView, ServiceView } from './services-view';
import type { EvidenceCategory } from './work/verification';

/*
 * Project checks run from Verify. They reuse Project actions: the same approved command,
 * the same runner and the same in-memory output. Nothing here records a result: a run is
 * shown with its exit code, and only the person attaches it to a criterion as evidence.
 */

export type CheckOutcome = 'not-run' | 'running' | 'passed' | 'failed' | 'stopped';

export const OUTCOME_LABEL: Record<CheckOutcome, string> = {
  'not-run': 'Not run',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  stopped: 'Stopped',
};

/** A check's outcome from Axio's own record of the run: the process's exit code, never its text. */
export function checkOutcome(service: Pick<ServiceView, 'state' | 'exitCode'> | null): CheckOutcome {
  if (!service) return 'not-run';
  if (service.state === 'starting' || service.state === 'running' || service.state === 'stopping' || service.state === 'unhealthy') return 'running';
  if (service.state === 'stopped') return 'stopped';
  if (service.state === 'finished' && service.exitCode === 0) return 'passed';
  return 'failed';
}

/** The latest run of each check, by action id. */
export function latestRuns(services: readonly ServiceView[], projectId: string): Map<string, ServiceView> {
  const latest = new Map<string, ServiceView>();
  for (const service of services) {
    if (service.projectId !== projectId || service.service) continue;
    const seen = latest.get(service.actionId);
    if (!seen || service.startedAt > seen.startedAt) latest.set(service.actionId, service);
  }
  return latest;
}

const FAILURE = /\b(FAILED|FAILURE|ERROR|Exception|AssertionError|AssertionFailedError|Caused by)\b|\berror:|✖|not ok \d/;

/** Line numbers (0-based) that look like a failure, so "View failure" can go straight there. */
export function failureLines(log: string, limit = 50): number[] {
  const lines = log.split(/\r?\n/);
  const found: number[] = [];
  for (let index = 0; index < lines.length && found.length < limit; index += 1) {
    if (FAILURE.test(lines[index]!)) found.push(index);
  }
  return found;
}

/** The last lines of the output, for evidence and for an investigation request. */
export function tail(log: string, lines = 30): string {
  return log.split(/\r?\n/).filter((line, index, all) => index < all.length - 1 || line !== '').slice(-lines).join('\n');
}

/** How the run is filed as evidence: a test or build result. Never "browser" or "manual". */
export function evidenceCategory(action: Pick<ActionView, 'kind' | 'id'>): EvidenceCategory | undefined {
  const tool = action.id.split(':')[0];
  if (action.kind === 'test') return tool === 'node' ? undefined : 'junit';
  if (action.kind === 'build') return tool === 'gradle' ? 'gradle-build' : tool === 'maven' ? 'maven-build' : undefined;
  return undefined;
}

/** What the evidence says: the exact command, its exit code and when, then the end of its output. */
export function evidenceText(action: Pick<ActionView, 'display'>, run: Pick<ServiceView, 'exitCode' | 'endedAt' | 'state'>, log: string): string {
  const exit = run.exitCode === null ? run.state : `exit code ${run.exitCode}`;
  return [`${action.display} — ${exit}${run.endedAt ? `, finished ${run.endedAt}` : ''} (run from Axio Verify)`, '', tail(log, 12)].join('\n').trim();
}

/** A draft for the assistant: never sent by Axio; the person reads it and decides. */
export function investigateRequest(action: Pick<ActionView, 'display'>, run: Pick<ServiceView, 'exitCode' | 'state'>, log: string, root: string | null): string {
  const exit = run.exitCode === null ? run.state : `exit code ${run.exitCode}`;
  return [
    `The check \`${action.display}\` failed (${exit})${root ? ` in ${root}` : ''}.`,
    '',
    'Last lines of its output:',
    '```',
    tail(log, 40) || '(no output)',
    '```',
    '',
    'Find the cause and propose the smallest fix. Do not change any file until I approve it.',
  ].join('\n');
}
