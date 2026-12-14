'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { ClipboardCheck, Code2, MessagesSquare } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { INSPECTOR_TAB_KEY } from '@/components/shell/preferences';
import { TaskInspector, type InspectorPanel } from '@/components/task-inspector';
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

/** The header lines up with the view's main surface. */
const HEADER_WIDTH: Record<WorkspaceView, string> = { agent: 'max-w-3xl', code: 'max-w-none', review: 'max-w-4xl' };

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
              'inline-flex min-h-8 min-w-8 items-center justify-center gap-1.5 rounded-md px-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:px-2.5',
              selected ? 'bg-background font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {/* The name stays in the accessibility tree on a phone, where only the icon shows. */}
            <span className="max-sm:sr-only">{VIEW_LABEL[item]}</span>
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
 * The task page below its header: the chosen view's main surface and the side panel
 * holding what that view treats as secondary. Each record panel appears in one place
 * per view, so no control is ever shown twice.
 */
export function TaskWorkspaceViews({
  header, agent, code, review, panels,
}: {
  /** The task's identity, shown above every view. */
  header: ReactNode;
  agent: ReactNode;
  code: ReactNode;
  review: ReactNode;
  panels: Record<WorkspaceView, InspectorPanel[]>;
}) {
  const view = useView();
  const surface = (item: WorkspaceView, content: ReactNode, className: string) => (
    <div role="tabpanel" id={panelId(item)} aria-labelledby={tabId(item)} hidden={view !== item} className={className}>
      {content}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col xl:flex-row">
      <div className="@container flex min-w-0 flex-1 flex-col px-4 pt-6 lg:px-6">
        <div className={cn('mx-auto mb-6 w-full min-w-0', HEADER_WIDTH[view])}>{header}</div>
        {surface('agent', agent, 'flex min-w-0 flex-1 flex-col')}
        {surface('code', view === 'code' ? code : null, 'min-w-0 flex-1 pb-8')}
        {surface('review', view === 'review' ? review : null, 'mx-auto w-full max-w-4xl min-w-0 flex-1 pb-8')}
      </div>
      <TaskInspector
        // Each view has its own tab choice; Agent keeps the key it always had.
        key={view}
        id="task-panel"
        storageKey={view === 'agent' ? INSPECTOR_TAB_KEY : `${INSPECTOR_TAB_KEY}:${view}`}
        panels={panels[view]}
      />
    </div>
  );
}
