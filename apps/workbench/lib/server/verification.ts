import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { commitSnapshot, gitClient, loadProject, loadRunRecord, planQuality, resolveProject } from '@ax-harness/core';
import { checkProjectRoot, sameRoot } from './roots';

export const isQualityRunId = (id: unknown): id is string =>
  typeof id === 'string' && /^run-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

export async function readQualityRun(root: string, dataHome: string, id: unknown) {
  if (!isQualityRunId(id)) return null;
  const checked = await checkProjectRoot(root, dataHome);
  if (!checked.ok || !sameRoot(root, checked.root)) return null;
  const ax = join(checked.root, '.ax');
  const runs = join(ax, 'runs');
  const file = join(runs, `${id}.json`);
  try {
    for (const directory of [ax, runs]) {
      const info = await lstat(directory);
      if (!info.isDirectory() || info.isSymbolicLink()) return null;
    }
    const info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink()) return null;
    const loaded = await loadRunRecord(file);
    if (!loaded.valid || loaded.record.kind !== 'recorded' || loaded.record.id !== id) return null;
    const record = loaded.record;
    return { record, digest: createHash('sha256').update(JSON.stringify(record)).digest('hex') };
  } catch {
    return null;
  }
}

export async function qualityFreshness(root: string, recorded: { clean: boolean; commit: string } | undefined) {
  if (!recorded?.clean) return 'historical';
  const current = await commitSnapshot(gitClient(root, { timeoutSeconds: 5 }));
  return current?.clean && current.commit === recorded.commit ? 'current' : 'stale';
}

export async function verificationPlan(root: string, dataHome: string) {
  const checked = await checkProjectRoot(root, dataHome);
  if (!checked.ok || !sameRoot(root, checked.root)) {
    return { ok: false as const, message: 'The registered project folder is unavailable.' };
  }

  const directory = join(checked.root, '.ax');
  const declaration = join(directory, 'project.yaml');
  try {
    const folder = await lstat(directory);
    if (!folder.isDirectory() || folder.isSymbolicLink()) {
      return { ok: false as const, message: 'Use a local .ax directory inside the project.' };
    }
    const file = await lstat(declaration);
    if (!file.isFile() || file.isSymbolicLink() || file.size > 128 * 1024) {
      return { ok: false as const, message: 'The quality declaration must be a local file no larger than 128 KiB.' };
    }
    const loaded = await loadProject(declaration);
    if (loaded.valid) {
      const resolved = await resolveProject(loaded.config, { root: checked.root });
      if (resolved.valid) {
        return {
          ok: true as const,
          root: checked.root,
          gates: planQuality(resolved.resolved).filter(gate => gate.readiness !== 'not-applicable'),
          config: resolved.resolved.config,
          profile: resolved.resolved.profile.id,
        };
      }
    }
    return { ok: false as const, message: 'Check the project declaration with AX CLI before running project checks.' };
  } catch (error) {
    return {
      ok: false as const,
      message: (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'No quality declaration at .ax/project.yaml.'
        : 'The quality declaration could not be read.',
    };
  }
}
