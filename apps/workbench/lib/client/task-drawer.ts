'use client';

import { useSyncExternalStore } from 'react';
import { CONTEXT_KEY, setPreference, usePreference } from '@/components/shell/preferences';

/*
 * The task details drawer: open or closed, shared by the header's toggle, the More menu
 * and the drawer itself. From 1280 px it is a column beside the conversation and the
 * choice is remembered (the pre-paint script applies it before the first paint). Below
 * that it is an overlay, closed whenever the page loads, so it never covers the
 * conversation by surprise.
 *
 * Also the one-shot request to open the task editor, which the More menu makes before
 * the Details panel exists to hear it.
 */

const WIDE = '(min-width: 1280px)';

let narrowOpen = false;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const subscribeNarrow = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function subscribeWide(listener: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** Whether the drawer is a column (wide) or an overlay. Assumes wide on the server. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);
}

export function setDrawerOpen(next: boolean): void {
  if (window.matchMedia(WIDE).matches) {
    setPreference(CONTEXT_KEY, next ? 'open' : 'closed');
    if (next) delete document.documentElement.dataset['context'];
    else document.documentElement.dataset['context'] = 'closed';
    return;
  }
  narrowOpen = next;
  emit();
}

export function useDrawer(): { open: boolean; wide: boolean } {
  const wide = useWide();
  const remembered = usePreference(CONTEXT_KEY) !== 'closed';
  const narrow = useSyncExternalStore(subscribeNarrow, () => narrowOpen, () => false);
  return { open: wide ? remembered : narrow, wide };
}

/** Raised when the task editor should open; the Details panel listens while mounted. */
export const EDIT_TASK_EVENT = 'axio:edit-task';
let editPending = false;

export function requestTaskEdit(): void {
  editPending = true;
  window.dispatchEvent(new Event(EDIT_TASK_EVENT));
}

/** True once after requestTaskEdit, for a Details panel that mounts after the request. */
export function takeTaskEditRequest(): boolean {
  const pending = editPending;
  editPending = false;
  return pending;
}

/** Opens the drawer if it is closed and closes it if open, at whatever width. */
export function toggleDrawer(): void {
  const open = window.matchMedia(WIDE).matches ? document.documentElement.dataset['context'] !== 'closed' : narrowOpen;
  setDrawerOpen(!open);
}

/*
 * Whether the task editor is open. While it is, the header offers no lifecycle move, so
 * a move and the form's own phase field can never overwrite each other.
 */
let editing = false;
const editListeners = new Set<() => void>();

export function setTaskEditing(next: boolean): void {
  if (editing === next) return;
  editing = next;
  for (const listener of editListeners) listener();
}

export function useTaskEditing(): boolean {
  return useSyncExternalStore(
    listener => { editListeners.add(listener); return () => editListeners.delete(listener); },
    () => editing,
    () => false,
  );
}
