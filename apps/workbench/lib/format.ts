/**
 * Display helpers shared by server and client components. Pure, no imports.
 */

/**
 * A compact local timestamp, `2026-11-30 16:50`, the same on every machine locale.
 * The workbench runs on the person's own machine, so server time is their time.
 */
export function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Shortens a path from the middle so the distinguishing end stays visible:
 * `C:\Users\…\repos\synthetic-orders`. The full path is always shown elsewhere.
 */
export function shortPath(path: string, keep = 2): string {
  const separator = path.includes('\\') ? '\\' : '/';
  const parts = path.split(separator);
  if (parts.length <= keep + 2) return path;
  return [parts[0], parts[1], '…', ...parts.slice(-keep)].join(separator);
}

export function capitalise(value: string): string {
  return value ? value[0]!.toUpperCase() + value.slice(1) : value;
}

/** "8 s", "2 min 05 s", "1 h 03 min": how long a turn took or has been running. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
