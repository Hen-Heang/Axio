import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeAtomic } from './store';

/*
 * A task's plan, kept locally as revisions: what the assistant proposed and what the
 * person edited, newest last, and which revision the person approved. A revision is the
 * person's record of a plan, not evidence of anything; approving one does not by itself
 * move the task (the lifecycle move goes through the task route as before).
 */

export const MAX_PLAN_TEXT = 64 * 1024;
export const MAX_REVISIONS = 50;

export interface PlanRevision {
  n: number;
  at: string;
  source: 'assistant' | 'edited';
  sessionId: string | null;
  /** The session turn the text came from, for an assistant revision. */
  turn?: number;
  text: string;
}

export interface PlanRecord {
  schemaVersion: 1;
  taskId: string;
  revisions: PlanRevision[];
  approved: null | { revision: number; at: string };
}

export type PlanResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const TASK_ID = /^[a-z][a-z0-9_-]{0,63}$/;
const queues = new Map<string, Promise<unknown>>();

function file(home: string, taskId: string): string {
  return join(home, 'plans', `${taskId}.json`);
}

function valid(value: unknown, taskId: string): value is PlanRecord {
  const record = value as Partial<PlanRecord> | null;
  return Boolean(record && record.schemaVersion === 1 && record.taskId === taskId && Array.isArray(record.revisions)
    && record.revisions.every(item => item && typeof item.n === 'number' && typeof item.text === 'string' && typeof item.at === 'string'));
}

export async function readPlan(home: string, taskId: string): Promise<PlanRecord> {
  const empty: PlanRecord = { schemaVersion: 1, taskId, revisions: [], approved: null };
  if (!TASK_ID.test(taskId)) return empty;
  try {
    const parsed: unknown = JSON.parse(await readFile(file(home, taskId), 'utf8'));
    return valid(parsed, taskId) ? parsed : empty;
  } catch {
    return empty;
  }
}

function exclusive<T>(taskId: string, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(taskId) ?? Promise.resolve();
  const run = previous.then(work, work);
  queues.set(taskId, run.catch(() => undefined));
  return run;
}

function cleanText(value: unknown): PlanResult<string> {
  if (typeof value !== 'string') return { ok: false, status: 400, error: 'The plan must be text.' };
  const text = value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (!text) return { ok: false, status: 400, error: 'The plan is empty.' };
  if (Buffer.byteLength(text, 'utf8') > MAX_PLAN_TEXT) return { ok: false, status: 400, error: 'The plan is longer than 64 KB.' };
  return { ok: true, value: text };
}

/** Adds a revision unless it is the same text as the newest one. */
export function addRevision(
  home: string, taskId: string, input: { text: unknown; source: PlanRevision['source']; sessionId?: string | null; turn?: number }, now = new Date(),
): Promise<PlanResult<PlanRecord>> {
  if (!TASK_ID.test(taskId)) return Promise.resolve({ ok: false, status: 404, error: 'No such task.' });
  return exclusive(taskId, async () => {
    const text = cleanText(input.text);
    if (!text.ok) return text;
    const record = await readPlan(home, taskId);
    const last = record.revisions.at(-1);
    if (last && last.text === text.value) return { ok: true, value: record };
    // A reply is taken once: a later edit is not undone by reading the same reply again.
    if (input.turn !== undefined && record.revisions.some(item => item.sessionId === (input.sessionId ?? null) && item.turn === input.turn)) {
      return { ok: true, value: record };
    }
    const revision: PlanRevision = {
      n: (last?.n ?? 0) + 1, at: now.toISOString(), source: input.source, sessionId: input.sessionId ?? null,
      ...(input.turn !== undefined ? { turn: input.turn } : {}), text: text.value,
    };
    const next: PlanRecord = { ...record, revisions: [...record.revisions, revision].slice(-MAX_REVISIONS) };
    try {
      await mkdir(join(home, 'plans'), { recursive: true });
      await writeAtomic(file(home, taskId), next, MAX_PLAN_TEXT * (MAX_REVISIONS + 2));
    } catch {
      return { ok: false, status: 500, error: 'The plan could not be saved.' };
    }
    return { ok: true, value: next };
  });
}

/** Records which revision the person approved. */
export function approveRevision(home: string, taskId: string, revision: unknown, now = new Date()): Promise<PlanResult<PlanRecord>> {
  if (!TASK_ID.test(taskId)) return Promise.resolve({ ok: false, status: 404, error: 'No such task.' });
  return exclusive(taskId, async () => {
    const record = await readPlan(home, taskId);
    const found = record.revisions.find(item => item.n === revision);
    if (!found) return { ok: false, status: 409, error: 'That plan revision no longer exists. Reload and approve the newest one.' };
    const next: PlanRecord = { ...record, approved: { revision: found.n, at: now.toISOString() } };
    try {
      await writeAtomic(file(home, taskId), next, MAX_PLAN_TEXT * (MAX_REVISIONS + 2));
    } catch {
      return { ok: false, status: 500, error: 'The approval could not be saved.' };
    }
    return { ok: true, value: next };
  });
}

export function approvedText(record: PlanRecord): string | null {
  if (!record.approved) return null;
  return record.revisions.find(item => item.n === record.approved!.revision)?.text ?? null;
}

/**
 * The text of a session's newest completed turn: a manual session's pasted reply, or the
 * final reply a client session recorded. Read from Axio's own records only.
 */
export function replyFromOutput(output: string): string | null {
  let text: string | null = null;
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as { type?: unknown; result?: unknown; is_error?: unknown };
      if (event.type === 'result' && typeof event.result === 'string' && event.is_error !== true && event.result.trim()) text = event.result;
    } catch {
      // Not a JSON line: not part of the reply.
    }
  }
  return text;
}
