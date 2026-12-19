'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Code2, Eye, FileDiff, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { CodeTargetHost } from '@/components/code-surface';

const showCode = () => openSide('code');
const LARGE = '(min-width: 1024px)';

/*
 * The Personal task workspace's right-hand panel: Preview, Code and Changes beside the
 * conversation, so the AI composer stays in view while the result is checked. A tab is
 * mounted the first time it is chosen and then only hidden, so switching between
 * Preview and Changes is instant and never reloads the running app or the diff. The
 * width is the person's, dragged or set with the arrow keys, and remembered per browser.
 */

export const SIDE_KEY = 'ax-workbench-side-panel';
export const SIDE_TAB_KEY = 'ax-workbench-side-tab';
export const SIDE_WIDTH_KEY = 'ax-workbench-side-width';
const OPEN_SIDE = 'ax-workbench:open-side';

export type SideTab = 'preview' | 'code' | 'changes';
const TABS: { id: SideTab; label: string; icon: typeof Eye }[] = [
  { id: 'preview', label: 'Preview', icon: Eye },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'changes', label: 'Changes', icon: FileDiff },
];
const MIN = 320;
const DEFAULT = 560;

function isTab(value: string | null): value is SideTab {
  return value === 'preview' || value === 'code' || value === 'changes';
}

/** Opens the panel on a tab, from anywhere on the task page. */
export function openSide(tab: SideTab): void {
  setPreference(SIDE_KEY, 'open');
  setPreference(SIDE_TAB_KEY, tab);
  window.dispatchEvent(new CustomEvent(OPEN_SIDE, { detail: tab }));
}

export function useSideOpen(): boolean {
  return usePreference(SIDE_KEY) !== 'closed';
}

/** Whether the window is wide enough for the right panel (1024 px). */
function useLarge(): boolean {
  return useSyncExternalStore(
    listener => { const query = window.matchMedia(LARGE); query.addEventListener('change', listener); return () => query.removeEventListener('change', listener); },
    () => window.matchMedia(LARGE).matches,
    () => false,
  );
}

export function SideToggle() {
  const open = useSideOpen();
  // Below 1024 px there is no panel to show or hide.
  const large = useLarge();
  if (!large) return null;
  const label = open ? 'Hide Preview, Code and Changes' : 'Show Preview, Code and Changes';
  const Icon = open ? PanelRightClose : PanelRightOpen;
  return (
    <button
      type="button"
      onClick={() => setPreference(SIDE_KEY, open ? 'closed' : 'open')}
      aria-expanded={open}
      aria-controls="side-panel"
      aria-label={label}
      title={label}
      className="inline-grid size-control-compact shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-surface-selected aria-expanded:text-foreground"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

export function SidePanel({ preview, code, changes }: { preview: ReactNode; code: ReactNode; changes: ReactNode }) {
  const open = useSideOpen();
  const stored = usePreference(SIDE_TAB_KEY);
  const tab: SideTab = isTab(stored) ? stored : 'preview';
  const [seen, setSeen] = useState<Set<SideTab>>(() => new Set([tab]));
  if (!seen.has(tab)) setSeen(new Set([...seen, tab]));
  const widthPreference = Number(usePreference(SIDE_WIDTH_KEY));
  const width = Number.isFinite(widthPreference) && widthPreference >= MIN ? widthPreference : DEFAULT;
  const panel = useRef<HTMLElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const wide = useLarge();

  // An openSide() from elsewhere also scrolls the panel into view on narrow layouts.
  useEffect(() => {
    const onOpen = () => window.requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' }));
    window.addEventListener(OPEN_SIDE, onOpen);
    return () => window.removeEventListener(OPEN_SIDE, onOpen);
  }, []);

  function choose(next: SideTab) {
    setPreference(SIDE_TAB_KEY, next);
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = TABS[(target + TABS.length) % TABS.length]!;
    choose(next.id);
    tabs.current[TABS.indexOf(next)]?.focus();
  }

  function clampWidth(value: number): number {
    const max = Math.max(MIN, Math.round(window.innerWidth * 0.7));
    return Math.min(max, Math.max(MIN, Math.round(value)));
  }

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    const move = (moveEvent: PointerEvent) => setPreference(SIDE_WIDTH_KEY, String(clampWidth(startWidth + (startX - moveEvent.clientX))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function onSeparatorKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 80 : 24;
    if (event.key === 'ArrowLeft') { event.preventDefault(); setPreference(SIDE_WIDTH_KEY, String(clampWidth(width + step))); }
    if (event.key === 'ArrowRight') { event.preventDefault(); setPreference(SIDE_WIDTH_KEY, String(clampWidth(width - step))); }
  }

  // The Code tab answers "Open in Code" and ?path=…&line=… links, even while it is hidden.
  // Below 1024 px the panel is not shown, so nothing in it is mounted: no second Stage and
  // commit beside the Changes view, no hidden preview frame, no reads.
  if (!open || !wide) return <CodeTargetHost onShow={showCode}>{null}</CodeTargetHost>;
  const content: Record<SideTab, ReactNode> = { preview, code, changes };
  return (
    <CodeTargetHost onShow={showCode}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Preview, Code and Changes"
        aria-valuenow={width}
        aria-valuemin={MIN}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={onSeparatorKey}
        className="hidden w-1.5 shrink-0 cursor-col-resize border-l bg-transparent outline-none hover:bg-muted focus-visible:bg-ring lg:block"
      />
      <section
        ref={panel}
        id="side-panel"
        aria-label="Preview, Code and Changes"
        style={{ ['--side-width' as string]: `${width}px` }}
        className="hidden min-h-0 min-w-0 flex-col lg:flex lg:w-[min(var(--side-width),45%)] lg:shrink-0"
      >
        <div role="tablist" aria-label="Result" className="flex h-11 shrink-0 items-center gap-0.5 border-b px-2">
          {TABS.map((item, index) => {
            const selected = item.id === tab;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                ref={element => { tabs.current[index] = element; }}
                type="button"
                role="tab"
                id={`side-tab-${item.id}`}
                aria-selected={selected}
                aria-controls={`side-${item.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(item.id)}
                onKeyDown={event => onTabKey(event, index)}
                className={cn(
                  'inline-flex h-control-compact items-center gap-1.5 rounded-md px-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  selected ? 'bg-surface-selected font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden />{item.label}
              </button>
            );
          })}
        </div>
        {TABS.map(item => (
          <div
            key={item.id}
            role="tabpanel"
            id={`side-${item.id}`}
            aria-labelledby={`side-tab-${item.id}`}
            hidden={item.id !== tab}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3"
          >
            {seen.has(item.id) ? content[item.id] : null}
          </div>
        ))}
      </section>
    </CodeTargetHost>
  );
}
