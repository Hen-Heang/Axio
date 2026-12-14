import { rename } from 'node:fs/promises';

/*
 * Moves a finished temporary file over its target. On Windows a rename onto a file
 * that another handle has open at that moment (a concurrent read of the same record,
 * an antivirus scan, the search indexer) fails with EPERM, EACCES or EBUSY even though
 * it would succeed a few milliseconds later. Those codes are retried briefly with a
 * growing delay, as graceful-fs does; any other error, and the last transient one,
 * is thrown unchanged so the caller still reports a real failure.
 */

const TRANSIENT = new Set(['EPERM', 'EACCES', 'EBUSY']);

export interface ReplaceOptions {
  /** Attempts in all, including the first. */
  attempts?: number;
  /** Delay before the second attempt; each later one waits one step longer. */
  stepMs?: number;
  /** For tests: the rename to use and how to wait. */
  rename?: (from: string, to: string) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
}

export function isTransientRenameError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && TRANSIENT.has(String((error as { code?: unknown }).code));
}

export async function replaceFile(from: string, to: string, options: ReplaceOptions = {}): Promise<void> {
  const attempts = options.attempts ?? 10;
  const step = options.stepMs ?? 15;
  const move = options.rename ?? rename;
  const wait = options.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  for (let attempt = 1; ; attempt += 1) {
    try {
      await move(from, to);
      return;
    } catch (error) {
      if (attempt >= attempts || !isTransientRenameError(error)) throw error;
      await wait(step * attempt);
    }
  }
}
