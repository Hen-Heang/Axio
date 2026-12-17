import { notFound } from 'next/navigation';
import { Denied } from '@/components/denied';
import { PageBody, PageHeader } from '@/components/page';
import { TrdWorkspace } from '@/components/work/trd-workspace';
import { pageAccess, store, work } from '@/lib/server/context';
import { OtherMode } from '@/components/other-mode';
import { pageMode } from '@/lib/server/work/mode';
import { taskChanges } from '@/lib/server/task-changes';
import { recordReadiness, recordReview, unresolvedReview } from '@/lib/server/work/service';
import { contextSections } from '@/lib/work/context';

export const dynamic = 'force-dynamic';

/**
 * One TRD: what WE-ADP says (requirement, criteria, review), the local repository it is
 * mapped to, and Axio's own verification. Opening its workspace creates an ordinary
 * task, so the conversation, terminals and changes are the ones every task has.
 */
export default async function TrdPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ view?: string }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  if ((await pageMode()) !== 'work') return <OtherMode owner="work" what="This TRD" />;
  const service = work();
  const record = await service.get((await params).key);
  if (!record) notFound();

  const [{ projects }, suggested, status, workProjects, match] = await Promise.all([store().listProjects(), service.suggestedMapping(record), service.status(), service.workProjects(), service.match(record)]);
  const project = record.local.projectId ? projects.find(entry => entry.id === record.local.projectId) ?? null : null;
  const changes = project ? await taskChanges(project, store().home) : null;
  const repository = project
    ? changes?.ok
      ? { available: true, branch: changes.snapshot.branch, changed: changes.snapshot.changes.length, more: changes.snapshot.hasMore }
      : { available: false, branch: null, changed: 0, more: false, reason: changes?.reason ?? 'root-unavailable' }
    : null;
  const taskExists = record.local.taskId ? (await store().getTask(record.local.taskId)).ok : false;

  return (
    <>
      <PageHeader crumbs={[{ href: '/', label: 'My TRDs' }]} current={record.externalId} />
      <PageBody className="mx-auto grid max-w-6xl grid-cols-1 gap-4">
        <TrdWorkspace
          record={record}
          readiness={recordReadiness(record)}
          unresolvedReview={unresolvedReview(record)}
          review={recordReview(record)}
          projects={projects.filter(entry => workProjects.has(entry.id)).map(({ id, name, root }) => ({ id, name, root }))}
          personal={projects.filter(entry => !workProjects.has(entry.id)).map(({ id, name, root }) => ({ id, name, root }))}
          project={project ? { id: project.id, name: project.name, root: project.root } : null}
          suggested={suggested}
          repository={repository}
          taskExists={taskExists}
          sourceActive={record.provider === 'manual' || (status.source === record.provider)}
          match={match}
          initialView={(await searchParams).view}
          sections={contextSections({ record, projectName: project?.name ?? null, branch: repository?.branch ?? null, changed: repository?.available ? repository.changed : null, review: recordReview(record), readiness: recordReadiness(record) })}
        />
      </PageBody>
    </>
  );
}
