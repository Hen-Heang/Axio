import Link from 'next/link';
import type { Metadata } from 'next';
import { AddProjectForm } from '@/components/add-project-form';
import { CopyButton } from '@/components/copy-button';
import { Denied } from '@/components/denied';
import { Disclosure } from '@/components/disclosure';
import { EmptyState, PageBody, PageHeader, PageTitle } from '@/components/page';
import { isActive } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { shortPath } from '@/lib/format';
import { pageAccess, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Projects' };

export default async function ProjectsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects, unreadable }, { tasks, unreadable: unreadableTasks }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
  ]);
  const openCount = (projectId: string) => tasks.filter(task => task.projectId === projectId && isActive(task)).length;

  return (
    <>
      <PageHeader current="Projects" />
      <PageBody className="grid grid-cols-1 max-w-5xl gap-6">
        <PageTitle description="Local repositories Axio records tasks for. Registering one stores its path and reads nothing inside it.">
          Projects
        </PageTitle>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />

        <Disclosure label="Register project" title="Register a project" defaultOpen={projects.length === 0}>
          <AddProjectForm />
        </Disclosure>

        {projects.length === 0 ? (
          <EmptyState title="No projects yet">Register a local repository to start tracking tasks for it.</EmptyState>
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
