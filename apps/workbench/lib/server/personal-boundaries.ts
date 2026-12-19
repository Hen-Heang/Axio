import { repositories, store, work } from './context';
import type { WorkBoundaries } from './new-projects';

/** Every folder that belongs to Work: Work projects' roots and Work scan folders. */
export async function workBoundaries(): Promise<WorkBoundaries> {
  const workIds = await work().workProjects();
  const { projects } = await store().listProjects();
  const index = await repositories().read();
  return {
    folders: [
      ...projects.filter(project => workIds.has(project.id) && !project.idea).map(project => project.root),
      ...index.scanFolders.filter(folder => folder.mode === 'work').map(folder => folder.path),
    ],
  };
}
