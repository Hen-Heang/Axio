import Link from 'next/link';
import type { Metadata } from 'next';
import { AddProjectButton } from '@/components/add-project-dialog';
import { CopyButton } from '@/components/copy-button';
import { Denied } from '@/components/denied';
import { EmptyState, PageBody, PageHeader, PageTitle } from '@/components/page';
import { isActive } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { shortPath } from '@/lib/format';
import { pageAccess, store } from '@/lib/server/context';
import { pageFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Projects' };

export default async function ProjectsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects: all, unreadable }, { tasks, unreadable: unreadableTasks }, { keep }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
    pageFilter(),
  ]);
  const projects = all.filter(project => keep(project.id));
  const openCount = (projectId: string) => tasks.filter(task => task.projectId === projectId && isActive(task)).length;

  return (
    <>
      <PageHeader current="Projects" />
      <PageBody className="grid grid-cols-1 max-w-5xl gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PageTitle description="Local folders your tasks belong to. Adding one saves its path only.">
            Projects
          </PageTitle>
          <AddProjectButton />
        </div>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />

        {projects.length === 0 ? (
          <EmptyState title="No projects yet">Add a local folder to start tasks in it.</EmptyState>
        ) : (
          <ul aria-label="Registered projects" className="divide-y rounded-lg border">
            {projects.map(project => (
              <li key={project.id} className="flex min-w-0 items-center gap-2 pr-2">
                <Link
                  href={`/projects/${project.id}`}
                  className="grid grid-cols-1 min-w-0 flex-1 gap-0.5 px-3 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-medium">{project.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{openCount(project.id)} open</span>
                  </span>
                  <span className="truncate font-mono text-xs text-muted-foreground" title={project.root}>{shortPath(project.root)}</span>
                </Link>
                <CopyButton value={project.root} label={`Copy path of ${project.name}`} />
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}
