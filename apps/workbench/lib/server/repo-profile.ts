import { checkProjectRoot } from './roots';
import { detectActions } from './actions/detect';
import { displayGitClient } from './git-reads';
import { suggestRole } from './groups';
import type { RepoGit, RepoProfile } from '../group-types';

export type { RepoGit, RepoProfile } from '../group-types';
import { parseBranchStatus, statusCounts } from '../git-status';

/*
 * What Axio can tell about a registered repository without running any of it: the stack
 * its own metadata declares (read as data, see actions/detect.ts) and its Git state from
 * one read-only status. Used to suggest a group role and to show a repository's line.
 */

export async function repoGit(root: string): Promise<RepoGit | null> {
  const result = await displayGitClient(root).run({ op: 'status-branch' }, { maxOutputBytes: 2 * 1024 * 1024 });
  if (result.status !== 'succeeded') return null;
  const status = parseBranchStatus(result.stdout);
  return { branch: status.branch, detached: status.detached, upstream: status.upstream, ahead: status.ahead, behind: status.behind, ...statusCounts(status.files) };
}

/** `root` is the registered root; it is checked again and must still resolve to itself. */
export async function repoProfile(root: string, workbenchHome: string): Promise<RepoProfile> {
  const checked = await checkProjectRoot(root, workbenchHome);
  if (!checked.ok || checked.root !== root) return { available: false, reason: 'The folder is missing or can no longer be read.', found: [], suggestedRole: 'other', git: null };
  const [detection, git] = await Promise.all([detectActions(checked.root), repoGit(checked.root)]);
  return { available: true, reason: null, found: detection.found, suggestedRole: suggestRole(detection.found), git };
}
