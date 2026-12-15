import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { t } from '@/lib/i18n';

/*
 * One task terminal, drawn by xterm.js. Output arrives over server-sent events (first
 * what the terminal printed so far, so a reopened page redraws it), keystrokes go back
 * as small POSTs in order, and the size follows the element. Unmounting only stops
 * watching: the shell keeps running on the server until it is closed.
 *
 * Keys typed here go to the shell, including Ctrl+K and Ctrl+F, except the app's own
 * Alt+1–3 (views) and Ctrl+` (show or hide the terminal panel).
 */

/** Keys that belong to Axio even while a terminal has focus. */
export function isAppKey(event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'>): boolean {
  const altDigit = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && /^Digit[1-3]$/.test(event.code);
  const toggle = event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.code === 'Backquote';
  return altDigit || toggle;
}

/** Characters per input request, well under the server's byte limit even for wide scripts. */
const INPUT_CHUNK = 4000;

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function TerminalView({ id, title, hidden, onExit }: { id: string; title: string; hidden: boolean; onExit: (code: number | null) => void }) {
  const element = useRef<HTMLDivElement>(null);
  const exitRef = useRef(onExit);
  useEffect(() => { exitRef.current = onExit; }, [onExit]);

  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => undefined as void;

    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (disposed) return;
      const dark = document.documentElement.classList.contains('dark');
      const terminal = new Terminal({
        fontFamily: cssVar('--font-mono', 'Consolas, monospace'),
        fontSize: 13,
        lineHeight: 1.15,
        cursorBlink: true,
        scrollback: 5000,
        theme: {
          background: cssVar('--background', dark ? '#0c0a09' : '#ffffff'),
          foreground: cssVar('--foreground', dark ? '#fafaf9' : '#1c1917'),
          cursor: cssVar('--foreground', dark ? '#fafaf9' : '#1c1917'),
          selectionBackground: dark ? '#44403c' : '#d6d3d1',
        },
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(host);
      terminal.attachCustomKeyEventHandler(event => !isAppKey(event));

      // Keystrokes, in order, a few requests at most however fast they arrive.
      let pending = '';
      let sending = false;
      const flush = async () => {
        sending = true;
        while (pending && !disposed) {
          const chunk = pending.slice(0, INPUT_CHUNK);
          pending = pending.slice(chunk.length);
          await fetch(`/api/terminals/${id}/input`, {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: chunk }),
          }).catch(() => undefined);
        }
        sending = false;
      };
      // While old output is redrawn, xterm answers any queries in it (cursor position,
      // device attributes) as if they were new; those answers would reach the shell as
      // typed text, so they are dropped until the redraw is done.
      let replaying = false;
      const typed = terminal.onData(data => {
        if (replaying) return;
        pending += data;
        if (!sending) void flush();
      });

      let resizeTimer = 0;
      const resized = terminal.onResize(({ cols, rows }) => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          void fetch(`/api/terminals/${id}/resize`, {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cols, rows }),
          }).catch(() => undefined);
        }, 100);
      });
      const fitNow = () => {
        // A hidden panel has no size; fitting it would shrink the shell to nothing.
        if (host.clientWidth > 0 && host.clientHeight > 0) fit.fit();
      };
      const observer = new ResizeObserver(fitNow);
      observer.observe(host);
      fitNow();

      const source = new EventSource(`/api/terminals/${id}/events`);
      // Each (re)connection starts with everything printed so far, drawn on a clean screen.
      source.addEventListener('replay', event => {
        terminal.reset();
        replaying = true;
        terminal.write(JSON.parse((event as MessageEvent<string>).data) as string, () => { replaying = false; });
      });
      source.addEventListener('output', event => terminal.write(JSON.parse((event as MessageEvent<string>).data) as string));
      source.addEventListener('exit', event => {
        const { exitCode } = JSON.parse((event as MessageEvent<string>).data) as { exitCode: number | null };
        terminal.write(`\r\n\x1b[2m${t('terminal.exitedLine', { code: exitCode ?? '?' })}\x1b[0m\r\n`);
        source.close();
        exitRef.current(exitCode);
      });
      source.addEventListener('gone', () => {
        terminal.write(`\r\n\x1b[2m${t('terminal.disconnected')}\x1b[0m\r\n`);
        source.close();
        exitRef.current(null);
      });

      cleanup = () => {
        window.clearTimeout(resizeTimer);
        observer.disconnect();
        source.close();
        typed.dispose();
        resized.dispose();
        terminal.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [id]);

  return (
    <div
      role="group"
      aria-label={title}
      hidden={hidden}
      // Keys typed into the shell stay there: the page's own shortcuts (the palette's
      // Ctrl+K, the conversation's Ctrl+F) do not see them, except the app keys above.
      onKeyDown={event => { if (!isAppKey(event.nativeEvent)) event.stopPropagation(); }}
      className="h-full min-h-0 min-w-0 overflow-hidden rounded-md border bg-background p-1.5"
    >
      <div ref={element} data-terminal={id} className="h-full w-full" />
    </div>
  );
}
