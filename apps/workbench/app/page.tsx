import Link from 'next/link';
import { ArrowRight, ListTodo, MessagesSquare } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { AddProjectButton } from '@/components/add-project-dialog';
import { Denied } from '@/components/denied';
import { HomeComposer } from '@/components/home-composer';
import { PageBody, PageHeader, Section } from '@/components/page';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { isActive } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { formatWhen } from '@/lib/format';
import { homeFeed, type FeedEntry } from '@/lib/home-feed';
import { groups, pageAccess, store, work } from '@/lib/server/context';
import { myProjects } from '@/lib/server/my-projects';
import { MyProjects } from '@/components/my-projects';
import { providerStatus, templateSummaries, workflowSummaries } from '@/lib/server/workspace';
import { trdRow } from '@/lib/server/work/rows';
import { groupContext } from '@/lib/server/group-context';
import { pageFilter } from '@/lib/server/work/scope';
import { MyTrds } from '@/components/work/my-trds';
import { HomeRunning } from '@/components/running-list';

export const dynamic = 'force-dynamic';

const linkClass = 'inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';
const ROW = 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-2 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

function entryHref(entry: FeedEntry): string {
  return entry.sessionId ? `/tasks/${entry.taskId}?session=${entry.sessionId}` : `/tasks/${entry.taskId}`;
}

/** What waits for the person: each row opens the session (or task) that needs them. */
function AttentionList({ entries }: { entries: FeedEntry[] }) {
  return (
    <ul aria-label="Needs attention" className="divide-y divide-border/60">
      {entries.map(entry => (
        <li key={`${entry.kind}:${entry.taskId}:${entry.sessionId ?? ''}`}>
          <Link href={entryHref(entry)} className={ROW}>
            <SessionStatusIndicator status={entry.status} />
            <span className="grid min-w-0">
              <span className="truncate text-sm font-medium">{entry.taskTitle}</span>
              <span className="truncate text-xs text-muted-foreground">
                <span className={cn(entry.status.kind === 'failed' && 'text-destructive', entry.status.kind === 'approval' && 'text-foreground')}>{entry.note}</span>
                {' · '}{entry.projectName}{entry.label ? ` · ${entry.label}` : ''}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap">
              {entry.sessionId ? 'Open session' : 'Open task'}<ArrowRight className="size-3.5" aria-hidden />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Recent tasks and conversations together; each row still says which one it is. */
function ContinueList({ entries }: { entries: FeedEntry[] }) {
  return (
    <ul aria-label="Continue working" className="divide-y divide-border/60">
      {entries.map(entry => {
        const conversation = entry.kind === 'conversation';
        const Kind = conversation ? MessagesSquare : ListTodo;
        return (
          <li key={`${entry.taskId}:${entry.sessionId ?? ''}`}>
            <Link href={entryHref(entry)} className={ROW}>
              <Kind className="size-4 text-muted-foreground" aria-hidden />
              <span className="grid min-w-0">
                <span className="truncate text-sm font-medium">
                  <span className="sr-only">{conversation ? 'Conversation: ' : 'Task: '}</span>{entry.taskTitle}
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <SessionStatusIndicator status={entry.status} showLabel={conversation} className="shrink-0" />
                  <span className="truncate">
                    {conversation ? '' : `${entry.note} · `}{entry.projectName}{entry.label ? ` · ${entry.label}` : ''}
                  </span>
                </span>
              </span>
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{formatWhen(entry.at)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Home: Quick Start, then what needs the person (only when something does), then what
 * they were working on. Everything listed is derived from the records; nothing here is
 * stored.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ project?: string | string[]; template?: string | string[]; new?: string | string[]; group?: string | string[]; workflow?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const { mode, keep } = await pageFilter();
  if (mode === 'work') return <WorkHome />;

  const [{ projects: allProjects, unreadable }, { tasks: allTasks, unreadable: unreadableTasks }, { sessions: allSessions }, templates, providers, groupList] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
    store().listSessions(),
    templateSummaries(),
    providerStatus(),
    groups().list(),
  ]);
  // Personal Home lists personal projects only; company projects live under Work.
  const projects = allProjects.filter(project => keep(project.id));
  const tasks = allTasks.filter(task => keep(task.projectId));
  const sessions = allSessions.filter(session => keep(session.projectId));
  const lastActivity = new Map<string, string>();
  for (const record of [...tasks, ...sessions]) {
    if ((lastActivity.get(record.projectId) ?? '') < record.updatedAt) lastActivity.set(record.projectId, record.updatedAt);
  }
  const rows = await myProjects({ projects: allProjects, groups: groupList.groups, keep, home: store().home, lastActivity });
  const feed = homeFeed(projects, tasks, sessions, new Map(templates.map(template => [template.id, template.title])));
  // Quick Start defaults to the project of the most recent work.
  const latest = [...feed.attention, ...feed.continue].sort((a, b) => b.at.localeCompare(a.at))[0];
  const latestProject = latest ? tasks.find(task => task.id === latest.taskId)?.projectId ?? null : tasks.filter(isActive)[0]?.projectId ?? null;

  // The sidebar's "New task in …" links name the project to start in.
  const params = await searchParams;
  const requested = params.project;
  const chosenProject = typeof requested === 'string' && projects.some(project => project.id === requested) ? requested : null;
  // The Prompt Library's "Use in a new session" names the template to start with.
  const chosenTemplate = typeof params.template === 'string' && templates.some(template => template.id === params.template) ? params.template : null;
  // A group's "Across the group" conversation: bounded context about its repositories.
  const chosenGroup = typeof params.group === 'string' && chosenProject ? groupList.groups.find(group => group.id === params.group) ?? null : null;
  const context = chosenGroup && chosenProject ? await groupContext(chosenGroup, new Map(allProjects.map(project => [project.id, project])), keep, store().home, chosenProject) : null;

  return (
    <>
      <PageHeader current="Home" />
      <PageBody width="reading" className="grid grid-cols-1 gap-10 lg:pt-10">
        <h1 className="sr-only">Home</h1>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />

        {/* With no project yet, an idea is the way in: it is planned before any folder exists. */}
        {projects.length === 0 ? (
          <div className="-mb-6 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>No projects yet. Describe an idea below to plan it, or add a folder you already have.</span>
            <AddProjectButton variant="outline" label="Add project" />
          </div>
        ) : null}
        <>
            <HomeComposer
              key={`${chosenProject ?? 'default'}:${chosenTemplate ?? ''}:${context?.groupId ?? ''}:${typeof params.workflow === 'string' ? params.workflow : ''}`}
              groupContext={context}
              projects={projects.map(({ id, name }) => ({ id, name }))}
              defaultProjectId={chosenProject ?? latestProject}
              explicitProject={chosenProject !== null}
              focusOnMount={params.new === '1'}
              initialTemplateId={chosenTemplate}
              templates={templates}
              providers={providers}
              workflows={workflowSummaries()}
              initialWorkflow={typeof params.workflow === 'string' ? params.workflow : null}
              allowIdea
            />

            {feed.attention.length > 0 ? (
              <Section title="Needs attention" id="attention-heading">
                <AttentionList entries={feed.attention} />
              </Section>
            ) : null}

            <Section
              title="Continue working"
              id="continue-heading"
              actions={<Link href="/tasks" className={linkClass}>View all{feed.openCount > feed.continue.length ? ` ${feed.openCount}` : ''} <ArrowRight className="size-3.5" aria-hidden /></Link>}
            >
              {feed.continue.length > 0 ? (
                <ContinueList entries={feed.continue} />
              ) : (
                <p className="text-sm text-muted-foreground">{feed.attention.length > 0 ? 'Nothing else open.' : 'No open tasks. Describe one above to start.'}</p>
              )}
            </Section>

            {rows.length > 0 ? <Section title="My projects" id="projects-heading" actions={<Link href="/projects" className={linkClass}>Manage projects <ArrowRight className="size-3.5" aria-hidden /></Link>}>
              {groupList.unreadable ? <p role="alert" className="mb-2 text-sm text-destructive">Project groups could not be read (groups.json). It was left as it is.</p> : null}
              <MyProjects rows={rows} />
            </Section> : null}

            <HomeRunning />
        </>
      </PageBody>
    </>
  );
}

/**
 * Work mode's Home: My TRDs. Lists what Axio already holds; nothing is fetched from
 * WE-ADP until the person presses Refresh.
 */
async function WorkHome() {
  const [{ records, unreadable }, status, { projects }, { tasks }] = await Promise.all([work().listRecords(), work().status(), store().listProjects(), store().listTasks()]);
  const byId = new Map(projects.map(project => [project.id, project]));
  const taskProjects = new Map(tasks.map(task => [task.id, task.projectId]));
  const matches = await work().matchAll(records);
  return (
    <MyTrds
      unreadable={unreadable}
      rows={records.map(record => trdRow(record, byId, matches.get(record.key), taskProjects))}
      state={status.state}
      message={status.message}
      demo={status.demo || status.source === 'demo'}
      configured={status.source !== 'none'}
      lastSyncedAt={status.sync.lastSyncedAt}
      syncError={status.sync.error}
    />
  );
}
