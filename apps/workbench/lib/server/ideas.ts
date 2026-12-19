import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { WorkbenchProject } from '@ax-harness/core';
import { checkProjectRoot } from './roots';

/**
 * The folder a session may run in for a project. A registered folder is checked as
 * always. An idea's folder is the one exception: it lives in Axio's own data home, so
 * the usual check refuses it; it is accepted only when it is exactly
 * `<home>/ideas/<project id>` and a directory. Only read-only planning sessions use it;
 * terminals, services, files and Git keep refusing it through the usual check.
 */
export async function sessionRoot(project: WorkbenchProject, home: string): Promise<{ ok: true; root: string } | { ok: false }> {
  if (!project.idea) {
    const checked = await checkProjectRoot(project.root, home);
    return checked.ok ? { ok: true, root: checked.root } : { ok: false };
  }
  try {
    const expected = await realpath(join(home, 'ideas', project.id));
    const actual = await realpath(project.root);
    if (expected !== actual || !(await stat(actual)).isDirectory()) return { ok: false };
    return { ok: true, root: actual };
  } catch {
    return { ok: false };
  }
}
