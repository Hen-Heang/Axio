/*
 * The task workspace's three views: Code, Agent and Review. A view is a layout over
 * the same task, project and sessions; it is never a record. It lives in the `view`
 * query parameter so a link, reload or Back restores it, and every other parameter
 * (session, beside) is kept as it is. Pure, so the page, the switcher, the palette and
 * the unit tests share one definition.
 */

import { t } from './i18n';

export const WORKSPACE_VIEWS = ['code', 'agent', 'review'] as const;
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

/** Agent is the default: old links, a missing value and an invalid one all land there. */
export const DEFAULT_VIEW: WorkspaceView = 'agent';

export const VIEW_LABEL: Record<WorkspaceView, string> = {
  code: t('views.code.label'),
  agent: t('views.agent.label'),
  review: t('views.review.label'),
};

export const VIEW_DESCRIPTION: Record<WorkspaceView, string> = {
  code: t('views.code.description'),
  agent: t('views.agent.description'),
  review: t('views.review.description'),
};

/**
 * Alt+1, Alt+2 and Alt+3 (Option on a Mac) choose Code, Agent and Review, in the
 * switcher's order. Checked against the shortcuts this could shadow:
 * - The workbench binds no other Alt chord.
 * - Chrome and Edge use Ctrl+1–9 (Cmd on a Mac) for tabs, not Alt; Firefox on Linux
 *   uses Alt+1–9 for tabs, and the page takes the chord only while the task page has
 *   focus.
 * - Windows reports AltGr as Ctrl+Alt, which types characters on many layouts, so any
 *   chord with Ctrl, Shift or Meta is left alone.
 * - On a Mac, Option+digit types a character (¡ ™ £), so it is left to the text field
 *   when one has focus.
 * - Keys are matched by physical position (`Digit1`), not by the character produced,
 *   so a Korean or Khmer keyboard layout behaves the same, and nothing fires while an
 *   input method is composing.
 */
export const VIEW_SHORTCUT: Record<WorkspaceView, { code: string; label: string }> = {
  code: { code: 'Digit1', label: 'Alt+1' },
  agent: { code: 'Digit2', label: 'Alt+2' },
  review: { code: 'Digit3', label: 'Alt+3' },
};

export interface ShortcutKey {
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  repeat: boolean;
}

export function viewForShortcut(key: ShortcutKey, context: { mac: boolean; editing: boolean }): WorkspaceView | null {
  if (!key.altKey || key.ctrlKey || key.metaKey || key.shiftKey || key.isComposing || key.repeat) return null;
  if (context.mac && context.editing) return null;
  return WORKSPACE_VIEWS.find(view => VIEW_SHORTCUT[view].code === key.code) ?? null;
}

export function parseView(value: string | string[] | null | undefined): WorkspaceView {
  const text = Array.isArray(value) ? value[0] : value;
  return (WORKSPACE_VIEWS as readonly string[]).includes(text ?? '') ? text as WorkspaceView : DEFAULT_VIEW;
}

/**
 * The query string for `view` with every other parameter kept. The default view is
 * written out only when another one was in the URL, so an old link stays unchanged
 * until the person picks a view.
 */
export function viewSearch(search: string, view: WorkspaceView): string {
  const query = new URLSearchParams(search);
  if (view === DEFAULT_VIEW) query.delete('view');
  else query.set('view', view);
  const text = query.toString();
  return text ? `?${text}` : '';
}

/**
 * Keeps the current view when another part of the page rewrites the query (choosing a
 * session, opening one beside). Returns the new query string with `view` carried over.
 */
export function withView(search: string, next: URLSearchParams): string {
  const view = new URLSearchParams(search).get('view');
  if (view && parseView(view) !== DEFAULT_VIEW) next.set('view', view);
  const text = next.toString();
  return text ? `?${text}` : '';
}
