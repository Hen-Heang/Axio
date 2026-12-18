'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ChevronRight, Copy, FolderGit2, FolderOpen, MoreHorizontal, Plus, RotateCw, SquareTerminal } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { get } from '@/lib/client/api';
import { openAddProject } from '@/components/add-project-dialog';
import { LAST_PROJECT_KEY } from '@/lib/add-project';
import {
  filterTree, isExecuting, RECORDS_CHANGED, sessionStatusLabel, TASK_STATUS_LABEL,
  type TreeProject, type TreeSession, type TreeTask,
  splitTaskTitle,
} from '@/lib/workspace-tree';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { sessionStatus, status } from '@/lib/session-status';
import { orderSessions, parsePins, WS_PINS_KEY, type ListedSession } from '@/lib/terminal-session';
import { setPreference, TREE_KEY, usePreference } from './preferences';
import { RecentlyStopped, TerminalLink, useCurrentTerminal, useTerminalList } from './terminal-sessions';

/*
 * The tree is mounted twice (the sidebar and the narrow-screen drawer), and both reload on
 * the same events. They share one request while it is in flight.
 */
type TreeReply = Awaited<ReturnType<typeof get<{ projects: TreeProject[] }>>>;
let treeInFlight: Promise<TreeReply> | null = null;
function loadTree(): Promise<TreeReply> {
  treeInFlight ??= get<{ projects: TreeProject[] }>('/api/workspace').finally(() => { treeInFlight = null; });
  return treeInFlight;
}

/*
 * The sidebar's project tree: project → task → its AI sessions and its running terminals.
 * Records come from /api/workspace, terminals from /api/terminals; each session is listed
 * here once, and nowhere else in the sidebar. Statuses are the records' own values. It reloads on navigation, after
 * any change made in this window, when the window regains focus, and every few seconds
 * while a session is running. Which rows are open is a per-browser preference.
 *
 * Disclosure buttons rather than an ARIA tree: every row is an ordinary link, reached
 * with Tab, and each group says whether it is open.
 */

/** Below this many projects the tree is short enough to scan, so no filter is shown. */
const FILTER_FROM = 4;
const ROW = 'flex h-8 min-w-0 items-center gap-1.5 rounded-md pr-1 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring';
const LINK = 'flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring';
const CURRENT = 'bg-sidebar-accent font-medium text-sidebar-accent-foreground';
const IDLE = 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground';
const MAX_REMEMBERED = 200;
const POLL_MS = 4000;

type Overrides = Record<string, boolean>;

function readOverrides(raw: string | null): Overrides {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, open]) => typeof open === 'boolean')) as Overrides;
  } catch {
    return {};
  }
}

function Disclosure({ open, controls, label, onToggle }: { open: boolean; controls: string; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronRight className={cn('size-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
    </button>
  );
}

function SessionRow({ taskId, session, current }: { taskId: string; session: TreeSession; current: boolean }) {
  const kind = session.implementation ? 'Implementation' : session.provider === 'manual' ? 'Manual' : 'Claude Code';
  return (
    <li>
      <Link
        href={`/tasks/${taskId}?session=${session.id}`}
        aria-current={current ? 'page' : undefined}
        title={`${session.label} · ${kind} · ${session.turns} ${session.turns === 1 ? 'turn' : 'turns'} · ${sessionStatusLabel(session)}`}
        className={cn(ROW, 'pl-2', current ? CURRENT : IDLE)}
      >
        <SessionStatusIndicator status={sessionStatus(session)} decorative />
        <span className="min-w-0 flex-1 truncate">{session.label}</span>
        <span className={cn('shrink-0 text-xs', session.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
          {sessionStatusLabel(session)}
        </span>
      </Link>
    </li>
  );
}

function TaskRow({
  task, open, onToggle, currentTask, currentSession, terminals, currentTerminal, pins,
}: {
  task: TreeTask; open: boolean; onToggle: () => void; currentTask: string | null; currentSession: string | null;
  terminals: readonly ListedSession[]; currentTerminal: string | null; pins: readonly string[];
}) {
  const listId = useId();
  const nested = task.sessionCount > 0 || terminals.length > 0;
  const isCurrent = currentTask === task.id && !task.sessions.some(session => session.id === currentSession);
  const running = task.sessions.some(isExecuting);
  const finished = task.status === 'done' || task.status === 'abandoned';
  const { id: documentId, name } = splitTaskTitle(task.title);
  const awaiting = task.sessions.some(session => session.status === 'running' && session.provider === 'manual');
  const activityLabel = running ? null : awaiting ? 'Awaiting reply' : task.status !== 'open' ? TASK_STATUS_LABEL[task.status] : null;
  return (
    <li>
      <div className={cn(ROW, 'pr-0', documentId && 'h-auto min-h-8 items-start py-1', isCurrent ? CURRENT : IDLE)}>
        {nested ? (
          <Disclosure open={open} controls={listId} label={`Sessions for ${task.title}`} onToggle={onToggle} />
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
        <Link href={`/tasks/${task.id}`} aria-current={isCurrent ? 'page' : undefined} title={task.title} className={cn(LINK, finished && 'text-muted-foreground')}>
          {documentId ? (
            // Two lines: the task's own title, then its TRD number and what it is doing.
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-ko">{name}</span>
              <span className={cn('truncate text-xs font-normal', isCurrent ? 'text-sidebar-accent-foreground/80' : 'text-muted-foreground')}>
                <span className="font-mono">{documentId}</span>{activityLabel ? ` · ${activityLabel}` : ''}
              </span>
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
          )}
          {running ? (
            <SessionStatusIndicator status={status('running')} showLabel className="shrink-0 text-xs text-status-running" />
          ) : terminals.length > 0 ? (
            <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground tabular-nums" title={`${terminals.length} ${terminals.length === 1 ? 'terminal' : 'terminals'} open`}>
              <SquareTerminal className="size-3" aria-hidden />{terminals.length}<span className="sr-only"> {terminals.length === 1 ? 'terminal' : 'terminals'} open</span>
            </span>
          ) : task.status !== 'open' && !documentId ? (
            <span className={cn('shrink-0 text-xs', task.status === 'blocked' ? 'text-destructive' : 'text-muted-foreground')}>
              {TASK_STATUS_LABEL[task.status]}
            </span>
          ) : null}
        </Link>
      </div>
      {nested ? (
        // A closed list keeps its element (the button controls it) but not its rows: a long tree stays light.
        <ul id={listId} hidden={!open} aria-label={`Sessions for ${task.title}`} className="ml-3 grid grid-cols-1 gap-px border-l border-sidebar-border pl-1">
          {open ? <>
          {task.sessions.map(session => (
            <SessionRow key={session.id} taskId={task.id} session={session} current={currentSession === session.id && currentTask === task.id} />
          ))}
          {task.sessionCount > task.sessions.length ? (
            <li>
              <Link href={`/tasks/${task.id}`} className={cn(ROW, IDLE, 'pl-2 text-muted-foreground')}>
                All {task.sessionCount} sessions
              </Link>
            </li>
          ) : null}
          {terminals.map(row => (
            <li key={row.id}><TerminalLink row={row} current={currentTerminal === row.id} pinned={pins.includes(row.id)} /></li>
          ))}
          </> : null}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * A project's secondary actions. Only what Axio already does: start a session in it,
 * copy its folder path, open its page. Nothing here changes or removes a record.
 */
function ProjectMenu({ project }: { project: TreeProject }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  function dismiss(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  }

  function onKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(true); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
    else if (event.key === 'Home') { event.preventDefault(); items[0]?.focus(); }
    else if (event.key === 'End') { event.preventDefault(); items.at(-1)?.focus(); }
    else if (event.key === 'Tab') setOpen(false);
  }

  async function copyPath() {
    if (!project.root) return;
    try {
      await navigator.clipboard.writeText(project.root);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard refused: the path is still on the project's page.
    }
    dismiss(true);
  }

  const ITEM = 'flex h-8 w-full items-center gap-2 rounded px-2 text-left text-[0.8125rem] outline-none hover:bg-muted focus-visible:bg-muted';
  return (
    <div className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={copied ? `Path of ${project.name} copied` : `Actions for ${project.name}`}
        title={copied ? 'Path copied' : `Actions for ${project.name}`}
        onClick={() => setOpen(value => !value)}
        className={cn(
          'grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:opacity-100',
          open || copied ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
        )}
      >
        <MoreHorizontal className="size-3.5" aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={`Actions for ${project.name}`}
          onKeyDown={onKey}
          className="absolute top-full right-0 z-40 mt-1 grid w-44 gap-px rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <Link role="menuitem" href={`/?project=${encodeURIComponent(project.id)}`} onClick={() => dismiss(false)} className={ITEM}>
            <Plus className="size-3.5" aria-hidden />New session
          </Link>
          {project.root ? (
            <button role="menuitem" type="button" onClick={() => void copyPath()} className={ITEM}>
              <Copy className="size-3.5" aria-hidden />Copy path
            </button>
          ) : null}
          <Link role="menuitem" href={`/projects/${encodeURIComponent(project.id)}`} onClick={() => dismiss(false)} className={ITEM}>
            <FolderOpen className="size-3.5" aria-hidden />Open project
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function ProjectRow({
  project, isOpen, toggle, currentProject, currentTask, currentSession, running, currentTerminal, pins,
}: {
  project: TreeProject;
  isOpen: (id: string, fallback: boolean) => boolean;
  toggle: (id: string, fallback: boolean) => void;
  currentProject: string | null;
  currentTask: string | null;
  currentSession: string | null;
  running: ReadonlyMap<string, ListedSession[]>;
  currentTerminal: string | null;
  pins: readonly string[];
}) {
  const listId = useId();
  // A project or task starts open when it holds the current page or a running terminal.
  const holdsCurrent = currentProject === project.id || project.tasks.some(task => task.id === currentTask || running.has(task.id));
  const open = isOpen(project.id, holdsCurrent);
  const isCurrent = currentProject === project.id;
  return (
    <li>
      <div className={cn(ROW, 'group pr-0', isCurrent ? CURRENT : IDLE)}>
        <Disclosure open={open} controls={listId} label={`Tasks in ${project.name}`} onToggle={() => toggle(project.id, holdsCurrent)} />
        <Link href={`/projects/${project.id}`} aria-current={isCurrent ? 'page' : undefined} title={project.name} className={LINK}>
          <span className="min-w-0 flex-1 truncate">{project.name}</span>
          {project.openCount > 0 ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums" title={`${project.openCount} open`}>
              {project.openCount}<span className="sr-only"> open</span>
            </span>
          ) : null}
        </Link>
        <ProjectMenu project={project} />
      </div>
      <ul id={listId} hidden={!open} aria-label={`Tasks in ${project.name}`} className="ml-3 grid grid-cols-1 gap-px border-l border-sidebar-border pl-1">
        {!open ? null : project.tasks.length === 0 ? (
          <li className="px-2 py-1 text-xs text-muted-foreground">No tasks yet</li>
        ) : project.tasks.map(task => (
          <TaskRow
            key={task.id}
            task={task}
            open={isOpen(task.id, task.id === currentTask || running.has(task.id))}
            onToggle={() => toggle(task.id, task.id === currentTask || running.has(task.id))}
            currentTask={currentTask}
            currentSession={currentSession}
            terminals={running.get(task.id) ?? []}
            currentTerminal={currentTerminal}
            pins={pins}
          />
        ))}
        {open && project.taskCount > project.tasks.length ? (
          <li>
            <Link href={`/projects/${project.id}`} className={cn(ROW, IDLE, 'pl-2 text-muted-foreground')}>All {project.taskCount} tasks</Link>
          </li>
        ) : null}
      </ul>
    </li>
  );
}

export function ProjectTree() {
  const pathname = usePathname();
  const search = useSearchParams();
  const segments = pathname.split('/');
  const currentTask = segments[1] === 'tasks' && segments[2] ? decodeURIComponent(segments[2]) : null;
  const currentProject = segments[1] === 'projects' && segments[2] ? decodeURIComponent(segments[2]) : null;
  const currentSession = currentTask ? search.get('session') : null;

  const [tree, setTree] = useState<TreeProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const overrides = readOverrides(usePreference(TREE_KEY));
  const filterId = useId();
  const headingId = useId();
  const terminals = useTerminalList();
  const currentTerminal = useCurrentTerminal();
  const pins = parsePins(usePreference(WS_PINS_KEY));

  // A newer request supersedes an older one, so a slow reply never overwrites a fresh one.
  const sequence = useRef(0);
  const load = useCallback(() => {
    const request = ++sequence.current;
    void loadTree().then(reply => {
      if (request !== sequence.current) return;
      if (reply.ok) setTree(reply.data.projects);
      setFailed(!reply.ok);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load, pathname, currentSession]);

  useEffect(() => {
    const reload = () => load();
    window.addEventListener(RECORDS_CHANGED, reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener(RECORDS_CHANGED, reload);
      window.removeEventListener('focus', reload);
    };
  }, [load]);

  // Only a program that is executing changes records on its own; a manual turn waits for a person.
  const running = useMemo(() => tree?.some(project => project.tasks.some(task => task.sessions.some(isExecuting))) ?? false, [tree]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, load]);

  // The project of the page being shown becomes Home's default project.
  const activeProject = currentProject ?? (currentTask ? tree?.find(project => project.tasks.some(task => task.id === currentTask))?.id ?? null : null);
  useEffect(() => {
    if (activeProject && tree?.some(project => project.id === activeProject)) setPreference(LAST_PROJECT_KEY, activeProject);
  }, [activeProject, tree]);

  const filtering = query.trim() !== '';
  const isOpen = (id: string, fallback: boolean) => filtering || (overrides[id] ?? fallback);
  const toggle = (id: string, fallback: boolean) => {
    const next = { ...overrides, [id]: !(overrides[id] ?? fallback) };
    const entries = Object.entries(next);
    setPreference(TREE_KEY, JSON.stringify(Object.fromEntries(entries.slice(-MAX_REMEMBERED))));
  };

  const shown = tree ? filterTree(tree, query) : [];
  // Running terminals by task, pinned first. A terminal whose task is not in the tree (an
  // older or finished task, or one no longer registered) is listed after it, never dropped.
  const terminalsByTask = new Map<string, ListedSession[]>();
  for (const row of terminals ?? []) {
    if (row.status !== 'running') continue;
    terminalsByTask.set(row.taskId, [...(terminalsByTask.get(row.taskId) ?? []), row]);
  }
  for (const [taskId, rows] of terminalsByTask) terminalsByTask.set(taskId, orderSessions(rows, pins));
  const inTree = new Set((tree ?? []).flatMap(project => project.tasks.map(task => task.id)));
  const elsewhere = [...terminalsByTask.entries()].filter(([taskId]) => !inTree.has(taskId)).flatMap(([, rows]) => rows);

  return (
    <>
    <section aria-labelledby={headingId} className="mb-4 collapsed:hidden">
      <div className="mb-1 flex h-7 items-center gap-1 pl-2">
        <h2 id={headingId} className="flex-1">
          <Link
            href="/projects"
            className="rounded-sm text-xs font-medium tracking-wide text-muted-foreground uppercase underline-offset-2 outline-none hover:text-sidebar-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            title="Manage projects"
          >
            Projects
          </Link>
        </h2>
        <button
          type="button"
          data-add-project-trigger
          onClick={openAddProject}
          aria-label="Add project"
          title="Add project"
          className="grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>

      {failed && !tree ? (
        <div className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
          <span className="flex-1">Projects could not be loaded.</span>
          <button type="button" onClick={load} aria-label="Retry loading projects" className="grid size-6 place-items-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCw className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : tree === null ? (
        <p className="px-2 text-xs text-muted-foreground" aria-live="polite">Loading projects…</p>
      ) : tree.length === 0 ? (
        <button type="button" onClick={openAddProject} className={cn(ROW, IDLE, 'w-full px-2 text-muted-foreground')}>
          <FolderGit2 className="size-3.5" aria-hidden />Add your first project
        </button>
      ) : (
        <>
          {/* The filter earns its place only once the tree is long enough to need it. */}
          {(tree?.length ?? 0) >= FILTER_FROM || filtering ? <><label htmlFor={filterId} className="sr-only">Filter projects, tasks and sessions</label>
          <input
            id={filterId}
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); } }}
            placeholder="Filter"
            autoComplete="off"
            className="mb-1 h-8 w-full rounded-md bg-background/50 px-2 text-[0.8125rem] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          /></> : null}
          {shown.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground" role="status">No matches for “{query.trim()}”.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-px">
              {shown.map(project => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  isOpen={isOpen}
                  toggle={toggle}
                  currentProject={currentProject}
                  currentTask={currentTask}
                  currentSession={currentSession}
                  running={terminalsByTask}
                  currentTerminal={currentTerminal}
                  pins={pins}
                />
              ))}
            </ul>
          )}
          {elsewhere.length > 0 && !filtering ? (
            <ul aria-label="Terminals of other tasks" className="mt-1 grid grid-cols-1 gap-px">
              {elsewhere.map(row => (
                <li key={row.id}><TerminalLink row={row} current={currentTerminal === row.id} pinned={pins.includes(row.id)} showTask /></li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
    {terminals ? <RecentlyStopped rows={terminals} pins={pins} /> : null}
    </>
  );
}
