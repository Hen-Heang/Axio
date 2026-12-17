import Link from 'next/link';
import type { Metadata } from 'next';
import { phaseTitle } from '@ax-harness/core';
import { cn } from '@ax-harness/reference/lib/utils';
import { Denied } from '@/components/denied';
import { EmptyState, PageBody, PageHeader, StatusIndicator, type StatusTone } from '@/components/page';
import { Unreadable } from '@/components/unreadable';
import { formatWhen } from '@/lib/format';
import { pageAccess, sessions, store } from '@/lib/server/context';
import { pageFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'History' };

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  running: { label: 'Running', tone: 'running' },
  idle: { label: 'Ready', tone: 'success' },
  failed: { label: 'Last turn failed', tone: 'danger' },
  cancelled: { label: 'Stopped', tone: 'neutral' },
};

const ASSISTANT: Record<string, string> = { manual: 'Manual', 'claude-code': 'Claude Code' };

/** Today, Yesterday, Previous 7 days, Older: by the local calendar day the session last changed. */
function dayGroup(iso: string, now = new Date()): 'Today' | 'Yesterday' | 'Previous 7 days' | 'Older' {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = new Date(iso).getTime();
  if (at >= start) return 'Today';
  if (at >= start - 86_400_000) return 'Yesterday';
  if (at >= start - 7 * 86_400_000) return 'Previous 7 days';
  return 'Older';
}
const GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const;

function filterHref(next: { project?: string | null; assistant?: string | null }): string {
  const params = new URLSearchParams();
  if (next.project) params.set('project', next.project);
  if (next.assistant) params.set('assistant', next.assistant);
  const query = params.toString();
  return query ? `/sessions?${query}` : '/sessions';
}

const CHIP = 'inline-flex h-control-compact items-center rounded-md px-2.5 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring';

/**
 * History: every AI conversation in the current mode, newest first, grouped by day, to
 * get back into one quickly. Filters are links, so a filtered view can be bookmarked.
 */
export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ project?: string | string[]; assistant?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const { keep } = await pageFilter();
  const [{ sessions: everySession, unreadable }, { tasks }, { projects }] = await Promise.all([store().listSessions(), store().listTasks(), store().listProjects()]);
  // History lists the current mode's conversations only.
  const all = everySession.filter(session => keep(session.projectId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const running = sessions().running();
  const titles = new Map(tasks.map(task => [task.id, task.title]));
  const projectNames = new Map(projects.map(project => [project.id, project.name]));

  const params = await searchParams;
  const project = typeof params.project === 'string' && projectNames.has(params.project) ? params.project : null;
  const assistant = typeof params.assistant === 'string' && params.assistant in ASSISTANT ? params.assistant : null;
  const shown = all.filter(session => (!project || session.projectId === project) && (!assistant || session.provider === assistant));
  const usedProjects = [...new Set(all.map(session => session.projectId))].filter(id => projectNames.has(id));
  const usedAssistants = [...new Set(all.map(session => session.provider))].filter(id => id in ASSISTANT);
  const now = new Date();

  return (
    <>
      <PageHeader title current="History" actions={<span className="text-body-sm text-muted-foreground">{running ? 'One conversation is running' : 'Nothing running'}</span>} />
      <PageBody width="wide" className="grid grid-cols-1 content-start gap-6">
        <Unreadable records={unreadable} />
        {all.length === 0 ? (
          <EmptyState title="No conversations yet">
            <p>Open a task and start a session; it is listed here.</p>
          </EmptyState>
        ) : (
          <>
            {usedProjects.length > 1 || usedAssistants.length > 1 ? (
              <nav aria-label="Filter history" className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {usedProjects.length > 1 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-meta text-muted-foreground">Project</span>
                    <Link href={filterHref({ assistant })} aria-current={!project ? 'true' : undefined} className={cn(CHIP, !project ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted/60')}>All</Link>
                    {usedProjects.map(id => (
                      <Link key={id} href={filterHref({ project: id, assistant })} aria-current={project === id ? 'true' : undefined} className={cn(CHIP, project === id ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted/60')}>{projectNames.get(id)}</Link>
                    ))}
                  </div>
                ) : null}
                {usedAssistants.length > 1 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-meta text-muted-foreground">Assistant</span>
                    <Link href={filterHref({ project })} aria-current={!assistant ? 'true' : undefined} className={cn(CHIP, !assistant ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted/60')}>All</Link>
                    {usedAssistants.map(id => (
                      <Link key={id} href={filterHref({ project, assistant: id })} aria-current={assistant === id ? 'true' : undefined} className={cn(CHIP, assistant === id ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted/60')}>{ASSISTANT[id]}</Link>
                    ))}
                  </div>
                ) : null}
              </nav>
            ) : null}
            {shown.length === 0 ? <p className="text-sm text-muted-foreground">No conversation matches these filters.</p> : null}
            {GROUPS.map(group => {
              const rows = shown.filter(session => dayGroup(session.updatedAt, now) === group);
              if (rows.length === 0) return null;
              const id = `history-${group.replace(/\W+/g, '-').toLowerCase()}`;
              return (
                <section key={group} aria-labelledby={id} className="grid gap-1">
                  <h2 id={id} className="text-meta font-medium text-muted-foreground">{group}</h2>
                  <ul className="divide-y divide-border/60">
                    {rows.map(session => {
                      const status = STATUS[session.status] ?? { label: session.status, tone: 'neutral' as const };
                      return (
                        <li key={session.id}>
                          <Link
                            href={`/tasks/${session.taskId}?session=${session.id}`}
                            className="grid grid-cols-1 gap-1 rounded-md px-2 py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4"
                          >
                            <span className="grid min-w-0 gap-0.5">
                              <span className="text-ko truncate font-medium">{titles.get(session.taskId) ?? `Task ${session.taskId} (no longer readable)`}</span>
                              <span className="truncate text-body-sm text-muted-foreground">
                                {projectNames.get(session.projectId) ?? session.projectId} · {ASSISTANT[session.provider] ?? session.provider} · {phaseTitle(session.phase)} · {session.turns.length} {session.turns.length === 1 ? 'turn' : 'turns'}{session.result ? ' · has a result (unverified)' : ''}
                              </span>
                            </span>
                            <span className="flex items-center gap-4 text-body-sm">
                              <StatusIndicator tone={status.tone}>{status.label}</StatusIndicator>
                              <span className="text-muted-foreground tabular-nums">{formatWhen(session.updatedAt)}</span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </PageBody>
    </>
  );
}
