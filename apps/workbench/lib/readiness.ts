/**
 * When a running service counts as ready to receive requests. `port` (the default, as
 * before): a port it announced or was given accepts a TCP connection. `http`: that port
 * also answers a GET of `path` with a status below 500. `log`: its output contains `text`
 * (plain text, not a pattern). `manual`: the person confirms it. A process that exists is
 * never ready by itself.
 */
export type Readiness = { kind: 'port' } | { kind: 'http'; path: string } | { kind: 'log'; text: string } | { kind: 'manual' };

export function parseReadiness(value: unknown): Readiness | null {
  if (value === undefined || value === null) return { kind: 'port' };
  if (typeof value !== 'object') return null;
  const item = value as { kind?: unknown; path?: unknown; text?: unknown };
  if (item.kind === 'port' || item.kind === 'manual') return { kind: item.kind };
  if (item.kind === 'http' && typeof item.path === 'string' && /^\/[A-Za-z0-9._~!$&'()*+,;=:@%\/?-]{0,199}$/.test(item.path) && !item.path.includes('//')) return { kind: 'http', path: item.path };
  if (item.kind === 'log' && typeof item.text === 'string' && item.text.trim().length > 0 && item.text.length <= 200 && !/[\u0000-\u001f]/.test(item.text)) return { kind: 'log', text: item.text };
  return null;
}
