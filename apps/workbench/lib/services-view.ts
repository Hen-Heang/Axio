/*
 * How project services and commands are shown. Pure, shared by the Running list, the
 * project actions and their unit tests. The shapes mirror the JSON of /api/services and
 * /api/projects/[id]/actions.
 */

export type ServiceState = 'starting' | 'running' | 'unhealthy' | 'failed' | 'stopping' | 'stopped' | 'finished';
export type ActionKind = 'run' | 'test' | 'build' | 'lint';
export type ApprovalState = 'approved' | 'changed' | 'new';

export interface ServiceView {
  id: string;
  projectId: string;
  projectName?: string | null;
  actionId: string;
  kind: ActionKind;
  label: string;
  display: string;
  service: boolean;
  state: ServiceState;
  port: number | null;
  portConfirmed: boolean;
  url: string | null;
  readiness?: 'port' | 'http' | 'log' | 'manual';
  ready?: boolean;
  readyAt?: string | null;
  startedAt: string;
  endedAt: string | null;
  exitCode: number | null;
  message: string | null;
}

export interface ActionView {
  id: string;
  kind: ActionKind;
  label: string;
  display: string;
  source: string;
  service: boolean;
  digest: string;
  approval: ApprovalState;
  approvedAt: string | null;
  port: number | null;
  /** The build module it is limited to (`:orders-api`), else null or absent for the whole build. */
  module?: string | null;
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'running';

export function isLive(state: ServiceState): boolean {
  return state === 'starting' || state === 'running' || state === 'unhealthy' || state === 'stopping';
}

/** One word and a tone, so the dot never carries the state alone. */
export function stateLabel(service: Pick<ServiceView, 'state' | 'service' | 'exitCode'> & Partial<Pick<ServiceView, 'readiness' | 'ready'>>): { label: string; tone: Tone } {
  // With the default readiness, a port that answers is what "Running" has always meant.
  // A service with its own readiness check is "Running" until that check passes.
  const ownCheck = service.service && service.readiness !== undefined && service.readiness !== 'port';
  switch (service.state) {
    case 'starting': return { label: 'Starting', tone: 'running' };
    case 'running':
      if (ownCheck) return service.ready ? { label: 'Ready', tone: 'success' } : { label: 'Not ready yet', tone: 'running' };
      return service.service ? { label: 'Running', tone: 'success' } : { label: 'Running', tone: 'running' };
    case 'unhealthy': return ownCheck && service.ready ? { label: 'Ready', tone: 'success' } : { label: ownCheck ? 'Not ready' : 'No port yet', tone: 'warning' };
    case 'stopping': return { label: 'Stopping', tone: 'neutral' };
    case 'stopped': return { label: 'Stopped', tone: 'neutral' };
    case 'finished': return { label: service.exitCode === 0 ? 'Passed' : 'Finished', tone: 'success' };
    case 'failed': return { label: service.service ? 'Failed' : `Failed${service.exitCode === null ? '' : ` (exit ${service.exitCode})`}`, tone: 'danger' };
  }
}

/** The port to show: only one a connection confirmed, never a guess. */
export function hostLabel(service: Pick<ServiceView, 'url' | 'portConfirmed' | 'port'>): string | null {
  return service.portConfirmed && service.url ? service.url.replace(/^https?:\/\//, '') : null;
}

/** The project's main service: the approved Run action that is live, else the latest one. */
export function mainService(services: ServiceView[], projectId: string): ServiceView | null {
  const runs = services.filter(service => service.projectId === projectId && service.kind === 'run');
  return runs.find(service => isLive(service.state)) ?? runs[0] ?? null;
}

/** What the approval dialog says about a command that changed since it was approved. */
export function approvalNote(action: Pick<ActionView, 'approval'>): string | null {
  if (action.approval === 'changed') return 'This command or what it depends on changed since you approved it. Read it again before it runs.';
  if (action.approval === 'new') return 'Axio runs this once you approve it, and asks again if it changes.';
  return null;
}
