import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Denied } from '@/components/denied';
import { TerminalWorkspace } from '@/components/terminal-workspace';
import { pageAccess, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Terminal' };

/**
 * The Terminal workspace: a task's terminals at full size. The page reads only the
 * registered projects and tasks (names, ids, roots) to fill the pickers; terminals and
 * their output come from the same token-checked /api/terminals routes as the task page.
 * Opening it starts nothing.
 */
export default async function TerminalsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects }, { tasks }] = await Promise.all([store().listProjects(), store().listTasks()]);
  return (
    <Suspense fallback={null}>
      <TerminalWorkspace
        projects={projects.map(project => ({ id: project.id, name: project.name, root: project.root }))}
        tasks={tasks.map(task => ({ id: task.id, title: task.title, projectId: task.projectId }))}
      />
    </Suspense>
  );
}
