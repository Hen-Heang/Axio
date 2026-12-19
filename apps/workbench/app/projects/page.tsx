import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { PageBody, PageHeader, PageTitle } from '@/components/page';
import { NewGroupButton } from '@/components/new-group-dialog';
import { RepositoryManager, type ManagedRepository } from '@/components/repository-manager';
import { isActive } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { groups, pageAccess, repositories, store, work } from '@/lib/server/context';
import { pageFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Projects' };

/**
 * Projects: the repositories of the current mode. Connected ones are in use (Work: a TRD
 * is connected to them; Personal: registered), Available ones can be used, and Needs
 * attention lists missing folders and look-alikes. Discover searches only the folders the
 * person adds, on their click.
 */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects, unreadable }, { tasks, unreadable: unreadableTasks }, { mode, keep }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
    pageFilter(),
  ]);
  const service = repositories();
  const [{ rows }, index] = await Promise.all([service.rows(mode, keep), service.read()]);
  let inUse = new Set<string>();
  if (mode === 'work') {
    const [{ records }, mappings] = await Promise.all([work().listRecords(), work().work.getMappings()]);
    inUse = new Set([...records.map(record => record.local.projectId), ...Object.values(mappings.mappings).map(mapping => mapping.projectId)].filter((id): id is string => !!id));
  }
  const managed: ManagedRepository[] = rows.map(row => ({
    ...row,
    connected: !!row.projectId && (mode === 'personal' || inUse.has(row.projectId)),
    openTasks: row.projectId ? tasks.filter(task => task.projectId === row.projectId && isActive(task)).length : 0,
  }));
  const lastScan = index.lastScan[mode] ?? null;
  // Personal: a group can be made from the registered repositories no group holds yet.
  let ungrouped: { id: string; name: string }[] = [];
  if (mode === 'personal') {
    const grouped = new Set((await groups().list()).groups.flatMap(group => group.members.map(member => member.projectId)));
    ungrouped = projects.filter(project => keep(project.id) && !project.idea && !grouped.has(project.id)).map(({ id, name }) => ({ id, name }));
  }

  return (
    <>
      <PageHeader current="Projects" />
      <PageBody className="grid grid-cols-1 max-w-5xl gap-6">
        <PageTitle description={mode === 'work' ? 'Work repositories on this computer. Connect one to a TRD from the TRD itself.' : 'Local folders your tasks belong to. Adding one saves its path only.'}>
          Projects
        </PageTitle>
        {mode === 'personal' ? <div className="-mt-3 flex justify-end"><NewGroupButton projects={ungrouped} /></div> : null}
        <Unreadable records={[...unreadable, ...unreadableTasks]} />
        <RepositoryManager
          mode={mode}
          rows={managed}
          initialDiscover={(await searchParams).view === 'discover'}
          scan={{ folders: index.scanFolders.filter(folder => folder.mode === mode).map(({ path, addedAt }) => ({ path, addedAt })), lastScan, running: service.isRunning(mode) }}
        />
      </PageBody>
    </>
  );
}
