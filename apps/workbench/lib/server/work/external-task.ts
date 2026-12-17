/**
 * Provider-independent external tasks (Work mode).
 *
 * An external task is a read-only mirror of a task owned by another system, such as a
 * WE-ADP TRD. Everything here is untrusted text from that system: it is shown and
 * stored, never executed, never used as a path, and never treated as an instruction.
 * A field the provider did not return stays undefined; nothing is filled in.
 *
 * Deliberately absent from the provider interface: changing a status, commenting,
 * assigning or completing. Writes to an external system are not expressible here.
 */

import type { ExternalReview, ExternalTask } from '@/lib/work/types';
export type { AcceptanceCriterion, ExternalReview, ExternalTask, ReviewItem } from '@/lib/work/types';

export type ConnectionState = 'not-configured' | 'disabled' | 'connected' | 'unavailable' | 'auth-required' | 'error';

export interface ConnectionStatus {
  provider: string;
  state: ConnectionState;
  /** What a person can do about it. Never contains a credential or an endpoint secret. */
  message: string;
  /** The read tools the server offers that Axio is allowed to call. */
  capabilities: string[];
  demo: boolean;
}

export interface TaskPage {
  tasks: ExternalTask[];
  /** True when the provider said there is more than it returned. */
  truncated: boolean;
}

export class ProviderError extends Error {
  constructor(readonly kind: 'unavailable' | 'auth-required' | 'timeout' | 'invalid-response' | 'not-found' | 'missing-capability' | 'disabled', message: string) {
    super(message);
  }
}

export interface ExternalTaskProvider {
  readonly provider: string;
  readonly demo: boolean;
  getConnectionStatus(): Promise<ConnectionStatus>;
  listMyTasks(signal?: AbortSignal): Promise<TaskPage>;
  getTask(externalId: string, signal?: AbortSignal): Promise<ExternalTask>;
  /** Review feedback; null when the provider has none or cannot say. */
  getReview(externalId: string, signal?: AbortSignal): Promise<ExternalReview | null>;
}

/** External IDs are matched exactly; anything outside this shape is refused before use. */
export function isExternalId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value);
}
