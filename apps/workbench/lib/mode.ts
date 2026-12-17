/**
 * Work / Personal. Remembered in a cookie (not a secret: it only chooses what is listed)
 * so server-rendered pages can pick the right Home. Personal is the default, so a
 * person who never uses Work mode sees Axio exactly as before.
 */
export const MODE_COOKIE = 'axio_mode';
export const MODE_CHANGED = 'axio:mode-changed';
export type Mode = 'work' | 'personal';

export function parseMode(value: string | null | undefined): Mode {
  return value === 'work' ? 'work' : 'personal';
}

export function modeFromCookieHeader(header: string | null): Mode {
  for (const part of (header ?? '').split(';')) {
    const [name, value] = part.split('=');
    if (name?.trim() === MODE_COOKIE) return parseMode(value?.trim());
  }
  return 'personal';
}

/**
 * Which projects a mode lists. Work: the projects the person marked as company work
 * (by mapping a TRD or in the project's menu). Personal: every other project. Nothing
 * is classified automatically.
 */
export function inMode(projectId: string, mode: Mode, workProjects: ReadonlySet<string>): boolean {
  return mode === 'work' ? workProjects.has(projectId) : !workProjects.has(projectId);
}
