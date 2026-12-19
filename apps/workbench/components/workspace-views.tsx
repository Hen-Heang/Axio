'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronDown, ClipboardCheck, FileDiff, MessagesSquare, PanelBottom, PanelRight, SquareTerminal } from 'lucide-react';
import { openSide } from '@/components/side-panel';
import { cn } from '@ax-harness/reference/lib/utils';
import { CONTEXT_KEY, detailsOpen, getPreference, INSPECTOR_TAB_KEY, setPreference, usePreference } from '@/components/shell/preferences';
import { useMode } from '@/components/shell/mode-switch';
import { TaskInspector, type InspectorPanel } from '@/components/task-inspector';
import { goToView, replaceView } from '@/lib/client/workspace-view';
import { t } from '@/lib/i18n';
import { parseView, VIEW_SHORTCUT, viewDescription, viewForShortcut, viewLabel, WORKSPACE_VIEWS, type WorkspaceView } from '@/lib/workspace-view';

/*
 * One task workspace, four views over it: Agent (the conversation), Terminal, Changes
 * and Verify. The view comes from the URL and changes only the layout: the task, its
 * project, its sessions, its terminals and every draft stay as they are.
 *
 * - Agent is always mounted and only hidden, so a running stream keeps its one
 *   connection and a session is never reloaded.
 * - The task's terminals are mounted once. The same panel is the Terminal view, or a
 *   bottom panel under the conversation, or hidden; moving it never starts a shell or
 *   redraws one from the server.
 * - Changes and Verify mount their content when chosen, so their reads happen on demand.
 *
 * The workspace fills the window: the conversation, the terminal and the details drawer
 * each scroll on their own, and the page itself does not.
 */

const ICON: Record<WorkspaceView, typeof MessagesSquare> = { agent: MessagesSquare, terminal: SquareTerminal, changes: FileDiff, verify: ClipboardCheck };

/** The bottom terminal panel under the conversation; closed unless the person opened it. */
export const TERMINAL_DOCK_KEY = 'ax-workbench-terminal-dock';
/**
 * Why the bottom panel is open: `user` (the person opened it: it stays until they close
 * it) or `auto` (Axio opened it because Claude Code needs the person, or a build started:
 * it folds away again once the turn is known to be over, unless pinned).
 */
export const TERMINAL_DOCK_REASON_KEY = 'ax-workbench-terminal-dock-reason';
/** The person pinned the bottom panel: nothing folds it away automatically. */
export const TERMINAL_PIN_KEY = 'ax-workbench-terminal-pin';

export type DockReason = 'user' | 'auto';

/** The bottom panel's tab in a Personal workspace: the terminals or the tests. */
export const DOCK_TAB_KEY = 'ax-workbench-dock-tab';
export type DockTab = 'terminal' | 'tests';

/** Opens the bottom panel. An automatic open never takes over a panel the person opened. */
export function openDock(reason: DockReason): void {
  const open = getPreference(TERMINAL_DOCK_KEY) === 'open';
  if (!open || reason === 'user') setPreference(TERMINAL_DOCK_REASON_KEY, reason);
  setPreference(TERMINAL_DOCK_KEY, 'open');
}

/** Folds the bottom panel away. The terminals keep running: hiding is not closing. */
export function closeDock(): void {
  setPreference(TERMINAL_DOCK_KEY, 'closed');
}

const tabId = (view: WorkspaceView) => `workspace-view-tab-${view}`;
const panelId = (view: WorkspaceView) => `workspace-view-${view}`;
const DETAILS_ID = 'task-details';
const WIDE = '(min-width: 1280px)';
const LARGE = '(min-width: 1024px)';

export function useView(): WorkspaceView {
  return parseView(useSearchParams().get('view'));
}

function isMac(): boolean {
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  return /mac/i.test(platform);
}

function isEditing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/* The details drawer below 1280 px is an overlay, open for this page view only. */
let narrowOpen = false;
const narrowListeners = new Set<() => void>();
function setNarrow(next: boolean) {
  narrowOpen = next;
  for (const listener of narrowListeners) listener();
}
function useNarrowDrawer(): boolean {
  return useSyncExternalStore(
    listener => { narrowListeners.add(listener); return () => narrowListeners.delete(listener); },
    () => narrowOpen,
    () => false,
  );
}

/** Opens the details drawer, on a given tab when named. Used by the header's More menu. */
export function openDetails(tab?: string) {
  if (tab) setPreference(INSPECTOR_TAB_KEY, tab);
  if (window.matchMedia(WIDE).matches) {
    setPreference(CONTEXT_KEY, 'open');
    delete document.documentElement.dataset['context'];
  } else {
    setNarrow(true);
  }
  window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`#${DETAILS_ID} [role="tab"][aria-selected="true"]`)?.focus());
}

/** Alt+1 to Alt+4 choose a view from anywhere on the task page; see VIEW_SHORTCUT. */
function useViewShortcuts(current: WorkspaceView, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const mac = isMac();
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented) return;
      const next = viewForShortcut(event, { mac, editing: isEditing(event.target) });
      if (!next) return;
      event.preventDefault();
      if (next !== current) goToView(next);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, enabled]);
}

/** The Agent / Changes / Verify / Terminal switcher in the workspace header, as ARIA tabs. */
export function ViewSwitcher({ personal = false, unified = false }: { personal?: boolean; unified?: boolean }) {
  const view = useView();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  // In the unified Personal workspace the shortcuts live in the workspace itself.
  useViewShortcuts(view, !unified);

  function choose(index: number) {
    const next = WORKSPACE_VIEWS[(index + WORKSPACE_VIEWS.length) % WORKSPACE_VIEWS.length]!;
    goToView(next);
    tabs.current[WORKSPACE_VIEWS.indexOf(next)]?.focus();
  }

  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: WORKSPACE_VIEWS.length - 1 };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    choose(target);
  }

  return (
    // Unified Personal workspace: from 1024 px Changes is in the right panel and Tests and
    // Terminal in the bottom one, so the switcher is only for narrower windows.
    <div role="tablist" aria-label={t('views.switcher')} className={cn('flex shrink-0 items-center gap-0.5', unified && 'lg:hidden')}>
      {WORKSPACE_VIEWS.map((item, index) => {
        const Icon = ICON[item];
        const selected = item === view;
        return (
          <button
            key={item}
            ref={element => { tabs.current[index] = element; }}
            type="button"
            role="tab"
            id={tabId(item)}
            aria-selected={selected}
            aria-controls={panelId(item)}
            tabIndex={selected ? 0 : -1}
            aria-keyshortcuts={VIEW_SHORTCUT[item].label}
            title={t('views.tabTitle', { label: viewLabel(item, personal), description: viewDescription(item, personal), shortcut: VIEW_SHORTCUT[item].label })}
            onClick={() => choose(index)}
            onKeyDown={event => onKey(event, index)}
            className={cn(
              'inline-flex h-control-compact min-w-control-compact items-center justify-center gap-1.5 rounded-md px-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              selected ? 'bg-surface-selected font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {/* The name stays in the accessibility tree where only the icon shows. */}
            <span className="max-xl:sr-only">{viewLabel(item, personal)}</span>
          </button>
        );
      })}
    </div>
  );
}

const ICON_BUTTON = 'inline-grid size-control-compact shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-surface-selected aria-expanded:text-foreground';

/** Opens and closes the details drawer: a remembered column from 1280 px, an overlay below. */
export function DetailsToggle() {
  const wideOpen = detailsOpen(usePreference(CONTEXT_KEY), useMode());
  const narrow = useNarrowDrawer();
  const wide = useSyncExternalStore(
    listener => { const query = window.matchMedia(WIDE); query.addEventListener('change', listener); return () => query.removeEventListener('change', listener); },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
  const open = wide ? wideOpen : narrow;
  // The drawer follows the same answer as this toggle, also after a mode switch without a reload.
  useEffect(() => {
    if (wideOpen) delete document.documentElement.dataset['context'];
    else document.documentElement.dataset['context'] = 'closed';
  }, [wideOpen]);

  function toggle() {
    if (wide) {
      setPreference(CONTEXT_KEY, wideOpen ? 'closed' : 'open');
      if (wideOpen) document.documentElement.dataset['context'] = 'closed';
      else delete document.documentElement.dataset['context'];
    } else if (narrow) {
      setNarrow(false);
    } else {
      openDetails();
    }
  }

  const label = open ? 'Hide task details' : 'Show task details';
  return (
    <button type="button" onClick={toggle} aria-expanded={open} aria-controls={DETAILS_ID} aria-label={label} title={label} className={ICON_BUTTON}>
      <PanelRight className="size-4" aria-hidden />
    </button>
  );
}

/** Shows or hides the terminal panel under the conversation (Ctrl+`). Agent view only. */
export function TerminalDockToggle() {
  const view = useView();
  const open = usePreference(TERMINAL_DOCK_KEY) === 'open';
  if (view !== 'agent') return null;
  const label = open ? t('terminal.hide') : t('terminal.show');
  return (
    <button
      type="button"
      onClick={() => (open ? closeDock() : openDock('user'))}
      aria-expanded={open}
      aria-controls={panelId('terminal')}
      aria-label={label}
      title={`${label} (Ctrl+\`)`}
      aria-keyshortcuts="Control+`"
      className={ICON_BUTTON}
    >
      <PanelBottom className="size-4" aria-hidden />
    </button>
  );
}

/** A button that switches view in place, for an empty state that points elsewhere. */
export function ViewLink({ view, children }: { view: WorkspaceView; children: ReactNode }) {
  return (
    <button type="button" onClick={() => goToView(view)} className="rounded-sm font-medium text-foreground underline outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </button>
  );
}

/**
 * The task page: header, the chosen view, the optional bottom terminal and the details
 * drawer. Each record panel appears in one place, so no control is ever shown twice.
 */
export function TaskWorkspaceViews({
  header, agent, changes, verify, terminal, panels, unified = false,
}: {
  /**
   * The unified Personal workspace (from 1024 px): Preview, Code and Changes in the right
   * panel, Terminal and Tests in the bottom one, one place each. `?view=changes` and
   * `?view=verify` still work: they open those panels. Work never sets this.
   */
  unified?: boolean;
  /** The workspace header: task identity, the view switcher and the actions. */
  header: ReactNode;
  agent: ReactNode;
  changes: ReactNode;
  verify: ReactNode;
  /** The task's terminals, or null when the project is not registered. */
  terminal: ReactNode;
  /** The details drawer's tabs. */
  panels: InspectorPanel[];
}) {
  const requested = useView();
  const narrow = useNarrowDrawer();
  const dock = usePreference(TERMINAL_DOCK_KEY) === 'open';
  const closeNarrow = useCallback(() => setNarrow(false), []);
  const wideEnough = useSyncExternalStore(
    listener => { const query = window.matchMedia(LARGE); query.addEventListener('change', listener); return () => query.removeEventListener('change', listener); },
    () => window.matchMedia(LARGE).matches,
    () => false,
  );
  const merged = unified && wideEnough;
  // In the merged workspace Changes and Tests have their panels; they never take the whole
  // page, even for the moment before the address is rewritten below.
  const view: WorkspaceView = merged && (requested === 'changes' || requested === 'verify') ? 'agent' : requested;
  const dockTab: DockTab = usePreference(DOCK_TAB_KEY) === 'tests' && merged ? 'tests' : 'terminal';
  useViewShortcuts(requested, unified);

  // An old link or a shortcut to Changes or Tests opens its one place in the unified workspace.
  useEffect(() => {
    if (!merged) return;
    // `?view=code&path=…` (a file link) opens the Code tab; the Code tab's host reads the path.
    if (requested === 'changes') { openSide(new URL(window.location.href).searchParams.has('path') || /[?&]view=code\b/.test(window.location.search) ? 'code' : 'changes'); replaceView('agent'); }
    else if (requested === 'verify') { setPreference(DOCK_TAB_KEY, 'tests'); openDock('user'); replaceView('agent'); }
  }, [merged, requested]);

  // Ctrl+` shows or hides the bottom terminal from anywhere on the page; in the
  // Terminal view it goes back to the conversation.
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.code !== 'Backquote' || event.defaultPrevented) return;
      event.preventDefault();
      if (view === 'terminal') { goToView('agent'); return; }
      if (view !== 'agent') goToView('agent');
      const next = view !== 'agent' || !dock;
      if (next) openDock('user');
      else closeDock();
      if (next) window.requestAnimationFrame(() => document.querySelector<HTMLElement>('#workspace-view-terminal [data-terminal]:not([hidden]) textarea')?.focus());
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, dock]);

  const surface = (item: WorkspaceView, content: ReactNode, className: string) => (
    <div role="tabpanel" id={panelId(item)} aria-labelledby={tabId(item)} hidden={view !== item} className={className}>
      {content}
    </div>
  );
  const docked = view === 'agent' && dock;
  const terminalPlace = view === 'terminal' ? 'flex min-h-0 flex-1 flex-col' : docked ? cn('flex min-h-52 shrink-0 flex-col', merged ? 'h-[32%]' : 'h-[40%] border-t') : 'hidden';
  const dockTabs = merged && docked ? (
    <div className="flex h-8 shrink-0 items-center gap-0.5 border-t px-2 lg:px-3">
      <div role="tablist" aria-label="Bottom panel" className="flex items-center gap-0.5">
      {(['terminal', 'tests'] as const).map(item => (
        <button
          key={item}
          type="button"
          role="tab"
          id={`dock-tab-${item}`}
          aria-selected={dockTab === item}
          aria-controls={item === 'terminal' ? panelId('terminal') : 'dock-tests'}
          onClick={() => setPreference(DOCK_TAB_KEY, item)}
          className={cn('inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring', dockTab === item ? 'bg-surface-selected font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
        >
          {item === 'terminal' ? <SquareTerminal className="size-3.5" aria-hidden /> : <ClipboardCheck className="size-3.5" aria-hidden />}
          {item === 'terminal' ? 'Terminal' : 'Tests'}
        </button>
      ))}
      </div>
      <span className="flex-1" />
      <button type="button" onClick={closeDock} aria-label="Collapse the bottom panel (terminals keep running)" title="Collapse the bottom panel (terminals keep running)" className={ICON_BUTTON}>
        <ChevronDown className="size-4" aria-hidden />
      </button>
    </div>
  ) : null;

  return (
    // flex-none, not flex-1: <main> is a column with no set height, where flex-1's 0% basis
    // falls back to the content's height and the open details would grow the page. The
    // row keeps the window's height and everything inside scrolls on its own.
    <div className="flex h-[calc(100dvh-3.25rem)] min-h-0 min-w-0 flex-none lg:h-dvh">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {header}
        <div className="@container flex min-h-0 flex-1 flex-col">
          {surface('agent', agent, 'flex min-h-0 min-w-0 flex-1 flex-col')}
          {surface('changes', view === 'changes' ? changes : null, 'min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 lg:px-6')}
          {surface('verify', view === 'verify' && !merged ? verify : null, 'min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 lg:px-6')}
          {dockTabs}
          {/* Tests in the bottom panel: mounted only while chosen, so its reads happen on demand. */}
          {merged && docked && dockTab === 'tests' ? (
            <div role="tabpanel" id="dock-tests" aria-labelledby="dock-tab-tests" className="h-[32%] min-h-52 shrink-0 overflow-y-auto px-4 py-4 lg:px-6">{verify}</div>
          ) : null}
          {/* One terminal panel for the task, placed by the view: never mounted twice. */}
          <div
            id={panelId('terminal')}
            role={view === 'terminal' ? 'tabpanel' : merged && docked ? 'tabpanel' : undefined}
            aria-labelledby={view === 'terminal' ? tabId('terminal') : merged && docked ? 'dock-tab-terminal' : undefined}
            className={cn('min-w-0', terminalPlace, merged && docked && dockTab !== 'terminal' && 'hidden')}
          >
            {terminal ?? (
              <p className="px-4 py-6 text-sm text-muted-foreground lg:px-6">The task’s project is no longer registered, so it has no terminals.</p>
            )}
          </div>
        </div>
      </div>
      <TaskInspector id={DETAILS_ID} panels={panels} narrowOpen={narrow} onNarrowClose={closeNarrow} />
      {narrow ? <div aria-hidden className="fixed inset-0 z-30 bg-black/40 xl:hidden" onClick={closeNarrow} /> : null}
    </div>
  );
}
