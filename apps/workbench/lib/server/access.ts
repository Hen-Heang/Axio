import { timingSafeEqual } from 'node:crypto';

/**
 * Who may talk to the workbench.
 *
 * The server binds 127.0.0.1, but that alone is not a boundary: any web page the
 * person visits can ask their browser to send requests to a loopback port, and a
 * DNS-rebinding domain can make such requests look same-origin. Three checks close
 * that, and every one of them must pass:
 *
 * 1. Host is a loopback name. A rebinding domain arrives with its own Host header.
 * 2. Origin, when the browser sends one, is that same host. Writes require it.
 * 3. A per-launch secret, delivered once through the link the launcher prints and
 *    then kept in an HttpOnly, SameSite=Strict cookie, accompanies the request.
 *
 * Without a configured secret nothing is served: the workbench fails closed when it
 * is started some other way than through its launcher.
 */

export const ACCESS_COOKIE = 'ax_workbench';
export const MIN_TOKEN_LENGTH = 32;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export type AccessDecision =
  | { ok: true }
  | { ok: false; status: 403 | 503; reason: string; signedOut?: true };

/**
 * Where a tab was when its sign-in ended (Axio restarted with a new secret). Only the
 * path is kept, in its own cookie; opening the launcher's link then returns there
 * instead of Home. Not a secret, and never trusted as more than a path inside Axio.
 */
export const RETURN_COOKIE = 'axio_return';

/** A path inside Axio to return to, else null: never another site, the API, or the unlock link itself. */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || value.length > 512 || !value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  let path: string;
  try {
    const url = new URL(value, 'http://127.0.0.1');
    if (url.origin !== 'http://127.0.0.1') return null;
    path = url.pathname + url.search;
  } catch {
    return null;
  }
  if (path === '/' || /^\/(unlock|api|_next)(\/|\?|$)/.test(path)) return null;
  return path;
}

export interface AccessRequest {
  method: string;
  host: string | null;
  origin: string | null;
  cookieToken: string | null;
}

export function configuredToken(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const token = env['AX_WORKBENCH_TOKEN'];
  return token && token.length >= MIN_TOKEN_LENGTH ? token : null;
}

export function sameSecret(given: string | null | undefined, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function hostname(host: string): string | null {
  const match = /^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(host.trim());
  return match ? match[1]!.toLowerCase() : null;
}

export function isLoopbackHost(host: string | null): boolean {
  if (!host) return false;
  const name = hostname(host);
  return name !== null && LOOPBACK.has(name);
}

const SAFE_METHODS = new Set(['GET', 'HEAD']);

export function decideAccess(request: AccessRequest, token: string | null): AccessDecision {
  if (!token) return { ok: false, status: 503, reason: 'Axio was not started by its launcher, so it has no access secret. Run `npm run workbench`.' };
  if (!isLoopbackHost(request.host)) return { ok: false, status: 403, reason: 'Requests must address Axio by a loopback host name.' };
  if (request.origin !== null) {
    let originHost: string | null = null;
    try {
      const url = new URL(request.origin);
      originHost = url.protocol === 'http:' ? url.host : null;
    } catch {
      originHost = null;
    }
    if (originHost === null || originHost.toLowerCase() !== request.host!.toLowerCase()) {
      return { ok: false, status: 403, reason: 'Cross-origin requests are refused.' };
    }
  } else if (!SAFE_METHODS.has(request.method.toUpperCase())) {
    return { ok: false, status: 403, reason: 'A change must come from the Axio page itself.' };
  }
  if (!sameSecret(request.cookieToken, token)) {
    return { ok: false, status: 403, reason: 'Open Axio with the link its launcher printed.', signedOut: true };
  }
  return { ok: true };
}

export function cookieValue(header: string | null, name: string = ACCESS_COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

export function accessFromRequest(request: Request, token: string | null = configuredToken()): AccessDecision {
  return decideAccess({
    method: request.method,
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    cookieToken: cookieValue(request.headers.get('cookie')),
  }, token);
}
