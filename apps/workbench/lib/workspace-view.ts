/*
 * The task workspace's three views: Code, Agent and Review. A view is a layout over
 * the same task, project and sessions; it is never a record. It lives in the `view`
 * query parameter so a link, reload or Back restores it, and every other parameter
 * (session, beside) is kept as it is. Pure, so the page, the switcher, the palette and
 * the unit tests share one definition.
 */

export const WORKSPACE_VIEWS = ['code', 'agent', 'review'] as const;
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

/** Agent is the default: old links, a missing value and an invalid one all land there. */
export const DEFAULT_VIEW: WorkspaceView = 'agent';

export const VIEW_LABEL: Record<WorkspaceView, string> = {
  code: 'Code',
  agent: 'Agent',
  review: 'Review',
};

export const VIEW_DESCRIPTION: Record<WorkspaceView, string> = {
  code: 'Changed files and their recorded diffs, read-only',
  agent: 'Conversations, decisions and the composer',
  review: 'Changes, checks, acceptance and handoff',
};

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
