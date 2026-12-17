'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { ClipboardCheck, Code2, MessagesSquare } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { INSPECTOR_TAB_KEY } from '@/components/shell/preferences';
import { TaskInspector, type InspectorPanel } from '@/components/task-inspector';
import { TaskMoreMenu } from '@/components/task-more-menu';
import { goToView } from '@/lib/client/workspace-view';
import { t } from '@/lib/i18n';
import { parseView, VIEW_DESCRIPTION, VIEW_LABEL, VIEW_SHORTCUT, viewForShortcut, WORKSPACE_VIEWS, type WorkspaceView } from '@/lib/workspace-view';

/*
 * One task workspace, three views over it. The view comes from the URL and changes
 * only the layout: the task, its project, its sessions and every draft stay as they
 * are. The Agent view is always mounted and only hidden when another view is chosen,
 * so a running stream keeps its one connection and a session is never reloaded; Code
 * and Review mount their centre when chosen, so their reads happen once, on demand.
 * Nothing runs because a view changed.
 */

const ICON: Record<WorkspaceView, typeof Code2> = { code: Code2, agent: MessagesSquare, review: ClipboardCheck };

const tabId = (view: WorkspaceView) => `workspace-view-tab-${view}`;
const panelId = (view: WorkspaceView) => `workspace-view-${view}`;

function useView(): WorkspaceView {
  return parseView(useSearchParams().get('view'));
}

function isMac(): boolean {
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  return /mac/i.test(platform);
}

function isEditing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** Alt+1 / 2 / 3 choose a view from anywhere on the task page; see VIEW_SHORTCUT. */
function useViewShortcuts(current: WorkspaceView) {
  useEffect(() => {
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
  }, [current]);
}

/** The Code / Agent / Review switcher in the task header, as ARIA tabs. */
export function ViewSwitcher() {
  const view = useView();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  useViewShortcuts(view);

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
    <div role="tablist" aria-label={t('views.switcher')} className="flex shrink-0 items-center rounded-lg border bg-muted/40 p-0.5">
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
            title={t('views.tabTitle', { label: VIEW_LABEL[item], description: VIEW_DESCRIPTION[item], shortcut: VIEW_SHORTCUT[item].label })}
            onClick={() => choose(index)}
            onKeyDown={event => onKey(event, index)}
            className={cn(
              'inline-flex min-h-7 min-w-8 items-center justify-center gap-1.5 rounded-md px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring xl:px-2.5',
              selected ? 'bg-background font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {/* The name stays in the accessibility tree where only the icon shows. */}
            <span className="max-xl:sr-only">{VIEW_LABEL[item]}</span>
          </button>
        );
      })}
    </div>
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
 * The task page as an application frame: the header on top, then the chosen view's
 * surface, the terminal panel docked under it, and the details drawer on the right.
 * The frame fills the window and never scrolls itself; each view scrolls inside its own
 * container (the Agent view's conversation has its own), so the header, the composer
 * and the terminal bar stay where they are. Each drawer panel appears in one place per
 * view, so no control is ever shown twice.
 */
export function TaskWorkspaceViews({
  header, agent, code, review, terminal, panels,
}: {
  /** The task's identity, lifecycle and view tabs. */
  header: ReactNode;
  agent: ReactNode;
  code: ReactNode;
  review: ReactNode;
  /** The bottom terminal panel, kept across views. */
  terminal?: ReactNode;
  panels: Record<WorkspaceView, InspectorPanel[]>;
}) {
  const view = useView();
  const surface = (item: WorkspaceView, content: ReactNode, className: string) => (
    <div role="tabpanel" id={panelId(item)} aria-labelledby={tabId(item)} hidden={view !== item} className={cn(className, 'terminal-max:hidden')}>
      {content}
    </div>
  );

  return (
    // 3.25 rem is the phone's app bar; from 1024 px the sidebar replaces it.
    <div className="flex h-[calc(100dvh-3.25rem)] min-h-0 min-w-0 flex-col overflow-hidden lg:h-dvh">
      {header}
      <div className="flex min-h-0 min-w-0 flex-1">
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
          {surface('agent', agent, 'flex min-h-0 min-w-0 flex-1 flex-col')}
          {surface('code', view === 'code' ? code : null, 'min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6')}
          {surface('review', view === 'review' ? review : null, 'min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6')}
          {terminal}
        </div>
        <TaskInspector
          // Each view has its own tab choice; Agent keeps the key it always had.
          key={view}
          id="task-panel"
          storageKey={detailsTabKey(view)}
          panels={panels[view]}
        />
      </div>
    </div>
  );
}

/** Where the drawer remembers its chosen tab for a view. */
export function detailsTabKey(view: WorkspaceView): string {
  return view === 'agent' ? INSPECTOR_TAB_KEY : `${INSPECTOR_TAB_KEY}:${view}`;
}

/** The header's More menu, aware of the current view's drawer tab. */
export function TaskMore({ taskId, hasProject }: { taskId: string; hasProject: boolean }) {
  const view = useView();
  return <TaskMoreMenu taskId={taskId} hasProject={hasProject} detailsTabKey={detailsTabKey(view)} />;
}
