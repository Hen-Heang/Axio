import { viewSearch, type WorkspaceView } from '@/lib/workspace-view';

/**
 * Switches the task workspace's view in place. It writes the URL with the History API,
 * which Next.js keeps in step with useSearchParams, so the page is not fetched again,
 * nothing is re-rendered on the server, and no session, stream or draft is touched.
 * Back and Forward move between views the same way.
 */
export function goToView(view: WorkspaceView): void {
  const { pathname, search, hash } = window.location;
  const next = viewSearch(search, view);
  if (next === search) return;
  window.history.pushState(null, '', `${pathname}${next}${hash}`);
}

/** The same, replacing the history entry: an old link mapped to its new place adds no step to Back. */
export function replaceView(view: WorkspaceView): void {
  const { pathname, search, hash } = window.location;
  const next = viewSearch(search, view);
  if (next === search) return;
  window.history.replaceState(null, '', `${pathname}${next}${hash}`);
}
