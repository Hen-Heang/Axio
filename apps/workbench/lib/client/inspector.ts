import { INSPECTOR_TAB_KEY, setPreference } from '@/components/shell/preferences';
import { setDrawerOpen } from '@/lib/client/task-drawer';

/**
 * Opens the task details drawer on one of its tabs and moves focus to the tab, so a
 * card's action lands the person where they act. Below 1280 px the drawer opens as an
 * overlay; above, as the column it always is.
 */
export function openInspectorTab(tab: 'details' | 'context' | 'changes' | 'evidence' | 'handoff') {
  setPreference(INSPECTOR_TAB_KEY, tab);
  setDrawerOpen(true);
  // Let the tab render, then put focus on it.
  window.setTimeout(() => document.getElementById('task-panel')?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus(), 50);
}
