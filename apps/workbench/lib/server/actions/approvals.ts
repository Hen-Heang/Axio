import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isIdentifier } from '@ax-harness/core';
import { readBounded, writeAtomic } from '../store';

/*
 * The person's approvals of project actions, one small file per project in the data
 * home (never in the repository). An approval names the action and the digest of what
 * it depended on when it was approved; a different digest means "review again".
 */

export const MIN_PORT = 1024;
export const MAX_PORT = 65535;

export interface ActionApproval {
  digest: string;
  approvedAt: string;
  /** The port the person expects the service on, used for the conflict check and PORT. */
  port: number | null;
}

export interface ProjectApprovals {
  schemaVersion: 1;
  approved: Record<string, ActionApproval>;
}

const EMPTY: ProjectApprovals = { schemaVersion: 1, approved: {} };
const ACTION_ID = /^(node|gradle|maven):[A-Za-z0-9:_.-]{1,64}$/;

export const isActionId = (value: unknown): value is string => typeof value === 'string' && ACTION_ID.test(value);

export function validPort(value: unknown): number | null | 'invalid' {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number >= MIN_PORT && number <= MAX_PORT ? number : 'invalid';
}

function parse(value: unknown): ProjectApprovals | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { schemaVersion?: unknown; approved?: unknown };
  if (record.schemaVersion !== 1 || !record.approved || typeof record.approved !== 'object') return null;
  const approved: Record<string, ActionApproval> = {};
  for (const [id, entry] of Object.entries(record.approved as Record<string, unknown>)) {
    const item = entry as Partial<ActionApproval> | null;
    if (!isActionId(id) || !item || typeof item.digest !== 'string' || !/^[0-9a-f]{64}$/.test(item.digest) || typeof item.approvedAt !== 'string') continue;
    const port = validPort(item.port);
    approved[id] = { digest: item.digest, approvedAt: item.approvedAt, port: port === 'invalid' ? null : port };
  }
  return { schemaVersion: 1, approved };
}

export class ApprovalStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly home: string, private readonly now: () => Date = () => new Date()) {}

  private file(projectId: string): string {
    return join(this.home, 'actions', `${projectId}.json`);
  }

  async get(projectId: string): Promise<ProjectApprovals> {
    if (!isIdentifier(projectId)) return EMPTY;
    const read = await readBounded(this.file(projectId), 64 * 1024);
    if (!read.ok) return EMPTY;
    try {
      return parse(JSON.parse(read.text)) ?? EMPTY;
    } catch {
      return EMPTY;
    }
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async approve(projectId: string, actionId: string, digest: string, port: number | null): Promise<ActionApproval> {
    if (!isIdentifier(projectId) || !isActionId(actionId) || !/^[0-9a-f]{64}$/.test(digest)) throw new Error('Invalid approval.');
    return this.exclusive(async () => {
      const current = await this.get(projectId);
      const approval: ActionApproval = { digest, approvedAt: this.now().toISOString(), port };
      const next: ProjectApprovals = { schemaVersion: 1, approved: { ...current.approved, [actionId]: approval } };
      await mkdir(join(this.home, 'actions'), { recursive: true });
      await writeAtomic(this.file(projectId), next, 64 * 1024);
      return approval;
    });
  }

  /** Drops every approval of a project that was removed from Axio. */
  async forget(projectId: string): Promise<void> {
    if (!isIdentifier(projectId)) return;
    await this.exclusive(() => rm(this.file(projectId), { force: true }));
  }

  async revoke(projectId: string, actionId: string): Promise<void> {
    if (!isIdentifier(projectId) || !isActionId(actionId)) return;
    await this.exclusive(async () => {
      const current = await this.get(projectId);
      if (!(actionId in current.approved)) return;
      const approved = { ...current.approved };
      delete approved[actionId];
      await mkdir(join(this.home, 'actions'), { recursive: true });
      await writeAtomic(this.file(projectId), { schemaVersion: 1, approved }, 64 * 1024);
    });
  }
}

export type ApprovalState = 'approved' | 'changed' | 'new';

export function approvalState(approval: ActionApproval | undefined, digest: string): ApprovalState {
  if (!approval) return 'new';
  return approval.digest === digest ? 'approved' : 'changed';
}
