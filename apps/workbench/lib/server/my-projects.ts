import type { WorkbenchProject } from '@ax-harness/core';
import type { ProjectGroup } from './groups';
import { groupView } from './group-view';
import { repoGit } from './repo-profile';
import { checkProjectRoot } from './roots';
import type { ProjectRow, ProjectRowRepo } from '../project-rows';

export type { ProjectRow, ProjectRowRepo } from '../project-rows';

/*
 * Home's "My projects": one row per logical project. A Personal group is one row (its
 * repositories together); a Personal repository in no group is a row of its own, so a
 * single-repository project needs no setup. Git is read once per repository with the
 * shared display reads, for at most MAX_GIT_ROWS rows; the rest show without Git.
 */

export const MAX_GIT_ROWS = 12;

async function repoLine(project: WorkbenchProject, home: string, role: string | null, readGit: boolean): Promise<ProjectRowRepo> {
  // An idea has no folder of its own yet: nothing to check, no Git to read.
  if (project.idea) return { projectId: project.id, name: project.name, role, missing: false, branch: null, changes: null };
  const checked = await checkProjectRoot(project.root, home);
  const missing = !checked.ok || checked.root !== project.root;
  const git = missing || !readGit ? null : await repoGit(project.root);
  return {
    projectId: project.id, name: project.name, role, missing,
    branch: git?.branch ?? null,
    changes: git ? git.staged + git.unstaged + git.untracked + git.conflicts : null,
  };
}

export async function myProjects(input: {
  projects: readonly WorkbenchProject[];
  groups: readonly ProjectGroup[];
  keep: (projectId: string) => boolean;
  home: string;
  /** When each project was last worked on (its newest task or session). */
  lastActivity: ReadonlyMap<string, string>;
}): Promise<ProjectRow[]> {
  const personal = input.projects.filter(project => input.keep(project.id));
  const byId = new Map(personal.map(project => [project.id, project]));
  const grouped = new Set<string>();
  const shapes: { key: string; kind: 'group' | 'project'; name: string; href: string; members: { project: WorkbenchProject; role: string | null }[] }[] = [];
  for (const group of input.groups) {
    // An archived group's repositories stay out of Home too; the sidebar still lists them.
    for (const member of group.members) grouped.add(member.projectId);
    if (group.archivedAt) continue;
    const view = groupView(group, byId, input.keep);
    shapes.push({
      key: group.id, kind: 'group', name: view.name, href: `/groups/${group.id}`,
      members: view.members.map(member => ({ project: byId.get(member.projectId)!, role: member.role })),
    });
  }
  for (const project of personal) {
    if (grouped.has(project.id)) continue;
    shapes.push({ key: project.id, kind: 'project', name: project.name, href: `/projects/${project.id}`, members: [{ project, role: null }] });
  }
  // Newest work first; a project nobody has worked on yet counts from when it was added.
  const latest = (members: { project: WorkbenchProject }[]) => members.map(member => input.lastActivity.get(member.project.id) ?? member.project.addedAt).sort().at(-1) || null;
  shapes.sort((a, b) => (latest(b.members) ?? '').localeCompare(latest(a.members) ?? '') || a.name.localeCompare(b.name));
  let budget = MAX_GIT_ROWS;
  return Promise.all(shapes.map(shape => {
    const readGit = budget > 0;
    budget -= shape.members.length;
    return Promise.all(shape.members.map(member => repoLine(member.project, input.home, member.role, readGit)))
      .then(repos => ({
        key: shape.key, kind: shape.kind, name: shape.name, href: shape.href, repos, updatedAt: latest(shape.members),
        ...(shape.kind === 'project' && shape.members[0]?.project.idea ? { idea: true } : {}),
      }));
  }));
}
