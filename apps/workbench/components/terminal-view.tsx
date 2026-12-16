import { useEffect, useRef, type CSSProperties } from 'react';
import '@xterm/xterm/css/xterm.css';
import { t } from '@/lib/i18n';
import { inputChunk } from '@/lib/terminal-input';
import { parseTerminalSettings, TERMINAL_SETTINGS_KEY, xtermOptions } from '@/lib/terminal-settings';
import { usePreference } from '@/components/shell/preferences';

/*
 * One task terminal, drawn by xterm.js. Its output comes from the panel, which holds the
 * task's one event stream (first what the terminal printed so far, so a reopened page
 * redraws it); keystrokes go back as small POSTs in order, and the size follows the
 * element. Unmounting only stops drawing: the shell keeps running on the server until
 * it is closed.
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

/** What the panel delivers to one terminal's screen. */
export interface TerminalSink {
  /** Everything printed so far, drawn on a clean screen (every (re)connection). */
  replay(data: string): void;
  output(data: string): void;
  /** The shell ended; `stopped` when the person stopped it rather than it exiting. */
  exit(code: number | null, stopped: boolean): void;
}
export type AttachTerminal = (id: string, sink: TerminalSink) => () => void;

/*
 * Font, size, spacing, cursor, colours and scrollback come from Settings → Terminal (see
 * lib/terminal-settings.ts). A change reaches every open terminal at once, in place: the
 * shell keeps running and its output stays.
 */

export interface TerminalViewProps {
  id: string;
  title: string;
  hidden: boolean;
  attach: AttachTerminal;
  /** Keys that belong to the page rather than the shell; the task page's by default. */
  appKey?: (event: KeyboardEvent) => boolean;
  /** Called when the screen takes focus, so a workspace can mark it active. */
  onFocus?: () => void;
  className?: string;
}

export function TerminalView({ id, title, hidden, attach, appKey = isAppKey, onFocus, className }: TerminalViewProps) {
  const element = useRef<HTMLDivElement>(null);
  const settings = parseTerminalSettings(usePreference(TERMINAL_SETTINGS_KEY));
  const options = xtermOptions(settings);
  const optionsKey = JSON.stringify(options);
  const optionsRef = useRef(options);
  const live = useRef<{ apply: (next: ReturnType<typeof xtermOptions>) => void } | null>(null);
  const attachRef = useRef(attach);
  const appKeyRef = useRef(appKey);
  useEffect(() => { attachRef.current = attach; appKeyRef.current = appKey; }, [attach, appKey]);

  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => undefined as void;

    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (disposed) return;
      const terminal = new Terminal({ ...optionsRef.current });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(host);
      terminal.attachCustomKeyEventHandler(event => !appKeyRef.current(event));

      // Keystrokes, in order, a few requests at most however fast they arrive.
      let pending = '';
      let sending = false;
      const flush = async () => {
        sending = true;
        while (pending && !disposed) {
          const chunk = inputChunk(pending);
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
      live.current = {
        apply(next) {
          Object.assign(terminal.options, next);
          fitNow();
        },
      };

      const detach = attachRef.current(id, {
        replay(data) {
          terminal.reset();
          replaying = true;
          terminal.write(data, () => { replaying = false; });
        },
        output(data) {
          terminal.write(data);
        },
        exit(code, stopped) {
          const line = stopped ? t('terminal.stoppedLine') : t('terminal.exitedLine', { code: code ?? '?' });
          terminal.write(`\r\n\x1b[2m${line}\x1b[0m\r\n`);
        },
      });

      cleanup = () => {
        live.current = null;
        window.clearTimeout(resizeTimer);
        observer.disconnect();
        detach();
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

  // A change in Settings reaches the open terminal in place.
  useEffect(() => {
    const next = JSON.parse(optionsKey) as ReturnType<typeof xtermOptions>;
    optionsRef.current = next;
    live.current?.apply(next);
  }, [optionsKey]);

  const padding: CSSProperties = { padding: settings.padding };

  return (
    <div
      role="group"
      aria-label={title}
      hidden={hidden}
      // Keys typed into the shell stay there: the page's own shortcuts (the palette's
      // Ctrl+K, the conversation's Ctrl+F) do not see them, except the app keys above.
      onKeyDown={event => { if (!appKey(event.nativeEvent)) event.stopPropagation(); }}
      onFocus={onFocus}
      style={padding}
      className={className ?? 'h-full min-h-0 min-w-0 overflow-hidden rounded-md border border-[var(--term-line)] bg-[var(--term-bg)]'}
    >
      <div ref={element} data-terminal={id} className="h-full w-full" />
    </div>
  );
}
