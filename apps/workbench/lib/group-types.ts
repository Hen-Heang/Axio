import type { StatusCounts } from './git-status';
import type { GroupRoleName as GroupRole } from './group-roles';

/** Shapes the group page shows; built on the server (lib/server/group-view.ts, repo-profile.ts). */

export interface GroupMemberView {
  projectId: string;
  role: GroupRole;
  name: string;
  root: string;
}

export interface GroupView {
  id: string;
  name: string;
  members: GroupMemberView[];
  primaryProjectId: string | null;
  previewProjectId: string | null;
  archived: boolean;
  /** Members recorded but not shown: moved to Work, or removed from Axio. */
  hidden: number;
  updatedAt: string;
}

export interface RepoGit extends StatusCounts {
  branch: string | null;
  detached: boolean;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
}

export interface RepoProfile {
  /** False when the folder is gone or no longer a usable repository root. */
  available: boolean;
  reason: string | null;
  found: string[];
  suggestedRole: GroupRole;
  git: RepoGit | null;
}
