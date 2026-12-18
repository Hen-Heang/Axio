import { gitClient, type GitClient } from '@ax-harness/core';

/*
 * Git reads for display only (the task page, its Changes and Review, a TRD's repository
 * line). Opening a task reads the same repository state several times within a second:
 * the page, then its Changes and Review requests. On Windows each git start costs tens of
 * milliseconds, so identical read queries for one folder share one run while it is in
 * flight and reuse its answer for a moment.
 *
 * Only the read queries listed below are shared. Everything that records evidence (a
 * session's baseline, a quality run's before and after) uses its own fresh client.
 */

const SHARED_OPS = new Set(['toplevel', 'head', 'current-branch', 'remotes', 'remote-url', 'remote-mirror', 'remote-head', 'status', 'status-branch', 'git-dir']);
/** How long a finished answer is reused. Short: it only spans one page and its requests. */
export const DISPLAY_TTL_MS = 1500;
const MAX_ENTRIES = 200;

type Answer = ReturnType<GitClient['run']>;
// One cache for the whole server: Next bundles this module into each route separately, so
// a module-level Map would give the page and the API routes their own copies, and
// forgetting a folder from one would not reach the other.
const shared = globalThis as typeof globalThis & { __axDisplayGitReads?: Map<string, { at: number; answer: Answer }> };
shared.__axDisplayGitReads ??= new Map();
const entries = shared.__axDisplayGitReads;

export function displayGitClient(root: string, options: { timeoutSeconds?: number; now?: () => number; base?: GitClient } = {}): GitClient {
  const base = options.base ?? gitClient(root, { timeoutSeconds: options.timeoutSeconds ?? 10 });
  const now = options.now ?? Date.now;
  return {
    root: base.root,
    run(operation, runOptions) {
      if (!SHARED_OPS.has(operation.op) || runOptions?.stdin !== undefined) return base.run(operation, runOptions);
      const key = `${root}\u0000${JSON.stringify(operation)}\u0000${runOptions?.maxOutputBytes ?? ''}`;
      const cached = entries.get(key);
      if (cached && now() - cached.at < DISPLAY_TTL_MS) return cached.answer;
      const answer = base.run(operation, runOptions);
      entries.set(key, { at: now(), answer });
      // A failed start is not remembered.
      answer.catch(() => entries.delete(key));
      if (entries.size > MAX_ENTRIES) {
        for (const [entryKey, entry] of entries) if (now() - entry.at >= DISPLAY_TTL_MS) entries.delete(entryKey);
      }
      return answer;
    },
  };
}

/**
 * Forgets the shared answers for one folder: called when Axio knows the folder changed (a
 * command it ran ended, a quality run finished), so the next page render reads Git again
 * instead of reusing an answer from just before the change.
 */
export function forgetDisplayGitReads(root: string): void {
  const prefix = `${root}\u0000`;
  for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key);
}

/** Forgets every shared answer (tests). */
export function clearDisplayGitReads(): void {
  entries.clear();
}
