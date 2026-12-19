import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isIdentifier } from '@ax-harness/core';

/*
 * Which implementation session is being built in the Claude Code Terminal, so the
 * conversation names it "Claude Code Terminal" rather than "Manual", also after a
 * reload or a restart. One small file per task in the data home; it records only that a
 * build terminal was opened, and when — never what happened in it. Axio does not decide
 * that a build is finished: `finishedAt` is set only when the person says so.
 */

export interface BuildRecord {
  schemaVersion: 1;
  taskId: string;
  sessionId: string;
  openedAt: string;
  /** Each time the terminal was opened again (Retry). */
  opened: number;
  /** Set when the person marked the build done; never from terminal output. */
  finishedAt: string | null;
}

const file = (home: string, taskId: string) => join(home, 'builds', `${taskId}.json`);

export async function readBuild(home: string, taskId: string): Promise<BuildRecord | null> {
  if (!isIdentifier(taskId)) return null;
  try {
    const value = JSON.parse(await readFile(file(home, taskId), 'utf8')) as Partial<BuildRecord>;
    if (value.schemaVersion !== 1 || value.taskId !== taskId || !isIdentifier(value.sessionId) || typeof value.openedAt !== 'string') return null;
    return { schemaVersion: 1, taskId, sessionId: value.sessionId, openedAt: value.openedAt, opened: typeof value.opened === 'number' ? value.opened : 1, finishedAt: typeof value.finishedAt === 'string' ? value.finishedAt : null };
  } catch {
    return null;
  }
}

async function write(home: string, record: BuildRecord): Promise<void> {
  await mkdir(join(home, 'builds'), { recursive: true });
  const target = file(home, record.taskId);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, target);
}

/** The build terminal opened for this session: a new record, or one more opening of the same build. */
export async function recordBuildOpened(home: string, taskId: string, sessionId: string, now = new Date()): Promise<BuildRecord> {
  const existing = await readBuild(home, taskId);
  const record: BuildRecord = existing && existing.sessionId === sessionId
    ? { ...existing, opened: existing.opened + 1, finishedAt: null }
    : { schemaVersion: 1, taskId, sessionId, openedAt: now.toISOString(), opened: 1, finishedAt: null };
  await write(home, record);
  return record;
}

export async function recordBuildFinished(home: string, taskId: string, now = new Date()): Promise<BuildRecord | null> {
  const existing = await readBuild(home, taskId);
  if (!existing) return null;
  const record = { ...existing, finishedAt: now.toISOString() };
  await write(home, record);
  return record;
}
