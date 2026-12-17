/*
 * Pure helpers for the Add project dialog, shared with its unit tests. The server
 * still decides whether a path is acceptable; these only tidy what was typed.
 */

/** Fired with `{ id, name }` after a project is added, so an open picker can choose it. */
export const PROJECT_ADDED = 'axio:project-added';

/** The project last chosen or added in this browser: Home's picker starts on it. */
export const LAST_PROJECT_KEY = 'ax-workbench-last-project';

/** The assistant last chosen on Home. */
export const LAST_PROVIDER_KEY = 'ax-workbench-last-provider';

/** Trims the path and drops the quotes Windows' "Copy as path" puts around it. */
export function typedPath(input: string): string {
  const trimmed = input.trim();
  const quoted = /^(["'])(.*)\1$/.exec(trimmed);
  return (quoted ? quoted[2]! : trimmed).trim();
}

/** The folder's own name, for either separator, ignoring trailing separators. */
export function suggestProjectName(input: string): string {
  const parts = typedPath(input).split(/[\\/]+/).filter(Boolean);
  const last = parts.at(-1) ?? '';
  // "C:" alone is a drive, not a folder name.
  return /^[A-Za-z]:$/.test(last) ? '' : last.slice(0, 120);
}

/** An example folder in the form of the person's own computer, never another platform's. */
export function exampleFolder(platform: 'windows' | 'mac' | 'linux'): string {
  if (platform === 'windows') return 'D:\\Projects\\my-project';
  if (platform === 'mac') return '~/Documents/Projects/my-project';
  return '~/projects/my-project';
}

/** The platform a browser reports, for examples only. */
export function browserPlatform(userAgent: string): 'windows' | 'mac' | 'linux' {
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'mac';
  return 'linux';
}
