/* Pure: shared by the repository metadata reader and the matcher. */

/**
 * A remote URL reduced to host/path: no scheme, user, password, port, query or fragment,
 * no trailing .git, lower case. `git@host:team/repo.git` and `https://user:token@host/team/repo`
 * both become `host/team/repo`. Returns null for anything that is not a recognisable URL.
 */
export function sanitizeRemote(url: string): string | null {
  const value = url.trim();
  if (!value || /[\u0000-\u001f\s]/.test(value)) return null;
  let host: string;
  let path: string;
  const scp = /^(?:[^@/]+@)?([A-Za-z0-9.-]+):(?!\/\/)(.+)$/.exec(value);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return null;
    }
    if (parsed.protocol === 'file:') return null;
    host = parsed.hostname;
    path = parsed.pathname;
  } else if (scp && !/^[A-Za-z]$/.test(scp[1]!) && !scp[2]!.includes('@')) {
    // `user:secret@host/path` (no scheme) would read as host "user"; an @ in the path is refused, never stored.
    host = scp[1]!;
    path = scp[2]!;
  } else {
    return null;
  }
  const clean = path.split(/[?#]/)[0]!.replace(/\/+$/, '').replace(/\.git$/i, '').replace(/^\/+/, '');
  if (!host || !clean) return null;
  return `${host}/${clean}`.toLowerCase();
}
