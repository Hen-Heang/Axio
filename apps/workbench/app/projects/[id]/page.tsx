import { GitCommitPanel } from '@/components/git-commit';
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
import { ProjectPreview } from '@/components/project-preview';
import { ResumeCard } from '@/components/resume-card';
import { resumeView } from '@/lib/resume';
import { reviewState, visiblePath } from '@/lib/server/task-review';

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
  const resume = await resumeFor(project.id, sorted.filter(task => task.status === 'open' || task.status === 'blocked'));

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

          <ProjectActions projectId={project.id} embedPreview={!workProjects.has(project.id)} />
          {workProjects.has(project.id) || project.idea ? null : <ProjectPreview projectId={project.id} staticOnly />}

          {resume ? <ResumeCard view={resume} projectId={project.id} /> : null}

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

          {workProjects.has(project.id) ? null : <GitCommitPanel projectId={project.id} projectName={project.name} root={project.root} />}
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

/**
 * The most recent conversation among the project's open tasks, with what Git says now and
 * the task's recorded check run. One Git read, the same the task page makes; nothing runs.
 */
async function resumeFor(projectId: string, open: { id: string }[]) {
  if (open.length === 0) return null;
  const { sessions } = await store().listSessions();
  const openIds = new Set(open.map(task => task.id));
  const latest = sessions
    .filter(session => session.projectId === projectId && openIds.has(session.taskId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!latest) return null;
  const state = await reviewState(store(), latest.taskId, { display: true });
  if (!state.ok) return null;
  const { task, worktree, run, review } = state.value;
  return resumeView({
    task: { id: task.id, title: task.title, status: task.status },
    session: { id: latest.id, provider: latest.provider, status: latest.status, turns: latest.turns.length, updatedAt: latest.updatedAt },
    worktree: worktree ? { branch: worktree.branch, changed: worktree.files.filter(file => visiblePath(file.path)).length } : null,
    baselineBranch: review.baseline?.snapshot.branch ?? null,
    run: run.state === 'attached'
      ? { state: 'attached', finalStatus: run.run.record.finalStatus ?? null, current: run.run.current }
      : { state: run.state === 'unavailable' ? 'unavailable' : 'none' },
  });
}
