import type { WorkbenchProject } from '@ax-harness/core';
import type { WorkbenchStore } from './store';

/*
 * "Remove from Axio": takes a registered project off Axio's lists, by the person's
 * decision of 2026-12-18. Only Axio's own records change. The folder on disk is never
 * read, moved or deleted. The project's tasks and sessions are kept (they show without a
 * project); TRDs connected to it go back to "Needs repository"; its action approvals are
 * dropped. Its terminals and services (only ones Axio started) are closed first when the
 * person confirmed that; otherwise removal is refused while one still runs, so nothing
 * Axio started is left without a project.
 */

export interface RemoveProjectDeps {
  store: WorkbenchStore;
  /** Every terminal: its id, its task and whether it still runs. */
  terminals: () => { id: string; taskId: string; status: 'running' | 'exited' }[];
  /** Every service or command Axio started: its id, its project and whether it is still live. */
  services: () => { id: string; projectId: string; live: boolean }[];
  closeTerminal: (id: string) => void;
  stopService: (id: string) => void;
  /** Disconnects the TRDs connected to the project; returns how many. */
  forgetTrds: (projectId: string) => Promise<number>;
  /** Drops the project's action approvals. */
  forgetApprovals: (projectId: string) => Promise<void>;
  /** Takes the repository out of any Personal project group; the folder is untouched. */
  forgetGroups?: (projectId: string) => Promise<void>;
  /** Waits between checks that stopped services have ended. */
  sleep?: (ms: number) => Promise<void>;
}

export type RemoveProjectResult =
  | { ok: true; value: { project: WorkbenchProject; tasks: number; trds: number; closedTerminals: number; stoppedServices: number } }
  | { ok: false; status: number; error: string };

/** How long stopped services get to end before removal gives up. */
const STOP_WAIT_MS = 10_000;
const STOP_POLL_MS = 250;

export async function removeProject(deps: RemoveProjectDeps, id: string, options: { closeRunning?: boolean } = {}): Promise<RemoveProjectResult> {
  const project = await deps.store.getProject(id);
  if (!project) return { ok: false, status: 404, error: 'No such project.' };
  const { tasks } = await deps.store.listTasks(id);
  const taskIds = new Set(tasks.map(task => task.id));
  const terminals = deps.terminals().filter(terminal => taskIds.has(terminal.taskId));
  const running = terminals.filter(terminal => terminal.status === 'running');
  const live = () => deps.services().filter(service => service.live && service.projectId === id);
  const services = live();
  if (!options.closeRunning) {
    if (running.length) return { ok: false, status: 409, error: `A terminal of ${project.name} is still open. Close it first.` };
    if (services.length) return { ok: false, status: 409, error: `A service or command of ${project.name} is still running. Stop it first.` };
  } else {
    for (const terminal of terminals) deps.closeTerminal(terminal.id);
    for (const service of services) deps.stopService(service.id);
    const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
    for (let waited = 0; live().length && waited < STOP_WAIT_MS; waited += STOP_POLL_MS) await sleep(STOP_POLL_MS);
    if (live().length) return { ok: false, status: 409, error: `A service of ${project.name} has not stopped yet. Try again in a moment.` };
  }
  const removed = await deps.store.removeProject(id);
  if (!removed.ok) return { ok: false, status: removed.error.code === 'not-found' ? 404 : 500, error: removed.error.message };
  const trds = await deps.forgetTrds(id);
  await deps.forgetApprovals(id);
  await deps.forgetGroups?.(id);
  return { ok: true, value: { project: removed.value, tasks: tasks.length, trds, closedTerminals: options.closeRunning ? terminals.length : 0, stoppedServices: options.closeRunning ? services.length : 0 } };
}
