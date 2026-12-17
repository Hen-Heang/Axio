import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Denied } from '@/components/denied';
import { TerminalWorkspace } from '@/components/terminal-workspace';
import { NoWorkRepository, OtherMode } from '@/components/other-mode';
import { pageAccess, store } from '@/lib/server/context';
import { pageFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Terminal' };

/**
 * The Terminal workspace: a task's terminals at full size. The page reads only the
 * registered projects and tasks (names, ids, roots) to fill the pickers; terminals and
 * their output come from the same token-checked /api/terminals routes as the task page.
 * Opening it starts nothing.
 */
export default async function TerminalsPage({ searchParams }: { searchParams: Promise<{ task?: string | string[]; project?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  // Only this mode's projects and tasks: a Personal task must never appear in Work mode,
  // even when this browser last used it (the remembered task is per mode as well).
  const [{ projects: allProjects }, { tasks: allTasks }, { mode, keep }] = await Promise.all([store().listProjects(), store().listTasks(), pageFilter()]);
  const projects = allProjects.filter(project => keep(project.id));
  const tasks = allTasks.filter(task => keep(task.projectId));
  // A direct URL naming the other mode's task or project says so, instead of opening it here.
  const query = await searchParams;
  const named = typeof query.task === 'string' ? allTasks.find(task => task.id === query.task)?.projectId
    : typeof query.project === 'string' ? allProjects.find(project => project.id === query.project)?.id : undefined;
  if (named && !keep(named)) return <OtherMode owner={mode === 'work' ? 'personal' : 'work'} what={typeof query.task === 'string' ? 'This task' : 'This project'} />;
  if (mode === 'work' && projects.length === 0) return <NoWorkRepository />;
  return (
    <Suspense fallback={null}>
      <TerminalWorkspace
        mode={mode}
        projects={projects.map(project => ({ id: project.id, name: project.name, root: project.root }))}
        tasks={tasks.map(task => ({ id: task.id, title: task.title, projectId: task.projectId }))}
      />
    </Suspense>
  );
}
