import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { phaseTitle, type TaskRecord } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { EmptyState, PageBody, PageHeader, PageTitle } from '@/components/page';
import { isActive, RowList, TaskRow } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { cn } from '@ax-harness/reference/lib/utils';
import { pageAccess, store } from '@/lib/server/context';
import { pageFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tasks' };

const STATUS_FILTERS = [
  { id: 'active', label: 'Active', test: isActive },
  { id: 'open', label: 'Open', test: (task: TaskRecord) => task.status === 'open' },
  { id: 'blocked', label: 'Blocked', test: (task: TaskRecord) => task.status === 'blocked' },
  { id: 'done', label: 'Done', test: (task: TaskRecord) => task.status === 'done' },
  { id: 'abandoned', label: 'Abandoned', test: (task: TaskRecord) => task.status === 'abandoned' },
  { id: 'all', label: 'All', test: () => true },
] as const;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function FilterLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'inline-flex h-7 items-center rounded-md px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </Link>
  );
}

/** Every task across projects. Filters are plain links, so they work without script and can be bookmarked. */
export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const query = await searchParams;
  const status = STATUS_FILTERS.find(filter => filter.id === single(query['status'])) ?? STATUS_FILTERS[0];
  const projectId = single(query['project']);

  const { keep } = await pageFilter();
  const [{ projects: allProjects, unreadable }, { tasks: allTasks, unreadable: unreadableTasks }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
  ]);
  const projects = allProjects.filter(entry => keep(entry.id));
  const tasks = allTasks.filter(task => keep(task.projectId));
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  const project = projectId && projectName.has(projectId) ? projectId : undefined;
  const shown = tasks
    .filter(task => status.test(task) && (!project || task.projectId === project))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const href = (next: { status?: string; project?: string | undefined }) => {
    const params = new URLSearchParams();
    const s = next.status ?? status.id;
    if (s !== 'active') params.set('status', s);
    const p = 'project' in next ? next.project : project;
    if (p) params.set('project', p);
    const text = params.toString();
    return text ? `/tasks?${text}` : '/tasks';
  };

  return (
    <>
      <PageHeader current="Tasks" />
      <PageBody className="grid grid-cols-1 max-w-5xl gap-5">
        <PageTitle description="Every task across your registered projects. Create a task from its project.">Tasks</PageTitle>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />

        <div className="grid grid-cols-1 gap-2">
          <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
            {STATUS_FILTERS.map(filter => (
              <FilterLink key={filter.id} href={href({ status: filter.id })} active={filter.id === status.id}>{filter.label}</FilterLink>
            ))}
          </nav>
          {projects.length > 1 ? (
            <nav aria-label="Filter by project" className="flex flex-wrap gap-1">
              <FilterLink href={href({ project: undefined })} active={!project}>All projects</FilterLink>
              {projects.map(item => (
                <FilterLink key={item.id} href={href({ project: item.id })} active={item.id === project}>{item.name}</FilterLink>
              ))}
            </nav>
          ) : null}
        </div>

        <p className="text-xs text-muted-foreground" role="status">
          {shown.length} {shown.length === 1 ? 'task' : 'tasks'}{project ? ` in ${projectName.get(project)}` : ''}
        </p>

        {shown.length === 0 ? (
          <EmptyState title={tasks.length === 0 ? 'No tasks yet' : 'No tasks match these filters'}>
            {tasks.length === 0 ? <p>Open a project and create a task for it.</p> : <Link href="/tasks?status=all" className="underline underline-offset-4">Show all tasks</Link>}
          </EmptyState>
        ) : (
          <RowList label="Tasks">
            {shown.map(task => (
              <TaskRow key={task.id} task={task} phaseLabel={phaseTitle(task.phase)} projectName={projectName.get(task.projectId) ?? task.projectId} />
            ))}
          </RowList>
        )}
      </PageBody>
    </>
  );
}
