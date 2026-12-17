import { approvalState, type ApprovalState } from './approvals';
import { detectActions, type SuggestedAction } from './detect';
import { services } from '../context';
import { checkProjectRoot, sameRoot } from '../roots';
import type { WorkbenchProject } from '@ax-harness/core';

export interface ProjectAction extends Omit<SuggestedAction, 'program'> {
  approval: ApprovalState;
  approvedAt: string | null;
  port: number | null;
}

export type ProjectActions =
  | { ok: true; root: string; actions: ProjectAction[]; found: string[]; skipped: string[] }
  | { ok: false; error: string };

/** A project's suggested actions with the person's approval of each. Reads metadata only. */
export async function projectActions(project: WorkbenchProject, home: string): Promise<ProjectActions> {
  const checked = await checkProjectRoot(project.root, home);
  if (!checked.ok || !sameRoot(checked.root, project.root)) {
    return { ok: false, error: 'The project folder is missing or has moved.' };
  }
  const [detection, approvals] = await Promise.all([detectActions(checked.root), services().approvalStore.get(project.id)]);
  return {
    ok: true,
    root: checked.root,
    found: detection.found,
    skipped: detection.skipped,
    actions: detection.actions.map(({ program: _program, ...action }) => {
      const approval = approvals.approved[action.id];
      return { ...action, approval: approvalState(approval, action.digest), approvedAt: approval?.approvedAt ?? null, port: approval?.port ?? null };
    }),
  };
}
