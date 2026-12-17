import { openDetails } from '@/components/workspace-views';
import { goToView } from '@/lib/client/workspace-view';

/**
 * Takes the person from a card in the conversation to where they act on it, and moves
 * focus there. Since V2.3 the old side panel's tabs live in the workspace: changes are
 * the Changes view; evidence (the checks and the verification) and the handoff are in
 * the Verify view; the task's context is in Details → Context.
 */
export function openInspectorTab(tab: 'context' | 'changes' | 'evidence' | 'handoff') {
  if (tab === 'context') {
    openDetails('context');
    return;
  }
  const view = tab === 'changes' ? 'changes' : 'verify';
  goToView(view);
  // Let the view render, then land on its section (Verify) or its tab (Changes).
  const heading = tab === 'handoff' ? 'task-handoff-heading' : tab === 'evidence' ? 'task-verification-heading' : null;
  let frames = 30;
  const land = () => {
    const section = heading ? document.getElementById(heading)?.closest('section') : null;
    if (section) {
      // A Personal task keeps handoff under Advanced: open it so the section can be shown.
      const folded = section.closest('details');
      if (folded && !folded.open) folded.open = true;
      section.scrollIntoView({ block: 'start', behavior: 'smooth' });
      const target = document.getElementById(heading!);
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
      return;
    }
    if (!heading) {
      document.getElementById(`workspace-view-tab-${view}`)?.focus();
      return;
    }
    if (frames-- > 0) window.requestAnimationFrame(land);
  };
  window.requestAnimationFrame(land);
}
