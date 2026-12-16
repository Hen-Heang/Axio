'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronRight, FolderGit2, Plus, RotateCw, SquareTerminal } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { get } from '@/lib/client/api';
import {
  filterTree, isExecuting, RECORDS_CHANGED, sessionStatusLabel, TASK_STATUS_LABEL,
  type TreeProject, type TreeSession, type TreeTask,
} from '@/lib/workspace-tree';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { sessionStatus, status } from '@/lib/session-status';
import { orderSessions, parsePins, WS_PINS_KEY, type ListedSession } from '@/lib/terminal-session';
import { setPreference, TREE_KEY, usePreference } from './preferences';
import { RecentlyStopped, TerminalLink, useCurrentTerminal, useTerminalList } from './terminal-sessions';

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

const ROW = 'flex h-7 min-w-0 items-center gap-1.5 rounded-md pr-1 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring';
const LINK = 'flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring';
const CURRENT = 'bg-sidebar-accent font-medium text-sidebar-accent-foreground';
const IDLE = 'text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground';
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
        <span className={cn('shrink-0 text-[0.6875rem]', session.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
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
  return (
    <li>
      <div className={cn(ROW, 'pr-0', isCurrent ? CURRENT : IDLE)}>
        {nested ? (
          <Disclosure open={open} controls={listId} label={`Sessions for ${task.title}`} onToggle={onToggle} />
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
        <Link href={`/tasks/${task.id}`} aria-current={isCurrent ? 'page' : undefined} title={task.title} className={cn(LINK, finished && 'text-muted-foreground')}>
          <span className="min-w-0 flex-1 truncate">{task.title}</span>
          {running ? (
            <SessionStatusIndicator status={status('running')} showLabel className="shrink-0 text-[0.6875rem] text-status-running" />
          ) : terminals.length > 0 ? (
            <span className="flex shrink-0 items-center gap-0.5 text-[0.6875rem] text-muted-foreground tabular-nums" title={`${terminals.length} ${terminals.length === 1 ? 'terminal' : 'terminals'} open`}>
              <SquareTerminal className="size-3" aria-hidden />{terminals.length}<span className="sr-only"> {terminals.length === 1 ? 'terminal' : 'terminals'} open</span>
            </span>
          ) : task.status !== 'open' ? (
            <span className={cn('shrink-0 text-[0.6875rem]', task.status === 'blocked' ? 'text-destructive' : 'text-muted-foreground')}>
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
            <span className="shrink-0 text-[0.6875rem] text-muted-foreground tabular-nums" title={`${project.openCount} open`}>
              {project.openCount}<span className="sr-only"> open</span>
            </span>
          ) : null}
        </Link>
        <Link
          href={`/?project=${project.id}`}
          aria-label={`New task in ${project.name}`}
          title={`New task in ${project.name}`}
          className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:opacity-100"
        >
          <Plus className="size-3.5" aria-hidden />
        </Link>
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
    void get<{ projects: TreeProject[] }>('/api/workspace').then(reply => {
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
      <h2 id={headingId} className="mb-1 flex h-6 items-center px-2">
        <Link
          href="/projects"
          className="flex-1 rounded-sm text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring"
          title="Manage projects"
        >
          Projects
        </Link>
      </h2>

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
        <Link href="/projects" className={cn(ROW, IDLE, 'px-2 text-muted-foreground')}>
          <FolderGit2 className="size-3.5" aria-hidden />Register a project
        </Link>
      ) : (
        <>
          <label htmlFor={filterId} className="sr-only">Filter projects, tasks and sessions</label>
          <input
            id={filterId}
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); } }}
            placeholder="Filter"
            autoComplete="off"
            className="mb-1 h-7 w-full rounded-md border border-sidebar-border bg-background/60 px-2 text-[0.8125rem] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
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
