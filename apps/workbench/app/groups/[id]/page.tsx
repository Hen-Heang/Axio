import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { GroupServices, type RunChoice } from '@/components/group-services';
import { GroupWorkspace } from '@/components/group-workspace';
import { OtherMode } from '@/components/other-mode';
import { PageBody, PageHeader } from '@/components/page';
import { groups, pageAccess, store } from '@/lib/server/context';
import { projectActions } from '@/lib/server/actions/project-actions';
import { groupView } from '@/lib/server/group-view';
import { isGroupId } from '@/lib/server/groups';
import { repoProfile } from '@/lib/server/repo-profile';
import { pageFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Project group' };

/** A Personal project group: its repositories, their roles, Git state and services. Personal mode only. */
export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  const { mode, keep } = await pageFilter();
  if (mode !== 'personal') return <OtherMode owner="personal" what="This project group" />;
  const id = (await params).id;
  if (!isGroupId(id)) notFound();
  const [group, { projects }, all] = await Promise.all([groups().get(id), store().listProjects(), groups().list()]);
  if (!group) notFound();
  const byId = new Map(projects.map(project => [project.id, project]));
  const view = groupView(group, byId, keep);
  const profiles = Object.fromEntries(await Promise.all(view.members.map(async member => [member.projectId, await repoProfile(member.root, store().home)] as const)));
  // The run commands each repository's metadata offers, with whether the person approved them. Runs nothing.
  const runChoices: Record<string, RunChoice[]> = Object.fromEntries(await Promise.all(view.members.map(async member => {
    const project = byId.get(member.projectId)!;
    const actions = await projectActions(project, store().home);
    const choices = actions.ok ? actions.actions.filter(action => action.service).map(action => ({ id: action.id, label: action.label, display: action.display, approved: action.approval === 'approved' })) : [];
    return [member.projectId, choices] as const;
  })));
  const grouped = new Set(all.groups.flatMap(entry => entry.members.map(member => member.projectId)));
  const available = projects.filter(project => keep(project.id) && !grouped.has(project.id)).map(project => ({ id: project.id, name: project.name }));

  return (
    <>
      <PageHeader crumbs={[{ href: '/', label: 'Home' }]} current={view.name} />
      <PageBody className="grid max-w-5xl grid-cols-1 gap-8">
        <GroupWorkspace group={view} profiles={profiles} available={available} services={<GroupServices group={view} runChoices={runChoices} />} />
      </PageBody>
    </>
  );
}
