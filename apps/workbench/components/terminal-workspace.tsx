'use client';

import { DropdownMenuItem } from '@ax-harness/reference/components/ui/dropdown-menu';
import { MoreMenu } from '@/components/icon-button';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject,
} from 'react';
import {
  Check, ChevronDown, CircleStop, Columns2, FolderGit2, Grid2x2, Info, LayoutPanelLeft, Maximize2,
  Eraser, MessagesSquare, Minimize2, MoreHorizontal, Pencil, Pin, PinOff, Plus, Rows2, Search, Square, SquareTerminal, X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { CopyButton } from '@/components/copy-button';
import { openAddProject } from '@/components/add-project-dialog';
import { KeyboardHelp } from '@/components/keyboard-help';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { TerminalView, terminalCommand } from '@/components/terminal-view';
import { terminalStatus } from '@/lib/session-status';
import { useTaskTerminals, type TerminalSummary } from '@/components/use-task-terminals';
import { get } from '@/lib/client/api';
import type { Mode } from '@/lib/mode';
import { t } from '@/lib/i18n';
import {
  clampRatio, layoutPanels, LAYOUT_LABEL, orderSessions, parseLayout, parseMemory, parsePins, parseRatio, RATIO,
  recentTasks, remember, resolveTask, SESSION_KINDS, sessionCounts, sessionShortcut, sessionState, STATE_DOT, stateLabel,
  TERMINALS_CHANGED, TERMINALS_PER_TASK, WORKSPACE_LAYOUTS, WS_MEMORY_KEY, WS_PINS_KEY,
  type Connection, type SessionCounts, type SessionState, type TaskNotice, type WorkspaceLayout,
} from '@/lib/terminal-session';

/*
 * The Terminal workspace: one task's terminals at full size. Its shape follows what
 * terminal-first workspaces converge on: a slim toolbar (where you are, layout, focus), a
 * tab strip of sessions with the new-session button at its end, the terminals as the
 * main surface (always dark), and a one-line status bar. Session actions (rename, pin,
 * stop) sit in each tab's menu; the × closes. Nothing grows or shifts when a state
 * changes: heights are fixed and emphasis is colour, not weight.
 *
 * It reuses everything the task panel uses (the server's TerminalManager, the task's
 * one SSE stream, xterm.js screens), so the same terminals appear in both places and
 * nothing new runs on the server. Nothing starts by itself: not on opening the page,
 * choosing a task, choosing a layout or showing an empty panel. Layout, split size, pins,
 * focus mode and the last task are per-browser preferences; the task and the active
 * session are also in the URL, so a refresh returns to the same running terminal.
 */

export const WS_TASK_KEY = 'ax-workbench-terminal-ws-task';
/** The last task is remembered per mode, so Work never reopens a Personal task. Personal keeps the original key. */
export function taskKey(mode: Mode): string {
  return mode === 'work' ? `${WS_TASK_KEY}-work` : WS_TASK_KEY;
}
export const WS_LAYOUT_KEY = 'ax-workbench-terminal-ws-layout';
export const WS_RATIO_KEY = 'ax-workbench-terminal-ws-ratio';
export const WS_FOCUS_KEY = 'ax-workbench-terminal-ws-focus';
export { WS_MEMORY_KEY, WS_PINS_KEY };

export interface WorkspaceProject { id: string; name: string; root: string }
export interface WorkspaceTask { id: string; title: string; projectId: string }
type AnyTerminal = TerminalSummary & { taskTitle: string | null };

/** Shown in the toolbar; the others are in More layouts. */
const PRIMARY_LAYOUTS: readonly WorkspaceLayout[] = ['single', 'columns'];
const LAYOUT_ICON: Record<WorkspaceLayout, LucideIcon> = { single: Square, columns: Columns2, rows: Rows2, main: LayoutPanelLeft, grid: Grid2x2 };

const ICON_BUTTON = 'inline-grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';
const POPOVER = 'absolute z-50 mt-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg';
const MENU_ITEM = 'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';
const GROUP_LABEL = 'px-2 pt-1.5 pb-1 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase';

/** True below 768 px, where one terminal is shown at a time whatever the layout. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    listener => {
      const query = window.matchMedia('(max-width: 767px)');
      query.addEventListener('change', listener);
      return () => query.removeEventListener('change', listener);
    },
    () => window.matchMedia('(max-width: 767px)').matches,
    () => false,
  );
}

function StateDot({ state, className }: { state: SessionState; className?: string }) {
  // Decorative: every place that shows it also prints the state's words.
  return <SessionStatusIndicator status={terminalStatus(state)} decorative {...(className ? { className } : {})} />;
}

/**
 * Gives a terminal the keyboard. A new terminal's screen loads xterm.js asynchronously, so
 * its input may not exist yet: keep trying for about a second of frames, then give up.
 * A double-click on a tab selects it twice before renaming, so this must not steal focus.
 */
function focusScreen(id: string, frames = 60) {
  window.requestAnimationFrame(() => {
    // Never take the keyboard from a field being typed in, such as a tab being renamed.
    if (document.activeElement instanceof HTMLInputElement) return;
    const input = document.querySelector<HTMLElement>(`[data-terminal="${id}"] textarea`);
    if (input) input.focus();
    else if (frames > 0) focusScreen(id, frames - 1);
  });
}

/** Every open terminal of every task, reloaded when a page changes one or regains focus. */
function useAllTerminals(): AnyTerminal[] {
  const [all, setAll] = useState<AnyTerminal[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const reply = await get<{ terminals: AnyTerminal[] }>('/api/terminals');
      if (!cancelled && reply.ok) setAll(reply.data.terminals);
    };
    void load();
    const reload = () => void load();
    window.addEventListener(TERMINALS_CHANGED, reload);
    window.addEventListener('focus', reload);
    return () => {
      cancelled = true;
      window.removeEventListener(TERMINALS_CHANGED, reload);
      window.removeEventListener('focus', reload);
    };
  }, []);
  return all;
}

/** Records a task's layout or session, and that it was used now. */
function saveTaskMemory(taskId: string, change: { layout?: WorkspaceLayout; term?: string }) {
  const current = parseMemory(readStored(WS_MEMORY_KEY));
  setPreference(WS_MEMORY_KEY, JSON.stringify(remember(current, taskId, change, Date.now())));
}

/** The stored value now, outside a render; null when storage is blocked. */
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes the task and session into the address without a navigation, so a refresh returns here. */
function rememberInUrl(task: string | null, term: string | null) {
  const query = new URLSearchParams(window.location.search);
  // A task names its project; a project stays only while no task is chosen.
  if (task) { query.set('task', task); query.delete('project'); } else query.delete('task');
  if (term) query.set('term', term); else query.delete('term');
  const text = query.toString();
  const next = `${window.location.pathname}${text ? `?${text}` : ''}`;
  if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', next);
}

/**
 * A button and the panel it opens: closed by a click outside, by Escape (focus returns to
 * the button), or by choosing something. A disclosure, not an ARIA menu, because the
 * panels hold text and copy buttons as well as actions.
 */
function usePopover<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const box = useRef<T>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  };
  return { open, setOpen, box, trigger, onKeyDown };
}

/** "henheang / Tes ▾": where you are, and a searchable list of every project's tasks. */
function TaskPicker({ projects, tasks, project, task, recent, onChoose }: {
  projects: WorkspaceProject[]; tasks: WorkspaceTask[]; project: WorkspaceProject | null; task: WorkspaceTask | null;
  /** Tasks used most recently in this browser, newest first, without the current one. */
  recent: WorkspaceTask[];
  onChoose: (id: string) => void;
}) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover();
  const id = useId();
  const [filter, setFilter] = useState('');
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every(word => text.toLowerCase().includes(word));
  return (
    <div ref={box} className="relative min-w-0" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${t('terminalWorkspace.chooseTaskButton')}: ${project?.name ?? '—'} / ${task?.title ?? '—'}`}
        onClick={() => { setFilter(''); setOpen(value => !value); }}
        className="flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-md px-2 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        <FolderGit2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {/* With projects but no task chosen yet, the picker says Project, not that there are none. */}
        <span className="max-w-40 truncate text-muted-foreground">{project?.name ?? (projects.length ? t('terminalWorkspace.project') : t('terminalWorkspace.noProject'))}</span>
        <span aria-hidden className="text-muted-foreground/60">/</span>
        <span className="min-w-0 truncate font-medium">{task?.title ?? t('terminalWorkspace.chooseTaskShort')}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open ? (
        <div id={id} role="region" aria-label={t('terminalWorkspace.chooseTaskButton')} className={cn(POPOVER, 'left-0 w-80 max-w-[calc(100vw-1rem)]')}>
          <label className="flex h-8 items-center gap-2 rounded-md border px-2">
            <Search className="size-3.5 text-muted-foreground" aria-hidden />
            <span className="sr-only">{t('terminalWorkspace.filterTasks')}</span>
            <input autoFocus value={filter} onChange={event => setFilter(event.target.value)} placeholder={t('terminalWorkspace.filterTasks')} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="mt-1 max-h-80 overflow-y-auto">
            {words.length === 0 && recent.length > 0 ? (
              <div>
                <p className={GROUP_LABEL}>{t('terminalWorkspace.recent')}</p>
                {recent.map(entry => (
                  <button key={entry.id} type="button" className={MENU_ITEM} onClick={() => { setOpen(false); onChoose(entry.id); }}>
                    <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                    <span className="max-w-[40%] truncate text-xs text-muted-foreground">{projects.find(item => item.id === entry.projectId)?.name}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {projects.length === 0 ? <p className="px-2 py-2 text-sm text-muted-foreground">{t('terminalWorkspace.noProject')}</p> : null}
            {projects.map(item => {
              const own = tasks.filter(entry => entry.projectId === item.id && (matches(entry.title) || matches(item.name)));
              if (words.length > 0 && own.length === 0) return null;
              return (
                <div key={item.id}>
                  <p className={GROUP_LABEL} title={item.root}>{item.name}</p>
                  {own.length === 0 ? (
                    <Link href={`/projects/${encodeURIComponent(item.id)}`} className={cn(MENU_ITEM, 'text-muted-foreground')}>
                      <Plus className="size-3.5" aria-hidden />{t('terminalWorkspace.newTask')}
                    </Link>
                  ) : own.map(entry => (
                    <button key={entry.id} type="button" className={MENU_ITEM} aria-current={entry.id === task?.id ? 'true' : undefined} onClick={() => { setOpen(false); onChoose(entry.id); }}>
                      <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                      {entry.id === task?.id ? <Check className="size-3.5 text-primary" aria-hidden /> : null}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** A split button: the left half starts a shell; the caret lists every kind of session. */
function NewSessionButton({ onShell, disabled, running }: { onShell: () => void; disabled: boolean; running: AnyTerminal[] }) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover();
  const id = useId();
  return (
    <div ref={box} className="relative flex shrink-0 items-center" onKeyDown={onKeyDown}>
      <button
        type="button"
        onClick={onShell}
        disabled={disabled}
        title={disabled ? t('terminalWorkspace.limit', { count: TERMINALS_PER_TASK }) : t('terminalWorkspace.newShellTitle')}
        className="inline-flex h-7 items-center gap-1 rounded-l-md pr-1.5 pl-2 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
      >
        <Plus className="size-3.5" aria-hidden />
        {t('terminalWorkspace.newShell')}
      </button>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={t('terminalWorkspace.newSession')}
        title={t('terminalWorkspace.newSession')}
        onClick={() => setOpen(value => !value)}
        className="inline-grid h-7 w-6 place-items-center rounded-r-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className="size-3.5" aria-hidden />
      </button>
      {open ? (
        <div id={id} role="region" aria-label={t('terminalWorkspace.newSessionMenu')} className={cn(POPOVER, 'top-full left-0 w-80 max-w-[calc(100vw-1rem)]')}>
          {SESSION_KINDS.map(kind => kind.launches ? (
            <button
              key={kind.kind}
              type="button"
              disabled={disabled}
              onClick={() => { setOpen(false); onShell(); }}
              className="grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm font-medium"><SquareTerminal className="size-4" aria-hidden />{kind.label}</span>
              <span className="pl-6 text-xs text-muted-foreground">{disabled ? t('terminalWorkspace.limit', { count: TERMINALS_PER_TASK }) : kind.note}</span>
            </button>
          ) : (
            <div key={kind.kind} className="flex items-center gap-2 rounded-md px-2 py-1">
              <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <span className="font-medium">{kind.label}</span>
                <span className="rounded border px-1 text-[0.625rem] text-muted-foreground">{t('terminalWorkspace.manual')}</span>
              </span>
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{kind.command}</code>
              <CopyButton value={kind.command!} label={t('terminalWorkspace.copy', { command: kind.command! })} />
            </div>
          ))}
          <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{t('terminalWorkspace.manualNote')}</p>
          {running.length > 0 ? (
            <div className="border-t pt-1">
              <p className={GROUP_LABEL}>{t('terminalWorkspace.resume')}</p>
              {running.slice(0, 6).map(item => (
                <Link
                  key={item.id}
                  href={`/terminals?task=${encodeURIComponent(item.taskId)}&term=${encodeURIComponent(item.id)}`}
                  onClick={() => setOpen(false)}
                  className={MENU_ITEM}
                >
                  <StateDot state="running" />
                  <span className="truncate">{item.title}</span>
                  <span className="ml-auto max-w-[45%] truncate text-xs text-muted-foreground">{item.taskTitle ?? item.taskId}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** One session in the tab strip: state, name (double-click to rename), a menu, and ×. */
function SessionTab({
  item, state, active, visible, pinned, shortcut, onSelect, onRename, onPin, onStop, onClose,
}: {
  item: TerminalSummary; state: SessionState; active: boolean; visible: boolean; pinned: boolean; shortcut: number | null;
  onSelect: () => void; onRename: (title: string) => Promise<boolean>; onPin: () => void; onStop: () => void; onClose: () => void;
}) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover<HTMLLIElement>();
  const menuId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);
  const label = stateLabel(state, item);

  function startRename() {
    setOpen(false);
    setDraft(item.title);
    setEditing(true);
  }

  async function save() {
    const value = draft.trim();
    setEditing(false);
    if (value && value !== item.title) await onRename(value);
  }

  return (
    <li
      ref={box}
      onKeyDown={onKeyDown}
      className={cn(
        'group relative flex h-8 max-w-56 min-w-20 items-center rounded-md transition-colors',
        active ? 'bg-background text-foreground shadow-[inset_0_2px_0_var(--primary)] ring-1 ring-border' : visible ? 'bg-muted/60 text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
        // A stopped session reads as finished at a glance (muted text, grey dot); its state
        // is also in its name. Not faded: text must keep its contrast.
        item.status !== 'running' && !active && 'text-muted-foreground',
      )}
    >
      {editing ? (
        <input
          ref={input}
          value={draft}
          maxLength={60}
          aria-label={t('terminalWorkspace.renameField', { title: item.title })}
          onChange={event => setDraft(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); void save(); }
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDraft(item.title); setEditing(false); }
          }}
          className="mx-1 h-6 w-40 min-w-0 rounded border bg-background px-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ) : (
        <button
          type="button"
          aria-current={active ? 'true' : undefined}
          aria-label={`${item.title}, ${label}${pinned ? `, ${t('terminalWorkspace.pinned')}` : ''}`}
          onClick={onSelect}
          onDoubleClick={startRename}
          title={`${item.title} · ${label}${shortcut !== null ? ` · Alt+${shortcut + 1}` : ''}\n${item.cwd}`}
          className="flex h-full min-w-0 items-center gap-2 rounded-l-md pr-1 pl-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <StateDot state={state} />
          {pinned ? <Pin className="size-3 shrink-0 text-muted-foreground" aria-hidden /> : null}
          <span className="truncate">{item.title}</span>
        </button>
      )}
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t('terminalWorkspace.actions', { title: item.title })}
        title={t('terminalWorkspace.actions', { title: item.title })}
        onClick={() => setOpen(value => !value)}
        className={cn('inline-grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring', active || open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
      >
        <MoreHorizontal className="size-3.5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('terminalWorkspace.close', { title: item.title })}
        title={t('terminalWorkspace.close', { title: item.title })}
        className={cn('mr-1 inline-grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-destructive/15 hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring', active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
      >
        <X className="size-3.5" aria-hidden />
      </button>
      {open ? (
        <div id={menuId} role="region" aria-label={t('terminalWorkspace.actions', { title: item.title })} className={cn(POPOVER, 'top-full left-0 w-56')}>
          <button type="button" className={MENU_ITEM} onClick={startRename}>
            <Pencil className="size-3.5" aria-hidden />{t('terminalWorkspace.renameItem')}<span className="ml-auto text-[0.625rem] text-muted-foreground">{t('terminalWorkspace.doubleClick')}</span>
          </button>
          <button type="button" className={MENU_ITEM} onClick={() => { setOpen(false); onPin(); }} aria-pressed={pinned}>
            {pinned ? <PinOff className="size-3.5" aria-hidden /> : <Pin className="size-3.5" aria-hidden />}{pinned ? t('terminalWorkspace.unpinItem') : t('terminalWorkspace.pinItem')}
          </button>
          {/* Display only: nothing is sent to the shell, and the kept output is redrawn on reopening. */}
          <button type="button" className={MENU_ITEM} onClick={() => { setOpen(false); terminalCommand(item.id, 'find'); }}>
            <Search className="size-3.5" aria-hidden />Find in output<span className="ml-auto text-[0.625rem] text-muted-foreground">Ctrl+Shift+F</span>
          </button>
          <button type="button" className={MENU_ITEM} onClick={() => { setOpen(false); terminalCommand(item.id, 'clear'); }}>
            <Eraser className="size-3.5" aria-hidden />Clear screen<span className="ml-auto text-[0.625rem] text-muted-foreground">this view</span>
          </button>
          <button type="button" className={MENU_ITEM} disabled={item.status !== 'running'} onClick={() => { setOpen(false); onStop(); }}>
            <CircleStop className="size-3.5" aria-hidden />{t('terminalWorkspace.stopItem')}<span className="ml-auto text-[0.625rem] text-muted-foreground">{t('terminalWorkspace.keepsOutput')}</span>
          </button>
          <div className="my-1 border-t" />
          <button type="button" className={cn(MENU_ITEM, 'text-destructive')} onClick={() => { setOpen(false); onClose(); }}>
            <X className="size-3.5" aria-hidden />{t('terminalWorkspace.closeItem')}
          </button>
        </div>
      ) : null}
    </li>
  );
}

/** The bar between two panels: drag it, or focus it and use the arrow keys (Enter resets). */
function Splitter({ orientation, ratio, onChange, container }: { orientation: 'vertical' | 'horizontal'; ratio: number; onChange: (value: number) => void; container: RefObject<HTMLDivElement | null> }) {
  const vertical = orientation === 'vertical';
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={t('terminalWorkspace.resize')}
      aria-valuenow={ratio}
      aria-valuemin={RATIO.min}
      aria-valuemax={RATIO.max}
      tabIndex={0}
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const box = container.current?.getBoundingClientRect();
        if (!box) return;
        onChange(clampRatio(vertical ? ((event.clientX - box.left) / box.width) * 100 : ((event.clientY - box.top) / box.height) * 100));
      }}
      onDoubleClick={() => onChange(RATIO.fallback)}
      onKeyDown={event => {
        const back = vertical ? 'ArrowLeft' : 'ArrowUp';
        const forward = vertical ? 'ArrowRight' : 'ArrowDown';
        if (event.key === 'Enter') { event.preventDefault(); onChange(RATIO.fallback); return; }
        if (event.key !== back && event.key !== forward) return;
        event.preventDefault();
        onChange(clampRatio(ratio + (event.key === forward ? 1 : -1) * RATIO.step));
      }}
      style={vertical ? { left: `calc(${ratio}% - 3px)` } : { top: `calc(${ratio}% - 3px)` }}
      className={cn('group/split absolute z-10 outline-none', vertical ? 'inset-y-0 w-1.5 cursor-col-resize' : 'inset-x-0 h-1.5 cursor-row-resize')}
    >
      <span aria-hidden className={cn('absolute rounded-full bg-transparent transition-colors group-hover/split:bg-[var(--term-accent)] group-focus-visible/split:bg-[var(--term-accent)]', vertical ? 'inset-y-0 left-0.5 w-0.5' : 'inset-x-0 top-0.5 h-0.5')} />
    </div>
  );
}

/**
 * No task chosen: choose one here without leaving the page. Projects are a row of choices,
 * the chosen project's tasks open with one click, and a project without the task you
 * want links to where tasks are created. Nothing starts.
 */
function NoTask({ projects, tasks, recent, initialProject, onChoose }: {
  projects: WorkspaceProject[]; tasks: WorkspaceTask[]; recent: WorkspaceTask[]; initialProject: string | null;
  onChoose: (id: string) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(initialProject);
  const project = projects.find(item => item.id === chosen) ?? projects[0] ?? null;
  const own = project ? tasks.filter(item => item.projectId === project.id) : [];
  const headingId = useId();
  if (projects.length === 0) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div className="grid max-w-sm justify-items-center gap-3">
          <SquareTerminal className="size-6 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium">{t('terminalWorkspace.noProject')}</p>
          <p className="text-xs text-muted-foreground">{t('terminalWorkspace.noProjectHint')}</p>
          <button type="button" onClick={openAddProject} className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-3.5" aria-hidden />{t('terminalWorkspace.registerProject')}</button>
        </div>
      </div>
    );
  }
  return (
    <section aria-labelledby={headingId} className="mx-auto grid w-full max-w-xl content-start gap-5 overflow-y-auto p-6 sm:pt-[12vh]">
      <div className="grid gap-1">
        <h2 id={headingId} className="text-base font-semibold">{t('terminalWorkspace.chooseTask')}</h2>
        <p className="text-sm text-muted-foreground">{t('terminalWorkspace.chooseTaskHint')}</p>
      </div>
      {recent.length > 0 ? (
        <div className="grid gap-1.5">
          <h3 className={cn(GROUP_LABEL, 'px-0')}>{t('terminalWorkspace.recent')}</h3>
          <ul aria-label={t('terminalWorkspace.recentTasks')} className="grid gap-1">
            {recent.map(entry => (
              <li key={entry.id}>
                <button type="button" onClick={() => onChoose(entry.id)} className="flex h-9 w-full items-center gap-2 rounded-md border px-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  <SquareTerminal className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                  <span className="max-w-[40%] truncate text-xs text-muted-foreground">{projects.find(item => item.id === entry.projectId)?.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="grid gap-1.5">
        <h3 className={cn(GROUP_LABEL, 'px-0')}>{t('terminalWorkspace.project')}</h3>
        <div role="group" aria-label={t('terminalWorkspace.project')} className="flex flex-wrap gap-1">
          {projects.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === project?.id}
              onClick={() => setChosen(item.id)}
              title={item.root}
              className={cn('inline-flex h-8 max-w-56 items-center gap-1.5 rounded-md border px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', item.id === project?.id ? 'border-primary/50 bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
            >
              <FolderGit2 className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{item.name}</span>
            </button>
          ))}
        </div>
      </div>
      {project ? (
        <div className="grid gap-1.5">
          <h3 className={cn(GROUP_LABEL, 'px-0')}>{t('terminalWorkspace.tasksIn', { project: project.name })}</h3>
          {own.length === 0 ? <p className="text-sm text-muted-foreground">{t('terminalWorkspace.noTaskYet', { project: project.name })}</p> : (
            <ul aria-label={t('terminalWorkspace.tasksIn', { project: project.name })} className="grid gap-1">
              {own.map(entry => (
                <li key={entry.id}>
                  <button type="button" onClick={() => onChoose(entry.id)} className="flex h-9 w-full items-center gap-2 rounded-md border px-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                    <ChevronDown className="size-3.5 -rotate-90 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Link href={`/?project=${encodeURIComponent(project.id)}`} className="inline-flex h-8 w-fit items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="size-3.5" aria-hidden />{t('terminalWorkspace.createTask', { project: project.name })}
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function StatusBar({ connection, counts, cwd, children }: { connection: Connection | null; counts: SessionCounts | null; cwd: string | null; children?: ReactNode }) {
  const lost = connection === 'lost';
  return (
    <div className="flex h-6 shrink-0 items-center gap-3 border-t bg-muted/40 px-3 font-mono text-[0.6875rem] text-muted-foreground">
      {connection ? (
        <span role="status" className={cn('flex items-center gap-1.5', lost && 'text-warning')}>
          <span aria-hidden className={cn('size-1.5 rounded-full', lost ? 'bg-warning motion-safe:animate-pulse' : connection === 'open' ? 'bg-success' : 'border border-muted-foreground')} />
          {lost ? t('terminalWorkspace.reconnecting') : connection === 'open' ? t('terminalWorkspace.connected') : t('terminalWorkspace.connecting')}
        </span>
      ) : null}
      {counts !== null ? (
        <span className="tabular-nums" title={t('terminalWorkspace.slotsTitle')}>
          {t('terminalWorkspace.counts', { running: counts.running, stopped: counts.stopped, occupied: counts.occupied, max: TERMINALS_PER_TASK })}
        </span>
      ) : null}
      {cwd ? <span className="hidden min-w-0 truncate md:inline" title={cwd}>{cwd}</span> : null}
      <span className="flex-1" />
      {children}
    </div>
  );
}

export function TerminalWorkspace({ projects, tasks, mode = 'personal' }: { projects: WorkspaceProject[]; tasks: WorkspaceTask[]; mode?: Mode }) {
  const params = useSearchParams();
  const navigation = useRouter();
  // The address is the one source of the task: the picker, the sidebar and Back all change
  // it, and the page follows. Without one, the last task used in this browser opens.
  const storedTask = usePreference(taskKey(mode));
  const memoryText = usePreference(WS_MEMORY_KEY);
  const memory = useMemo(() => parseMemory(memoryText), [memoryText]);
  const resolved = resolveTask({ task: params.get('task'), project: params.get('project'), stored: storedTask, tasks, projects, memory });
  const taskId = resolved.taskId;
  // Said once, for the task shown in its place; moving to any other task clears it.
  const [noticeState, setNotice] = useState<{ notice: TaskNotice; task: string | null } | null>(() => (resolved.notice ? { notice: resolved.notice, task: resolved.taskId } : null));
  // The last task loads from storage after the first render: the notice belongs to the
  // first task that takes the missing one's place.
  if (noticeState && noticeState.task === null && taskId !== null) setNotice({ ...noticeState, task: taskId });
  const notice = noticeState && (noticeState.task === null || noticeState.task === taskId) ? noticeState.notice : null;
  const task = tasks.find(item => item.id === taskId) ?? null;
  const project = projects.find(item => item.id === (task?.projectId ?? resolved.projectId)) ?? null;

  const { list, connection, starting, error, setError, router, create, stop, close, rename } = useTaskTerminals(taskId);
  const all = useAllTerminals();
  const pins = parsePins(usePreference(WS_PINS_KEY));
  const ordered = useMemo(() => orderSessions(list, pins), [list, pins]);
  const narrow = useNarrow();
  // A task's own layout when it has one; otherwise the one chosen last, for any task.
  const lastLayout = parseLayout(usePreference(WS_LAYOUT_KEY));
  const storedLayout = (taskId ? memory[taskId]?.layout : undefined) ?? lastLayout;
  const focus = usePreference(WS_FOCUS_KEY) === 'on';
  const layout: WorkspaceLayout = narrow || focus ? 'single' : storedLayout;
  // Focus mode covers the window, so the page behind it must not scroll: where scrollbars
  // always show (Windows, or macOS set that way) a long page's scrollbar would stay beside it.
  useEffect(() => {
    if (!focus) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = before; };
  }, [focus]);
  const ratio = parseRatio(usePreference(WS_RATIO_KEY));
  const grid = useRef<HTMLDivElement>(null);

  // The session: one picked on this page, unless the address has since named another;
  // then the address's; then the one last used for this task.
  const requestedTerm = params.get('term') ?? (taskId ? memory[taskId]?.term ?? null : null);
  const [pick, setPick] = useState<{ from: string | null; id: string | null }>({ from: requestedTerm, id: requestedTerm });
  const chosen = pick.from === requestedTerm ? pick.id : requestedTerm;
  const setChosen = useCallback((id: string | null) => setPick({ from: requestedTerm, id }), [requestedTerm]);
  const active = ordered.some(item => item.id === chosen) ? chosen : ordered[0]?.id ?? null;
  const activeItem = ordered.find(item => item.id === active) ?? null;
  const { shown, panels } = layoutPanels(ordered.map(item => item.id), active, layout);
  const empty = Math.max(0, panels - shown.length);
  const full = list.length + starting >= TERMINALS_PER_TASK;
  const multi = shown.length + empty > 1;

  useEffect(() => {
    rememberInUrl(taskId, active);
    if (!taskId) return;
    setPreference(taskKey(mode), taskId);
    // Remember the session for this task, and that it was used now; skipped when nothing
    // changed, so writing the preference does not run this again.
    const current = parseMemory(readStored(WS_MEMORY_KEY));
    const newest = recentTasks(current, new Set(Object.keys(current)), 1)[0];
    if (newest === taskId && (current[taskId]?.term ?? null) === active) return;
    saveTaskMemory(taskId, active ? { term: active } : {});
  }, [taskId, active, mode]);

  /** Opens another task as a new history entry, so Back returns to the previous one. */
  function chooseTask(id: string) {
    setNotice(null);
    if (id === taskId) return;
    navigation.push(`/terminals?task=${encodeURIComponent(id)}`, { scroll: false });
  }

  function chooseLayout(item: WorkspaceLayout) {
    setPreference(WS_LAYOUT_KEY, item);
    if (taskId) saveTaskMemory(taskId, { layout: item });
  }

  const select = useCallback((id: string) => {
    setChosen(id);
    focusScreen(id);
  }, [setChosen]);

  async function startShell() {
    const id = await create({ cols: 120, rows: 30 });
    if (id) select(id);
  }

  function togglePin(id: string) {
    const live = new Set(all.map(item => item.id).concat(list.map(item => item.id)));
    const next = pins.includes(id) ? pins.filter(pin => pin !== id) : [...pins, id];
    setPreference(WS_PINS_KEY, JSON.stringify(next.filter(pin => live.has(pin))));
  }

  // Alt+1–4 focus a session from anywhere on the page, even from inside a terminal.
  const appKey = useCallback((event: KeyboardEvent) => sessionShortcut(event) !== null, []);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      const index = sessionShortcut(event);
      if (index === null) return;
      const target = ordered[index];
      if (!target) return;
      event.preventDefault();
      select(target.id);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ordered, select]);

  // Panel placement: every terminal stays mounted (hidden when not shown), so changing
  // layout or session never redraws one from the server.
  const shownIndex = new Map(shown.map((id, index) => [id, index]));
  const sideRows = Math.max(1, shown.length - 1);
  const template: CSSProperties = (() => {
    const two = `minmax(0, ${ratio}fr) minmax(0, ${100 - ratio}fr)`;
    switch (layout) {
      case 'single': return { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'minmax(0, 1fr)' };
      case 'columns': return { gridTemplateColumns: two, gridTemplateRows: 'minmax(0, 1fr)' };
      case 'rows': return { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: two };
      case 'main': return shown.length > 1
        ? { gridTemplateColumns: two, gridTemplateRows: `repeat(${sideRows}, minmax(0, 1fr))` }
        : { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'minmax(0, 1fr)' };
      case 'grid': return { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gridTemplateRows: 'repeat(2, minmax(0, 1fr))' };
    }
  })();
  const place = (index: number): CSSProperties => {
    if (layout === 'main' && shown.length > 1) {
      return index === 0 ? { gridColumn: '1', gridRow: `1 / span ${sideRows}` } : { gridColumn: '2', gridRow: String(index) };
    }
    return { order: index };
  };
  const splitter = layout === 'columns' || (layout === 'main' && shown.length > 1) ? 'vertical' : layout === 'rows' ? 'horizontal' : null;
  const running = all.filter(item => item.status === 'running' && item.taskId !== taskId);
  const recent = recentTasks(memory, new Set(tasks.map(item => item.id)), 6)
    .filter(id => id !== taskId)
    .slice(0, 5)
    .map(id => tasks.find(item => item.id === id)!);
  const counts = sessionCounts(list);

  return (
    <div
      data-focus={focus ? 'on' : undefined}
      className={cn('flex min-h-0 flex-col bg-background', focus ? 'fixed inset-0 z-40' : 'h-[calc(100dvh-3.25rem)] lg:h-dvh')}
    >
      <h1 className="sr-only">{t('terminalWorkspace.title')}{task ? `: ${task.title}` : ''}</h1>

      {/* Toolbar: where you are, then layout and focus. */}
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2 lg:px-3">
        <SquareTerminal className="mr-1 size-4 shrink-0 text-muted-foreground max-sm:hidden" aria-hidden />
        <TaskPicker projects={projects} tasks={tasks} project={project} task={task} recent={recent} onChoose={chooseTask} />
        <span className="flex-1" />
        {task ? (
          <>
            {!narrow ? (
              <div role="group" aria-label={t('terminalWorkspace.layout')} className="flex items-center gap-0.5 rounded-md bg-muted/60 p-0.5">
                {/* Single and Side by side are always here; the rarer layouts join only while chosen. */}
                {WORKSPACE_LAYOUTS.filter(item => PRIMARY_LAYOUTS.includes(item) || item === storedLayout).map(item => {
                  const Icon = LAYOUT_ICON[item];
                  const pressed = storedLayout === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={pressed}
                      aria-label={LAYOUT_LABEL[item]}
                      title={LAYOUT_LABEL[item]}
                      disabled={focus}
                      onClick={() => chooseLayout(item)}
                      className={cn('grid h-6 w-7 place-items-center rounded outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40', pressed ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
                    >
                      <Icon className="size-3.5" aria-hidden />
                    </button>
                  );
                })}
                <MoreMenu label="More layouts" compact>
                  {WORKSPACE_LAYOUTS.filter(item => !PRIMARY_LAYOUTS.includes(item)).map(item => {
                    const Icon = LAYOUT_ICON[item];
                    return (
                      <DropdownMenuItem key={item} disabled={focus} onSelect={() => chooseLayout(item)}>
                        <Icon aria-hidden />{LAYOUT_LABEL[item]}
                        {storedLayout === item ? <Check className="ml-auto" aria-label="Current" /> : null}
                      </DropdownMenuItem>
                    );
                  })}
                </MoreMenu>
              </div>
            ) : null}
            <button
              type="button"
              aria-pressed={focus}
              onClick={() => setPreference(WS_FOCUS_KEY, focus ? 'off' : 'on')}
              aria-label={focus ? t('terminalWorkspace.leaveFocus') : t('terminalWorkspace.focus')}
              title={focus ? t('terminalWorkspace.leaveFocus') : t('terminalWorkspace.focus')}
              className={cn(ICON_BUTTON, 'size-8')}
            >
              {focus ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
            </button>
            <Link href={`/tasks/${encodeURIComponent(task.id)}`} title={t('terminalWorkspace.conversationTitle')} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <MessagesSquare className="size-4" aria-hidden />
              <span className="max-xl:sr-only">{t('terminalWorkspace.conversation')}</span>
            </Link>
          </>
        ) : null}
      </div>

      {notice ? (
        <div role="status" className="flex h-8 shrink-0 items-center gap-2 border-b bg-warning/10 px-3 text-xs">
          <Info className="size-3.5 shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t(notice === 'task-unavailable' ? 'terminalWorkspace.taskUnavailable' : 'terminalWorkspace.projectUnavailable')}{task ? ` ${t('terminalWorkspace.showingLast', { task: task.title })}` : ''}</span>
          <button type="button" onClick={() => setNotice(null)} className="rounded px-1 underline outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('terminalWorkspace.dismiss')}</button>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="flex h-8 shrink-0 items-center gap-2 border-b bg-destructive/10 px-3 text-xs">
          <StateDot state="error" />
          <span className="font-medium">{stateLabel('error')}:</span>
          <span className="min-w-0 flex-1 truncate" title={error}>{error}</span>
          <button type="button" onClick={() => setError(null)} className="rounded px-1 underline outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('terminalWorkspace.dismiss')}</button>
        </div>
      ) : null}

      {/* Tab strip: the task's sessions, pinned first, then the new-session button. */}
      {task ? (
        <div className="flex h-10 min-w-0 shrink-0 items-center gap-1 border-b bg-muted/30 px-1.5">
          <ul aria-label={t('terminalWorkspace.sessions')} className="flex min-w-0 items-center gap-1">
            {ordered.map((item, index) => (
              <SessionTab
                key={item.id}
                item={item}
                state={sessionState(item, connection)}
                active={item.id === active}
                visible={shownIndex.has(item.id)}
                pinned={pins.includes(item.id)}
                shortcut={index < 4 ? index : null}
                onSelect={() => select(item.id)}
                onRename={title => rename(item.id, title)}
                onPin={() => togglePin(item.id)}
                onStop={() => void stop(item.id)}
                onClose={() => void close(item.id)}
              />
            ))}
            {Array.from({ length: starting }, (_, index) => (
              <li key={`starting-${index}`} className="flex h-8 items-center gap-2 px-2.5 text-xs text-muted-foreground">
                <StateDot state="starting" />{stateLabel('starting')}…
              </li>
            ))}
          </ul>
          {/* With no terminal yet, the stage holds the one New terminal action. */}
          {list.length === 0 && starting === 0 ? null : <NewSessionButton onShell={() => void startShell()} disabled={full} running={running} />}
        </div>
      ) : null}

      {/* Stage */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/30 p-1.5">
        {!task ? (
          <NoTask key={resolved.projectId ?? 'none'} projects={projects} tasks={tasks} recent={recent} initialProject={resolved.projectId} onChoose={chooseTask} />
        ) : list.length === 0 && starting === 0 ? (
          <div className="grid flex-1 place-items-center rounded-lg border border-[var(--term-line)] bg-[var(--term-bg)] p-6 text-center text-[var(--term-fg)]">
            <div className="grid max-w-2xl justify-items-center gap-3">
              <SquareTerminal className="size-7 text-[var(--term-muted)]" aria-hidden />
              <p className="text-sm">{t('terminalWorkspace.none')}</p>
              <p className="max-w-full truncate font-mono text-xs text-[var(--term-muted)]" title={project?.root}>{project?.root}</p>
              <button type="button" onClick={() => void startShell()} disabled={full} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--term-accent)] px-3 text-sm font-medium text-[#0b0e14] outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                <SquareTerminal className="size-4" aria-hidden />{t('terminalWorkspace.startShell')}
              </button>
            </div>
          </div>
        ) : (
          <div ref={grid} className="relative grid min-h-0 flex-1 gap-1.5" style={template}>
            {list.map(item => {
              const index = shownIndex.get(item.id);
              const state = sessionState(item, connection);
              const isActive = item.id === active;
              return (
                <div
                  key={item.id}
                  hidden={index === undefined}
                  style={index === undefined ? undefined : place(index)}
                  data-session={item.id}
                  className={cn(
                    'group/pane flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-[var(--term-bg)] transition-colors',
                    isActive && multi ? 'border-[var(--term-line-strong)] focus-within:border-[var(--term-accent)]' : 'border-[var(--term-line)]',
                  )}
                >
                  {/* In a single panel the tab already names the session, so the pane has no header. */}
                  {multi ? (
                    <div className={cn('flex h-7 shrink-0 items-center gap-2 border-b border-[var(--term-line)] bg-[var(--term-head)] px-2 text-xs text-[var(--term-muted)]', isActive && 'shadow-[inset_0_2px_0_var(--term-accent)]')}>
                      <StateDot state={state} />
                      <button type="button" onClick={() => select(item.id)} className={cn('min-w-0 truncate rounded outline-none focus-visible:ring-2 focus-visible:ring-ring', isActive && 'text-[var(--term-fg)]')}>{item.title}</button>
                      {state !== 'running' ? <span className="shrink-0">{stateLabel(state, item)}</span> : null}
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={() => { setChosen(item.id); setPreference(WS_FOCUS_KEY, 'on'); focusScreen(item.id); }}
                        aria-label={t('terminalWorkspace.maximize', { title: item.title })}
                        title={t('terminalWorkspace.maximize', { title: item.title })}
                        className="inline-grid size-5 place-items-center rounded opacity-0 outline-none group-hover/pane:opacity-100 hover:text-[var(--term-fg)] focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Maximize2 className="size-3" aria-hidden />
                      </button>
                    </div>
                  ) : null}
                  <TerminalView
                    id={item.id}
                    title={item.title}
                    hidden={false}
                    attach={router.attach}
                    appKey={appKey}
                    onFocus={() => { if (chosen !== item.id) setChosen(item.id); }}
                    className="min-h-0 min-w-0 flex-1 overflow-hidden"
                  />
                </div>
              );
            })}
            {Array.from({ length: empty }, (_, index) => (
              <div key={`empty-${index}`} style={{ order: shown.length + index }} className="grid min-h-0 place-items-center rounded-md border border-dashed border-[var(--term-line-strong)] bg-[var(--term-bg)] p-3 text-center">
                <div className="grid justify-items-center gap-2">
                  <p className="text-xs text-[var(--term-muted)]">{t('terminalWorkspace.emptyPanel')}</p>
                  <button type="button" onClick={() => void startShell()} disabled={full} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--term-line-strong)] px-2 text-xs font-medium text-[var(--term-fg)] outline-none hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                    <Plus className="size-3.5" aria-hidden />{t('terminalWorkspace.startShellHere')}
                  </button>
                </div>
              </div>
            ))}
            {splitter ? <Splitter orientation={splitter} ratio={ratio} container={grid} onChange={value => setPreference(WS_RATIO_KEY, String(value))} /> : null}
          </div>
        )}
      </div>

      <StatusBar connection={task ? connection : null} counts={task ? counts : null} cwd={activeItem?.cwd ?? project?.root ?? null}>
        <KeyboardHelp shortcuts={[
          { keys: 'Alt+1–4', action: t('terminalWorkspace.keySwitch') },
          { keys: 'Stop', action: t('terminalWorkspace.keyStop') },
          { keys: 'Close', action: t('terminalWorkspace.keyClose') },
          { keys: '…', action: t('terminalWorkspace.keyOther') },
        ]} />
        <span title={t('terminalWorkspace.note')} className="flex items-center gap-1">
          <Info className="size-3" aria-hidden />
          <span>{t('terminalWorkspace.notSandbox')}</span>
        </span>
      </StatusBar>
    </div>
  );
}
