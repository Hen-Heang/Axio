import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { phaseTitle } from '@ax-harness/core';
import { CopyButton } from '@/components/copy-button';
import { Denied } from '@/components/denied';
import { Disclosure } from '@/components/disclosure';
import { NewTaskForm } from '@/components/new-task-form';
import { EmptyState, PageBody, PageHeader, Section } from '@/components/page';
import { StackEvidenceView } from '@/components/stack-evidence';
import { isActive, RowList, TaskRow } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { stackEvidence } from '@/lib/server/evidence';
import { pageAccess, store, work } from '@/lib/server/context';
import { OtherMode } from '@/components/other-mode';
import { pageOtherMode } from '@/lib/server/work/scope';
import { ProjectScope } from '@/components/work/project-scope';
import { ProjectActions } from '@/components/project-actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Project' };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const project = await store().getProject((await params).id);
  if (!project) notFound();
  const owner = await pageOtherMode(project.id);
  if (owner) return <OtherMode owner={owner} what="This project" />;
  const [{ tasks, unreadable }, evidence, workProjects] = await Promise.all([store().listTasks(project.id), stackEvidence(project.root), work().workProjects()]);
  const sorted = [...tasks].sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || b.updatedAt.localeCompare(a.updatedAt));

  return (
    <>
      <PageHeader crumbs={[{ href: '/projects', label: 'Projects' }]} current={project.name} />
      <PageBody className="grid grid-cols-1 max-w-6xl gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="grid grid-cols-1 min-w-0 content-start gap-6">
          <div className="grid grid-cols-1 gap-1">
            <h1 className="text-xl font-semibold tracking-tight break-words">{project.name}</h1>
            <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
              <span className="min-w-0 font-mono break-all">{project.root}</span>
              <CopyButton value={project.root} label="Copy repository path" />
            </p>
          </div>

          <ProjectActions projectId={project.id} />

          <Section title="Tasks" id="tasks-heading">
            <Unreadable records={unreadable} />
            <Disclosure label="New task" title="New task" defaultOpen={tasks.length === 0}>
              <NewTaskForm projectId={project.id} />
            </Disclosure>
            {sorted.length === 0 ? (
              <EmptyState title="No tasks for this project yet." />
            ) : (
              <RowList label="Tasks">
                {sorted.map(task => <TaskRow key={task.id} task={task} phaseLabel={phaseTitle(task.phase)} />)}
              </RowList>
            )}
          </Section>
        </div>

        <aside aria-label="About this project" className="grid grid-cols-1 content-start gap-6 xl:border-l xl:pl-6">
          <Section title="Context" id="scope-heading">
            <ProjectScope projectId={project.id} work={workProjects.has(project.id)} />
          </Section>
          <Section title="Stack evidence" id="evidence-heading">
            <StackEvidenceView evidence={evidence} />
          </Section>
        </aside>
      </PageBody>
    </>
  );
}
