import type { KeyboardEvent } from 'react';

/*
 * Keeps Tab and Shift+Tab cycling inside a modal <dialog>. A native modal makes the page
 * behind it inert, but Tab from its last control still reaches the browser's own
 * controls; the WAI-ARIA modal pattern wraps to the first control instead.
 */
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function trapTab(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)]
    .filter(element => !element.hasAttribute('disabled') && !element.closest('[hidden]') && element.getClientRects().length > 0);
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
