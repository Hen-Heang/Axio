/*
 * The task workspace's four views: Agent, Changes, Verify and Terminal. A view is a layout over
 * the same task, project and sessions; it is never a record. It lives in the `view`
 * query parameter so a link, reload or Back restores it, and every other parameter
 * (session, beside) is kept as it is. Pure, so the page, the switcher, the palette and
 * the unit tests share one definition.
 */

import { t } from './i18n';

// The order of the switcher: the conversation, then its result (changes, checks), then the shell.
export const WORKSPACE_VIEWS = ['agent', 'changes', 'verify', 'terminal'] as const;
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

/** Agent is the default: old links, a missing value and an invalid one all land there. */
export const DEFAULT_VIEW: WorkspaceView = 'agent';

export const VIEW_LABEL: Record<WorkspaceView, string> = {
  agent: t('views.agent.label'),
  terminal: t('views.terminal.label'),
  changes: t('views.changes.label'),
  verify: t('views.verify.label'),
};

export const VIEW_DESCRIPTION: Record<WorkspaceView, string> = {
  agent: t('views.agent.description'),
  terminal: t('views.terminal.description'),
  changes: t('views.changes.description'),
  verify: t('views.verify.description'),
};

/**
 * A Personal task names the Verify view "Tests" (Milestone D). Only the label changes:
 * the id, `?view=verify`, the shortcut and every stored link stay the same.
 */
export function viewLabel(view: WorkspaceView, personal = false): string {
  return personal && view === 'verify' ? t('views.tests.label') : VIEW_LABEL[view];
}

export function viewDescription(view: WorkspaceView, personal = false): string {
  return personal && view === 'verify' ? t('views.tests.description') : VIEW_DESCRIPTION[view];
}

/** Views renamed in V2.3: an old link still opens the view that took its place. */
const RENAMED: Record<string, WorkspaceView> = { code: 'changes', review: 'verify' };

/**
 * Alt+1 to Alt+4 (Option on a Mac) choose Agent, Terminal, Changes and Verify. Each view
 * keeps the key it had before the switcher was reordered (V2.8), so muscle memory and
 * documented shortcuts still hold; every tab shows its key in its tooltip. Checked against the shortcuts this could shadow:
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
  agent: { code: 'Digit1', label: 'Alt+1' },
  terminal: { code: 'Digit2', label: 'Alt+2' },
  changes: { code: 'Digit3', label: 'Alt+3' },
  verify: { code: 'Digit4', label: 'Alt+4' },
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
  if (text && Object.hasOwn(RENAMED, text)) return RENAMED[text]!;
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
  if (view && parseView(view) !== DEFAULT_VIEW) next.set('view', parseView(view));
  const text = next.toString();
  return text ? `?${text}` : '';
}
