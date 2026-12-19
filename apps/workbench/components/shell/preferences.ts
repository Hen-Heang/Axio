import { useSyncExternalStore } from 'react';

/**
 * Per-browser display preferences. They are conveniences, never records: they live in
 * localStorage, every access tolerates storage being unavailable (then the choice
 * lasts for this page view only), and the page renders correctly without them.
 * Client components only; the server layout uses `pre-paint.ts`.
 */
export { CONTEXT_KEY, detailsOpen, INSPECTOR_TAB_KEY, INSPECTOR_WIDTH, INSPECTOR_WIDTH_KEY, SIDEBAR_KEY, THEME_KEY, TREE_KEY } from './pre-paint';

export type ThemePreference = 'system' | 'light' | 'dark';

const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    const stored = window.localStorage.getItem(key);
    if (stored !== null) return stored;
  } catch {
    // Storage blocked: fall back to this page view's memory.
  }
  return memory.get(key) ?? null;
}

/** The stored value now, outside React (event handlers). */
export function getPreference(key: string): string | null {
  return read(key);
}

export function setPreference(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kept in memory only.
  }
  for (const listener of listeners) listener();
}

/** Forgets a choice, so the default applies again. */
export function clearPreference(key: string): void {
  memory.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing stored.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The stored value, or null during server rendering and before anything is chosen. */
export function usePreference(key: string): string | null {
  return useSyncExternalStore(subscribe, () => read(key), () => null);
}
