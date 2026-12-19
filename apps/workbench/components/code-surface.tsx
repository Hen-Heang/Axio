'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '@/lib/i18n';

type Part = 'changes' | 'files';

/** A file the Files part should open, and optionally a line to show. */
export interface CodeTarget { path: string; line: number | null; nonce: number }

const CodeTargetContext = createContext<CodeTarget | null>(null);

/** The file another part of the page asked the Code view to open, if any. */
export function useCodeTarget(): CodeTarget | null {
  return useContext(CodeTargetContext);
}

const OPEN_IN_CODE = 'axio:open-in-code';

/** Asks the Code view on this page to show `path` in Files, at `line` when given. */
export function openInCode(path: string, line: number | null = null): void {
  window.dispatchEvent(new CustomEvent(OPEN_IN_CODE, { detail: { path, line } }));
}

// Whether a Code view is on this page, so a diff elsewhere offers "Open in Code" only then.
let mounted = 0;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useCodeSurfaceAvailable(): boolean {
  return useSyncExternalStore(subscribe, () => mounted > 0, () => false);
}

/** `?path=src/App.java&line=12`, or `#L12` for the line, names a file to open on load. */
function targetFromLocation(): { path: string; line: number | null } | null {
  const url = new URL(window.location.href);
  const path = url.searchParams.get('path');
  if (!path || path.length > 512) return null;
  const fromHash = /^#L(\d+)$/.exec(url.hash)?.[1];
  const raw = url.searchParams.get('line') ?? fromHash ?? null;
  const line = raw && /^\d{1,7}$/.test(raw) ? Number(raw) : null;
  return { path, line: line && line > 0 ? line : null };
}

/**
 * The Code view's main surface: the task's changes, or the project's files. Files is
 * mounted the first time it is chosen, so its list is read only when wanted, and then
 * stays mounted (hidden) so a selected file survives switching back and forth. A diff
 * can ask for a file with `openInCode`; a `?path=…&line=…` address opens one on arrival.
 */
export function CodeSurface({ changes, files }: { changes: ReactNode; files: ReactNode }) {
  const [part, setPart] = useState<Part>('changes');
  const [filesSeen, setFilesSeen] = useState(false);
  const [target, setTarget] = useState<CodeTarget | null>(null);
  const nonce = useRef(0);
  const root = useRef<HTMLDivElement>(null);

  const choose = (next: Part) => {
    setPart(next);
    if (next === 'files') {
      setFilesSeen(true);
      return;
    }
    // The file named in the address belongs to Files; Changes does not keep it.
    const url = new URL(window.location.href);
    if (url.searchParams.has('path') || url.searchParams.has('line')) {
      url.searchParams.delete('path');
      url.searchParams.delete('line');
      window.history.replaceState(window.history.state, '', url);
    }
  };

  useEffect(() => {
    mounted += 1;
    listeners.forEach(listener => listener());
    const show = (wanted: { path: string; line: number | null }, scroll: boolean) => {
      nonce.current += 1;
      setTarget({ ...wanted, nonce: nonce.current });
      setPart('files');
      setFilesSeen(true);
      if (scroll) root.current?.scrollIntoView({ block: 'start' });
    };
    const initial = targetFromLocation();
    if (initial) show(initial, false);
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: unknown; line?: unknown }>).detail;
      if (typeof detail?.path !== 'string' || detail.path === '') return;
      show({ path: detail.path, line: typeof detail.line === 'number' && detail.line > 0 ? Math.floor(detail.line) : null }, true);
    };
    window.addEventListener(OPEN_IN_CODE, onOpen);
    return () => {
      mounted -= 1;
      listeners.forEach(listener => listener());
      window.removeEventListener(OPEN_IN_CODE, onOpen);
    };
  }, []);

  return (
    <div ref={root} className="grid min-w-0 scroll-mt-4 gap-4">
      <div role="group" aria-label={t('codeSurface.label')} className="inline-flex w-fit rounded-md border p-0.5">
        {(['changes', 'files'] as const).map(value => (
          <button
            key={value}
            type="button"
            aria-pressed={part === value}
            onClick={() => choose(value)}
            className="min-h-8 rounded px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium"
          >
            {t(`codeSurface.${value}`)}
          </button>
        ))}
      </div>
      <div hidden={part !== 'changes'} className="min-w-0">{changes}</div>
      {filesSeen ? (
        <CodeTargetContext.Provider value={target}>
          <div hidden={part !== 'files'} className="min-w-0">{files}</div>
        </CodeTargetContext.Provider>
      ) : null}
    </div>
  );
}

/**
 * The unified Personal workspace's Code tab: the same file target as the Code view, for the
 * project files in the right panel. A diff's "Open in Code" or a `?path=…&line=…` address
 * opens the file there (`onShow` brings the Code tab forward). Mounted with the panel, so
 * a request made before the Code tab was first shown is kept until its files mount.
 */
export function CodeTargetHost({ onShow, children }: { onShow: () => void; children: ReactNode }) {
  const [target, setTarget] = useState<CodeTarget | null>(null);
  const nonce = useRef(0);
  const show = useRef(onShow);
  useEffect(() => { show.current = onShow; }, [onShow]);

  useEffect(() => {
    // Only where the right panel is shown (from 1024 px); below, the Code view does this.
    const wide = () => window.matchMedia('(min-width: 1024px)').matches;
    if (!wide()) return;
    mounted += 1;
    listeners.forEach(listener => listener());
    const open = (wanted: { path: string; line: number | null }) => {
      nonce.current += 1;
      setTarget({ ...wanted, nonce: nonce.current });
      show.current();
    };
    const initial = targetFromLocation();
    if (initial) open(initial);
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: unknown; line?: unknown }>).detail;
      if (typeof detail?.path !== 'string' || detail.path === '') return;
      open({ path: detail.path, line: typeof detail.line === 'number' && detail.line > 0 ? Math.floor(detail.line) : null });
    };
    window.addEventListener(OPEN_IN_CODE, onOpen);
    return () => {
      mounted -= 1;
      listeners.forEach(listener => listener());
      window.removeEventListener(OPEN_IN_CODE, onOpen);
    };
  }, []);

  return <CodeTargetContext.Provider value={target}>{children}</CodeTargetContext.Provider>;
}
