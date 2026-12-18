import type { WorkbenchProject } from '@ax-harness/core';
import type { ProjectGroup } from './groups';
import type { GroupMemberView, GroupView } from '../group-types';

export type { GroupMemberView, GroupView } from '../group-types';

/*
 * What Personal mode may see of a group. A repository moved to Work after it joined
 * stays recorded in groups.json (moving it back restores it) but is never shown, offered
 * to a conversation, started or read through the group while it belongs to Work.
 */

export function groupView(group: ProjectGroup, projects: ReadonlyMap<string, WorkbenchProject>, keep: (projectId: string) => boolean): GroupView {
  const members: GroupMemberView[] = [];
  for (const member of group.members) {
    const project = projects.get(member.projectId);
    if (!project || !keep(member.projectId)) continue;
    members.push({ projectId: member.projectId, role: member.role, name: project.name, root: project.root, service: member.service ? { ...member.service, dependsOn: [...member.service.dependsOn] } : null });
  }
  // A dependency on a member Personal cannot see is not shown (it is still recorded).
  const visible = new Set(members.map(member => member.projectId));
  for (const member of members) if (member.service) member.service.dependsOn = member.service.dependsOn.filter(id => visible.has(id));
  const shown = (id: string | null) => (id && members.some(member => member.projectId === id) ? id : null);
  return {
    id: group.id, name: group.name, members,
    primaryProjectId: shown(group.primaryProjectId) ?? members[0]?.projectId ?? null,
    previewProjectId: shown(group.previewProjectId),
    archived: group.archivedAt !== null,
    hidden: group.members.length - members.length,
    updatedAt: group.updatedAt,
  };
}
