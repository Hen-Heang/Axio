'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { terminalHref } from '@/lib/terminal-session';

/*
 * Application shortcuts that work on every screen:
 *   Alt+N   New session: Home's composer, focused (its draft is kept).
 *   Ctrl+`  The terminals of the task or project being shown. On a task page the
 *           task's own terminal panel handles Ctrl+` (show or hide) instead.
 * Neither fires while a terminal has focus: keys typed there belong to the shell.
 * ⌘K / Ctrl+K (Search) and ⌘, / Ctrl+, (Settings) live with their dialogs.
 */

export const NEW_SESSION = 'axio:new-session';

function inTerminal(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.xterm, [data-terminal]') !== null;
}

/** Opens Home's composer, or focuses it when Home is already showing. */
export function newSession(navigate: (href: string) => void) {
  if (window.location.pathname === '/') window.dispatchEvent(new Event(NEW_SESSION));
  else navigate('/?new=1');
}

export function GlobalShortcuts() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || inTerminal(event.target)) return;
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'KeyN') {
        event.preventDefault();
        newSession(href => router.push(href));
        return;
      }
      if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.code === 'Backquote') {
        if (pathname.startsWith('/tasks/') || pathname === '/terminals') return;
        event.preventDefault();
        router.push(terminalHref(pathname));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router, pathname]);

  return null;
}
