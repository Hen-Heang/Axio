import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import type { SessionState } from '@/lib/terminal-session';

/*
 * One vocabulary of status for everything Axio lists: AI sessions, tasks and terminals.
 * Pure, so the indicator, the pages and the unit tests share it.
 *
 * Each state is mapped only from a fact Axio records or observes:
 *
 * - an AI session's record status (running, idle, failed, cancelled), its provider, and
 *   whether a turn has completed;
 * - a task's status and lifecycle phase (human approval);
 * - a terminal's process state (running, exited, stopped, not reachable).
 *
 * A shell process that is running is shown as "Shell running", never as "Running": a live
 * process says nothing about whether an agent is working. Nothing here reads terminal
 * output, and no state says a task is complete: a finished response is only that.
 */

export type StatusKind =
  | 'idle'
  | 'starting'
  | 'running'
  | 'process'
  | 'waiting'
  | 'approval'
  | 'finished'
  | 'failed'
  | 'disconnected'
  | 'stopped'
  | 'unknown';

export interface Status {
  kind: StatusKind;
  /** Words for the state; the indicator never relies on colour or shape alone. */
  label: string;
}

/** The label each kind carries when nothing more specific is known. */
export const STATUS_LABEL: Record<StatusKind, string> = {
  idle: 'Idle',
  starting: 'Starting',
  running: 'Running',
  process: 'Shell running',
  waiting: 'Waiting for you',
  approval: 'Approval required',
  finished: 'Response ready',
  failed: 'Failed',
  disconnected: 'Disconnected',
  stopped: 'Stopped',
  unknown: 'Unknown',
};

export function status(kind: StatusKind, label: string = STATUS_LABEL[kind]): Status {
  return { kind, label };
}

/**
 * An AI session, from its record. A manual session's record says `running` while it waits
 * for the person to paste the reply: nothing is executing, so it is waiting. An idle
 * session with a completed turn has a response ready; one with none has not started.
 */
export function sessionStatus(session: Pick<SessionRecord, 'provider' | 'status'> & { turns: number | readonly unknown[] }): Status {
  const turns = typeof session.turns === 'number' ? session.turns : session.turns.length;
  switch (session.status) {
    case 'running':
      return session.provider === 'manual' ? status('waiting', 'Awaiting your reply') : status('running');
    case 'idle':
      return turns > 0 ? status('finished') : status('idle', 'Ready');
    case 'failed':
      return status('failed', 'Last turn failed');
    case 'cancelled':
      return status('stopped');
    default:
      return status('unknown');
  }
}

/** A task, from its status and phase. Only open and blocked tasks ask for anything. */
export function taskStatus(task: Pick<TaskRecord, 'status' | 'phase'>): Status {
  if (task.status === 'blocked') return status('waiting', 'Blocked');
  if (task.status === 'open' && task.phase === 'human-approval') return status('approval', 'Waiting for your review');
  if (task.status === 'done') return status('stopped', 'Done');
  if (task.status === 'abandoned') return status('stopped', 'Abandoned');
  return status('idle', 'Open');
}

/** A terminal, from what Axio observes of its process; its output is never read. */
export function terminalStatus(state: SessionState, facts?: { exitCode: number | null; stopped: boolean }): Status {
  switch (state) {
    case 'starting': return status('starting');
    case 'running': return status('process');
    case 'error': return status('failed', 'Could not start');
    case 'disconnected': return status('disconnected');
    case 'exited':
      if (facts?.stopped) return status('stopped');
      return status('stopped', typeof facts?.exitCode === 'number' ? `Exited · code ${facts.exitCode}` : 'Exited');
  }
}
