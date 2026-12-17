import type { WorkbenchProject } from '@ax-harness/core';
import type { WorkbenchStore } from './store';

/*
 * "Remove from Axio": takes a registered project off Axio's lists, by the person's
 * decision of 2026-12-18. Only Axio's own records change. The folder on disk is never
 * read, moved or deleted. The project's tasks and sessions are kept (they show without a
 * project); TRDs connected to it go back to "Needs repository"; its action approvals are
 * dropped. It is refused while one of its terminals or services is still running, so
 * nothing Axio started is left without a project.
 */

export interface RemoveProjectDeps {
  store: WorkbenchStore;
  /** Every terminal: its task and whether it still runs. */
  terminals: () => { taskId: string; status: 'running' | 'exited' }[];
  /** Every service or command Axio started: its project and whether it is still live. */
  services: () => { projectId: string; live: boolean }[];
  /** Disconnects the TRDs connected to the project; returns how many. */
  forgetTrds: (projectId: string) => Promise<number>;
  /** Drops the project's action approvals. */
  forgetApprovals: (projectId: string) => Promise<void>;
}

export type RemoveProjectResult =
  | { ok: true; value: { project: WorkbenchProject; tasks: number; trds: number } }
  | { ok: false; status: number; error: string };

export async function removeProject(deps: RemoveProjectDeps, id: string): Promise<RemoveProjectResult> {
  const project = await deps.store.getProject(id);
  if (!project) return { ok: false, status: 404, error: 'No such project.' };
  const { tasks } = await deps.store.listTasks(id);
  const taskIds = new Set(tasks.map(task => task.id));
  if (deps.terminals().some(terminal => terminal.status === 'running' && taskIds.has(terminal.taskId))) {
    return { ok: false, status: 409, error: `A terminal of ${project.name} is still open. Close it first.` };
  }
  if (deps.services().some(service => service.live && service.projectId === id)) {
    return { ok: false, status: 409, error: `A service or command of ${project.name} is still running. Stop it first.` };
  }
  const removed = await deps.store.removeProject(id);
  if (!removed.ok) return { ok: false, status: removed.error.code === 'not-found' ? 404 : 500, error: removed.error.message };
  const trds = await deps.forgetTrds(id);
  await deps.forgetApprovals(id);
  return { ok: true, value: { project: removed.value, tasks: tasks.length, trds } };
}
