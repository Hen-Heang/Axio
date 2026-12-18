import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import '@xterm/xterm/css/xterm.css';
import { t } from '@/lib/i18n';
import { inputChunk } from '@/lib/terminal-input';
import { findInLines, firstFrom, stepMatch, type TerminalMatch } from '@/lib/terminal-search';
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

/**
 * Display-only commands for one open terminal, from a menu: find in its output, or clear
 * what this view shows. Neither sends anything to the shell; the output Axio keeps for
 * redrawing is unchanged, so a reopened view shows it again.
 */
export const TERMINAL_COMMAND = 'axio-terminal-command';
export function terminalCommand(id: string, command: 'find' | 'clear'): void {
  window.dispatchEvent(new CustomEvent(TERMINAL_COMMAND, { detail: { id, command } }));
}

/** Ctrl+Shift+F (⌘⇧F) opens Find in the focused terminal instead of reaching the shell. */
function isFindKey(event: KeyboardEvent): boolean {
  return event.type === 'keydown' && event.shiftKey && !event.altKey && (event.ctrlKey || event.metaKey) && event.code === 'KeyF';
}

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
  const live = useRef<{
    apply: (next: ReturnType<typeof xtermOptions>) => void;
    lines: () => { lines: string[]; top: number };
    show: (match: TerminalMatch | null) => void;
    clear: () => void;
    focus: () => void;
  } | null>(null);
  const [finding, setFinding] = useState(false);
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
      terminal.attachCustomKeyEventHandler(event => {
        if (isFindKey(event)) { setFinding(true); return false; }
        return !appKeyRef.current(event);
      });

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
        lines() {
          const buffer = terminal.buffer.active;
          const lines: string[] = [];
          for (let row = 0; row < buffer.length; row += 1) lines.push(buffer.getLine(row)?.translateToString(true) ?? '');
          return { lines, top: buffer.viewportY };
        },
        show(match) {
          if (!match) { terminal.clearSelection(); return; }
          terminal.select(match.col, match.row, match.length);
          terminal.scrollToLine(Math.max(0, match.row - Math.floor(terminal.rows / 2)));
        },
        clear() { terminal.clear(); },
        focus() { terminal.focus(); },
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

  // Find and Clear from a menu reach only the terminal they name.
  useEffect(() => {
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; command: 'find' | 'clear' }>).detail;
      if (detail?.id !== id) return;
      if (detail.command === 'find') setFinding(true);
      else live.current?.clear();
    };
    window.addEventListener(TERMINAL_COMMAND, onCommand);
    return () => window.removeEventListener(TERMINAL_COMMAND, onCommand);
  }, [id]);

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
      className={`relative ${className ?? 'h-full min-h-0 min-w-0 overflow-hidden rounded-md border border-[var(--term-line)] bg-[var(--term-bg)]'}`}
    >
      <div ref={element} data-terminal={id} className="h-full w-full" />
      {finding ? <FindBar title={title} search={() => live.current?.lines() ?? { lines: [], top: 0 }} show={match => live.current?.show(match)} onClose={() => { setFinding(false); live.current?.show(null); live.current?.focus(); }} /> : null}
    </div>
  );
}

/** Find in this terminal's output: Enter for the next match, Shift+Enter the previous, Escape closes. */
function FindBar({ title, search, show, onClose }: {
  title: string;
  search: () => { lines: string[]; top: number };
  show: (match: TerminalMatch | null) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ matches: TerminalMatch[]; index: number }>({ matches: [], index: -1 });

  function run(next: string) {
    setQuery(next);
    const { lines, top } = search();
    const matches = findInLines(lines, next);
    const index = firstFrom(matches, top);
    setResult({ matches, index });
    show(matches[index] ?? null);
  }
  function step(direction: 1 | -1) {
    // Output keeps arriving: search again so the matches are current.
    const { lines } = search();
    const matches = findInLines(lines, query);
    const index = stepMatch(matches.length, Math.min(result.index, matches.length - 1), direction);
    setResult({ matches, index });
    show(matches[index] ?? null);
  }

  const count = result.matches.length;
  return (
    <div role="search" aria-label={`Find in ${title}`} className="absolute top-2 right-3 z-10 flex items-center gap-1 rounded-md border border-[var(--term-line-strong)] bg-[var(--term-head)] p-1 text-xs text-[var(--term-fg)] shadow-lg">
      <input
        autoFocus
        type="search"
        aria-label="Find in terminal output"
        placeholder="Find"
        value={query}
        onChange={event => run(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
          if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        }}
        className="h-7 w-44 rounded border border-[var(--term-line)] bg-[var(--term-bg)] px-2 text-[var(--term-fg)] outline-none placeholder:text-[var(--term-muted)] focus-visible:border-[var(--term-accent)]"
      />
      <span role="status" className="min-w-14 px-1 text-center text-[var(--term-muted)] tabular-nums">{query ? (count ? `${result.index + 1} of ${count}` : 'No results') : ''}</span>
      <button type="button" aria-label="Previous match" disabled={!count} onClick={() => step(-1)} className="grid size-7 place-items-center rounded outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[var(--term-accent)] disabled:opacity-40"><ChevronUp className="size-4" aria-hidden /></button>
      <button type="button" aria-label="Next match" disabled={!count} onClick={() => step(1)} className="grid size-7 place-items-center rounded outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[var(--term-accent)] disabled:opacity-40"><ChevronDown className="size-4" aria-hidden /></button>
      <button type="button" aria-label="Close find" onClick={onClose} className="grid size-7 place-items-center rounded outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[var(--term-accent)]"><X className="size-4" aria-hidden /></button>
    </div>
  );
}
