import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getState, phaseTitle } from '@ax-harness/core';
import { cn } from '@ax-harness/reference/lib/utils';
import { buttonVariants } from '@ax-harness/reference/components/ui/button';
import { Denied } from '@/components/denied';
import { HomeComposer } from '@/components/home-composer';
import { EmptyState, PageBody, PageHeader, PageTitle, Section } from '@/components/page';
import { checkTally, isActive, StatusBadge } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { formatWhen } from '@/lib/format';
import { homeFeed, type FeedEntry } from '@/lib/home-feed';
import { groupOf } from '@/lib/phase-groups';
import { pageAccess, store } from '@/lib/server/context';
import { providerStatus, templateSummaries } from '@/lib/server/workspace';

export const dynamic = 'force-dynamic';

const linkClass = 'inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

function entryHref(entry: FeedEntry): string {
  return entry.sessionId ? `/tasks/${entry.taskId}?session=${entry.sessionId}` : `/tasks/${entry.taskId}`;
}

function FeedList({ entries, label }: { entries: FeedEntry[]; label: string }) {
  return (
    <ul aria-label={label} className="divide-y rounded-lg border">
      {entries.map(entry => (
        <li key={`${entry.kind}:${entry.taskId}:${entry.sessionId ?? ''}`}>
          <Link
            href={entryHref(entry)}
            className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-0.5 px-3 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="min-w-0 truncate text-sm font-medium">{entry.taskTitle}</span>
            <span className={cn('text-xs whitespace-nowrap', entry.kind === 'turn-failed' || entry.kind === 'blocked' ? 'text-destructive' : 'text-muted-foreground')}>
              {entry.note}
            </span>
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {entry.projectName}{entry.label ? ` · ${entry.label}` : ''}
            </span>
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{formatWhen(entry.at)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Home starts work and answers "what was I doing?": the composer first, then what is
 * waiting for the person, the task worked on last (its own edits or its sessions'
 * turns, whichever is later), and their recent conversations.
 * Everything listed is derived from the records; nothing here is stored.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ project?: string | string[]; template?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects, unreadable }, { tasks, unreadable: unreadableTasks }, { sessions }, templates, providers] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
    store().listSessions(),
    templateSummaries(),
    providerStatus(),
  ]);
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  // Latest activity counts a session's turns as work on its task, as the sidebar tree does.
  const lastActive = new Map(tasks.map(task => [task.id, task.updatedAt]));
  for (const session of sessions) {
    if ((lastActive.get(session.taskId) ?? '') < session.updatedAt) lastActive.set(session.taskId, session.updatedAt);
  }
  const active = tasks.filter(isActive).sort((a, b) => lastActive.get(b.id)!.localeCompare(lastActive.get(a.id)!));
  const current = active[0];
  const feed = homeFeed(projects, tasks, sessions, new Map(templates.map(template => [template.id, template.title])));
  const latestSession = current ? sessions.filter(session => session.taskId === current.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : undefined;

  // The sidebar's "New task in …" links name the project to start in.
  const params = await searchParams;
  const requested = params.project;
  const chosenProject = typeof requested === 'string' && projects.some(project => project.id === requested) ? requested : null;
  // The Prompt Library's "Use in a new session" names the template to start with.
  const chosenTemplate = typeof params.template === 'string' && templates.some(template => template.id === params.template) ? params.template : null;

  return (
    <>
      <PageHeader current="Home" />
      <PageBody className="mx-auto grid max-w-3xl grid-cols-1 gap-8">
        <PageTitle description="Start a session, or pick up where you left off.">Home</PageTitle>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />

        {projects.length === 0 ? (
          <EmptyState title="Register a repository to start">
            <p className="mb-3">Axio records tasks against local repositories. It reads only known manifest files to describe a project, never source code.</p>
            <Link href="/projects" className={buttonVariants()}>Register a project</Link>
          </EmptyState>
        ) : (
          <>
            <HomeComposer
              key={`${chosenProject ?? 'default'}:${chosenTemplate ?? ''}`}
              projects={projects.map(({ id, name }) => ({ id, name }))}
              defaultProjectId={chosenProject ?? current?.projectId ?? null}
              initialTemplateId={chosenTemplate}
              templates={templates}
              providers={providers}
            />

            {feed.attention.length > 0 ? (
              <Section title="Needs you" id="attention-heading">
                <FeedList entries={feed.attention} label="Needs you" />
              </Section>
            ) : null}

            <Section
              title="Continue"
              id="continue-heading"
              actions={active.length > 1 ? <Link href="/tasks" className={linkClass}>All open tasks <ArrowRight className="size-3.5" aria-hidden /></Link> : undefined}
            >
              {current ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border p-4">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{projectName.get(current.projectId) ?? current.projectId}</p>
                      <p className="text-base font-semibold break-words">{current.title}</p>
                    </div>
                    <StatusBadge status={current.status} />
                  </div>
                  <p className="text-sm">
                    <span className="font-medium">{groupOf(current.phase)?.title}</span>
                    <span className="text-muted-foreground"> · {phaseTitle(current.phase)} · {checkTally(current)}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{getState(current.phase)?.description}</p>
                  <div>
                    <Link href={latestSession ? `/tasks/${current.id}?session=${latestSession.id}` : `/tasks/${current.id}`} className={buttonVariants()}>
                      {latestSession ? 'Continue conversation' : 'Open task'} <ArrowRight aria-hidden />
                    </Link>
                  </div>
                </div>
              ) : (
                <EmptyState title="No open tasks">
                  <p>Describe one above to start.</p>
                </EmptyState>
              )}
            </Section>

            {feed.recent.length > 0 ? (
              <Section
                title="Recent conversations"
                id="recent-heading"
                actions={<Link href="/sessions" className={linkClass}>All sessions <ArrowRight className="size-3.5" aria-hidden /></Link>}
              >
                <FeedList entries={feed.recent} label="Recent conversations" />
              </Section>
            ) : null}
          </>
        )}
      </PageBody>
    </>
  );
}
