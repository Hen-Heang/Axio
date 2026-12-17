import { RECORDS_CHANGED } from '@/lib/workspace-tree';

type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

async function request<T>(method: string, url: string, body?: unknown): Promise<Reply<T>> {
  try {
    const response = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      credentials: 'same-origin',
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) return { ok: false, error: data.error ?? `The request failed (${response.status}).` };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: 'Axio did not respond. Is it still running?' };
  }
}

/**
 * Sends a JSON request to the workbench's own API and returns its message on failure.
 * A success announces that records changed, so views built from them (the sidebar's
 * project tree) reload without each caller having to know about them.
 */
export async function send<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, body: unknown): Promise<Reply<T>> {
  const reply = await request<T>(method, url, body);
  if (reply.ok && typeof window !== 'undefined') window.dispatchEvent(new Event(RECORDS_CHANGED));
  return reply;
}

/** Posts a request that changes no record (a preview), so nothing is announced. */
export function preview<T>(url: string, body: unknown): Promise<Reply<T>> {
  return request<T>('POST', url, body);
}

/** Reads JSON from the workbench's own API. */
export function get<T>(url: string): Promise<Reply<T>> {
  return request<T>('GET', url);
}
