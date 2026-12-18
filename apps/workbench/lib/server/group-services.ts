import { randomBytes } from 'node:crypto';
import type { GroupMemberView, GroupView } from '../group-types';
import type { Readiness } from '../readiness';
import { isLive, type ServiceInfo, type ServiceResult } from './services';
import { startOrder } from './groups';

/*
 * Starting and stopping a Personal project group's services together. Each member runs
 * its own approved command through the ServiceManager exactly as a click on its project
 * page would (approval, digest, root check, port check, no shell); this module only
 * decides the order and waits for readiness:
 *
 *   - start: dependencies first. A service starts once every dependency is ready; at
 *     most MAX_PARALLEL start at once. One that fails or is not ready in time stops its
 *     dependents from starting, and nothing already running is stopped because of it.
 *   - stop: dependents first (the reverse order), each waited for before the next.
 *   - one operation per group at a time; a running one is never restarted silently.
 *
 * Only services Axio started are ever stopped (the ServiceManager knows no other).
 */

export const MAX_PARALLEL = 2;
const STOP_WAIT_MS = 10_000;
const READY_MARGIN_MS = 5_000;

export type StepState = 'waiting' | 'starting' | 'ready' | 'already-running' | 'not-ready' | 'failed' | 'skipped' | 'not-configured' | 'stopping' | 'stopped' | 'not-running';

export interface GroupRunStep {
  projectId: string;
  name: string;
  state: StepState;
  message: string | null;
  serviceId: string | null;
}

export interface GroupRun {
  id: string;
  groupId: string;
  op: 'start' | 'stop' | 'restart';
  steps: GroupRunStep[];
  startedAt: string;
  finishedAt: string | null;
}

/** What the orchestrator needs of the ServiceManager (and what a test can stand in for). */
export interface ServiceControl {
  start(projectId: string, actionId: string, options: { readiness?: Readiness; readyTimeoutMs?: number }): Promise<ServiceResult<ServiceInfo>>;
  stop(id: string): ServiceResult<ServiceInfo>;
  get(id: string): ServiceInfo | undefined;
  list(): ServiceInfo[];
  waitStopped(id: string, timeoutMs: number): Promise<boolean>;
}

export type GroupRunResult = { ok: true; value: GroupRun } | { ok: false; status: number; error: string };

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms).unref?.());

export class GroupRunner {
  private readonly runs = new Map<string, GroupRun>();
  private readonly busy = new Set<string>();

  constructor(private readonly services: ServiceControl, private readonly options: { now?: () => Date; pollMs?: number } = {}) {}

  private now(): string {
    return (this.options.now ?? (() => new Date()))().toISOString();
  }

  /** The latest operation on a group, if any (kept in memory only). */
  latest(groupId: string): GroupRun | null {
    const run = this.runs.get(groupId);
    return run ? structuredClone(run) : null;
  }

  isBusy(groupId: string): boolean {
    return this.busy.has(groupId);
  }

  /** The live service of a member's configured command, if Axio is running one. */
  private live(member: GroupMemberView): ServiceInfo | undefined {
    const actionId = member.service?.actionId;
    return this.services.list().find(service => service.projectId === member.projectId && (actionId ? service.actionId === actionId : service.kind === 'run') && isLive(service.state));
  }

  /**
   * Starts the selected members (all configured ones by default) and, first, whatever they
   * depend on. Returns at once; `done` settles when the operation ends.
   */
  start(group: GroupView, selected?: readonly string[]): GroupRunResult & { done?: Promise<void> } {
    return this.begin(group, 'start', selected, run => this.runStart(group, run));
  }

  stop(group: GroupView, selected?: readonly string[]): GroupRunResult & { done?: Promise<void> } {
    return this.begin(group, 'stop', selected, run => this.runStop(group, run));
  }

  restart(group: GroupView, selected?: readonly string[]): GroupRunResult & { done?: Promise<void> } {
    return this.begin(group, 'restart', selected, async run => {
      await this.runStop(group, run);
      for (const step of run.steps) if (step.state === 'stopped' || step.state === 'not-running') step.state = 'waiting';
      await this.runStart(group, run);
    });
  }

  private begin(group: GroupView, op: GroupRun['op'], selected: readonly string[] | undefined, work: (run: GroupRun) => Promise<void>): GroupRunResult & { done?: Promise<void> } {
    if (group.archived) return { ok: false, status: 409, error: 'Restore the group first.' };
    if (this.busy.has(group.id)) return { ok: false, status: 409, error: 'This group is already starting or stopping. Wait for it to finish.' };
    const known = new Set(group.members.map(member => member.projectId));
    if (selected && (selected.length === 0 || selected.some(id => !known.has(id)))) return { ok: false, status: 400, error: 'Choose repositories of this group.' };
    const order = startOrder(group.members.map(member => ({ projectId: member.projectId, role: member.role, ...(member.service ? { service: member.service } : {}) })));
    if (!order) return { ok: false, status: 400, error: 'The group\'s dependencies form a cycle. Fix them first.' };

    const byId = new Map(group.members.map(member => [member.projectId, member]));
    let chosen: string[];
    if (op === 'stop') {
      // Stopping is exactly what was chosen: stopping the API leaves the frontend running.
      chosen = selected ? [...selected] : group.members.map(member => member.projectId);
    } else {
      const wanted = new Set(selected ?? group.members.filter(member => member.service?.actionId).map(member => member.projectId));
      // A service cannot start before what it depends on, so those come along.
      const add = (id: string) => {
        for (const dependency of byId.get(id)?.service?.dependsOn ?? []) if (!wanted.has(dependency)) { wanted.add(dependency); add(dependency); }
      };
      for (const id of [...wanted]) add(id);
      chosen = [...wanted];
    }
    const ordered = order.filter(id => chosen.includes(id));
    const steps = (op === 'stop' ? [...ordered].reverse() : ordered).map(projectId => ({
      projectId, name: byId.get(projectId)!.name, state: 'waiting' as StepState, message: null, serviceId: null,
    }));
    if (steps.length === 0) return { ok: false, status: 409, error: 'No repository of this group has a run command set. Choose one under Services.' };
    const run: GroupRun = { id: `grun-${randomBytes(6).toString('hex')}`, groupId: group.id, op, steps, startedAt: this.now(), finishedAt: null };
    this.runs.set(group.id, run);
    this.busy.add(group.id);
    const done = work(run).catch(error => {
      for (const step of run.steps) if (step.state === 'waiting' || step.state === 'starting' || step.state === 'stopping') {
        step.state = 'failed';
        step.message = `Stopped early: ${(error as Error).message}`;
      }
    }).finally(() => {
      run.finishedAt = this.now();
      this.busy.delete(group.id);
    });
    return { ok: true, value: structuredClone(run), done };
  }

  private async runStart(group: GroupView, run: GroupRun): Promise<void> {
    const byId = new Map(group.members.map(member => [member.projectId, member]));
    const step = (id: string) => run.steps.find(entry => entry.projectId === id);
    const settled = (state: StepState) => !['waiting', 'starting'].includes(state);
    const readyStates: StepState[] = ['ready', 'already-running'];
    const inFlight = new Set<Promise<void>>();

    const launch = async (entry: GroupRunStep): Promise<void> => {
      const member = byId.get(entry.projectId)!;
      const service = member.service;
      if (!service?.actionId) {
        entry.state = 'not-configured';
        entry.message = 'No run command is set for it in this group.';
        return;
      }
      const existing = this.live(member);
      let info: ServiceInfo;
      if (existing) {
        entry.serviceId = existing.id;
        if (existing.ready) {
          entry.state = 'already-running';
          entry.message = 'Already running; not started again.';
          return;
        }
        info = existing;
      } else {
        entry.state = 'starting';
        const started = await this.services.start(member.projectId, service.actionId, { readiness: service.readiness, readyTimeoutMs: service.timeoutSeconds * 1000 });
        if (!started.ok) {
          // Another start may have won a race: then it is the same service, not a failure.
          if (started.existing) {
            entry.serviceId = started.existing.id;
            info = started.existing;
          } else {
            entry.state = 'failed';
            entry.message = started.error;
            return;
          }
        } else {
          info = started.value;
          entry.serviceId = info.id;
        }
      }
      entry.state = 'starting';
      const deadline = Date.now() + service.timeoutSeconds * 1000 + READY_MARGIN_MS;
      for (;;) {
        const current = this.services.get(info.id);
        if (!current || !isLive(current.state) || current.state === 'stopping') {
          entry.state = 'failed';
          entry.message = current?.message ?? 'It ended before it was ready. Check its logs.';
          return;
        }
        if (current.ready) {
          entry.state = 'ready';
          entry.message = null;
          return;
        }
        if (Date.now() > deadline) {
          // Not stopped: the person may still want it. Its dependents do not start.
          entry.state = 'not-ready';
          entry.message = current.message ?? `Not ready within ${service.timeoutSeconds} s. It is still running; check its logs.`;
          return;
        }
        await sleep(this.options.pollMs ?? 250);
      }
    };

    for (;;) {
      let progressed = false;
      for (const entry of run.steps) {
        if (entry.state !== 'waiting') continue;
        const dependencies = (byId.get(entry.projectId)?.service?.dependsOn ?? []).filter(id => step(id));
        const blocked = dependencies.map(id => step(id)!).find(dependency => settled(dependency.state) && !readyStates.includes(dependency.state));
        if (blocked) {
          entry.state = 'skipped';
          entry.message = `Not started: ${blocked.name} is not ready.`;
          progressed = true;
          continue;
        }
        if (!dependencies.every(id => readyStates.includes(step(id)!.state))) continue;
        if (inFlight.size >= MAX_PARALLEL) continue;
        const task = launch(entry).finally(() => inFlight.delete(task));
        inFlight.add(task);
        progressed = true;
      }
      if (run.steps.every(entry => settled(entry.state)) && inFlight.size === 0) return;
      if (!progressed) {
        if (inFlight.size === 0) {
          // Nothing can start and nothing is running: what is left waits on what never ran.
          for (const entry of run.steps) if (entry.state === 'waiting') { entry.state = 'skipped'; entry.message = 'Not started: a dependency did not start.'; }
          return;
        }
        await Promise.race(inFlight);
      }
    }
  }

  private async runStop(group: GroupView, run: GroupRun): Promise<void> {
    const byId = new Map(group.members.map(member => [member.projectId, member]));
    for (const entry of run.steps) {
      const member = byId.get(entry.projectId)!;
      const live = this.services.list().filter(service => service.projectId === member.projectId && service.service && isLive(service.state));
      if (live.length === 0) {
        entry.state = 'not-running';
        entry.message = null;
        continue;
      }
      entry.state = 'stopping';
      for (const service of live) {
        entry.serviceId = service.id;
        this.services.stop(service.id);
      }
      const ended = await Promise.all(live.map(service => this.services.waitStopped(service.id, STOP_WAIT_MS)));
      entry.state = ended.every(Boolean) ? 'stopped' : 'failed';
      entry.message = ended.every(Boolean) ? null : 'It did not stop in time. Check Running.';
    }
  }
}
