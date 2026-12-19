/** Home's "My projects" rows, shared by the server that builds them and the list that shows them. */

export interface ProjectRowRepo {
  projectId: string;
  name: string;
  role: string | null;
  branch: string | null;
  /** Changed, staged, untracked or conflicted files; null when Git could not be read. */
  changes: number | null;
  missing: boolean;
}

export interface ProjectRow {
  /** A group id or a project id: unique across both. */
  key: string;
  kind: 'group' | 'project';
  name: string;
  href: string;
  repos: ProjectRowRepo[];
  updatedAt: string | null;
  /** Only an idea so far: planned, with no project folder yet. */
  idea?: boolean;
}
