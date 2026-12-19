import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, parse, relative, sep } from 'node:path';

export type RootCheck =
  | { ok: true; root: string }
  | { ok: false; reason: 'not-a-string' | 'empty' | 'too-long' | 'control-characters' | 'relative' | 'network-or-device' | 'missing' | 'not-a-directory' | 'filesystem-root' | 'inside-workbench-data' | 'unreadable' };

export const ROOT_REASONS: Record<Exclude<RootCheck, { ok: true }>['reason'], string> = {
  'not-a-string': 'The root must be a path.',
  empty: 'Enter the absolute path of a local repository.',
  'too-long': 'The path is longer than 1024 characters.',
  'control-characters': 'The path contains control characters.',
  relative: process.platform === 'win32' ? 'Use an absolute path, such as D:\\Projects\\my-project.' : process.platform === 'darwin' ? 'Use an absolute path, such as /Users/me/Documents/Projects/my-project.' : 'Use an absolute path, such as /home/me/projects/my-project.',
  'network-or-device': 'Network shares and device paths are not accepted; use a local directory.',
  missing: 'No directory exists at that path.',
  'not-a-directory': 'That path is a file, not a directory.',
  'filesystem-root': 'A drive or filesystem root cannot be a project.',
  'inside-workbench-data': 'That directory belongs to Axio’s own records.',
  unreadable: 'The path could not be read.',
};

export function contains(parent: string, child: string, platform: NodeJS.Platform): boolean {
  const a = platform === 'win32' ? parent.toLowerCase() : parent;
  const b = platform === 'win32' ? child.toLowerCase() : child;
  const rel = relative(a, b);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && rel.split(sep)[0] !== '..');
}

/**
 * Turns what a person typed into the canonical root of a local directory.
 *
 * The stored root is the real path, with every symbolic link and junction resolved,
 * so whatever later reads "inside the project" is contained by the directory that
 * actually exists rather than by a link that might be repointed. Nothing inside the
 * directory is read here.
 */
export async function checkProjectRoot(
  input: unknown,
  workbenchData: string,
  platform: NodeJS.Platform = process.platform,
): Promise<RootCheck> {
  if (typeof input !== 'string') return { ok: false, reason: 'not-a-string' };
  const typed = input.trim();
  if (typed === '') return { ok: false, reason: 'empty' };
  if (typed.length > 1024) return { ok: false, reason: 'too-long' };
  if (/[\u0000-\u001f]/.test(typed)) return { ok: false, reason: 'control-characters' };
  if (platform === 'win32' && (typed.startsWith('\\\\') || typed.startsWith('//'))) {
    return { ok: false, reason: 'network-or-device' };
  }
  if (!isAbsolute(typed)) return { ok: false, reason: 'relative' };

  let canonical: string;
  try {
    canonical = await realpath(typed);
    if (!(await stat(canonical)).isDirectory()) return { ok: false, reason: 'not-a-directory' };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable' };
  }
  // realpath on Windows can hand back a \\?\ form for some volumes; refuse rather than guess.
  if (platform === 'win32' && canonical.startsWith('\\\\')) return { ok: false, reason: 'network-or-device' };
  if (parse(canonical).root === canonical) return { ok: false, reason: 'filesystem-root' };

  let data = workbenchData;
  try {
    data = await realpath(workbenchData);
  } catch {
    // The data directory may not exist yet; compare against the configured path.
  }
  if (contains(data, canonical, platform) || contains(canonical, data, platform)) {
    return { ok: false, reason: 'inside-workbench-data' };
  }
  return { ok: true, root: canonical };
}

export function sameRoot(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
