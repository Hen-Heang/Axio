import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { accessFromRequest, configuredToken, cookieValue, decideAccess, type AccessDecision } from './access';
import { workbenchHome } from './home';
import { SessionManager } from './sessions';
import { WorkbenchStore } from './store';
import { TerminalManager } from './terminals';
import { WorkService } from './work/service';
import { WorkStore } from './work/work-store';
import { RepositoryService } from './repos/repositories';
import { ServiceManager } from './services';
import { GroupStore } from './groups';
import { GroupRunner } from './group-services';
import { StaticPreviewManager } from './static-preview';

/*
 * One store and one session manager per server process, so the write queue and the
 * single running client cover every request. They are kept on globalThis because the
 * development server reloads modules; a second manager would lose track of a running
 * client process.
 */
const shared = globalThis as typeof globalThis & { __axWorkbenchStore?: WorkbenchStore; __axWorkbenchSessions?: SessionManager; __axWorkbenchTerminals?: TerminalManager; __axWorkbenchWork?: WorkService; __axWorkbenchRepositories?: RepositoryService; __axWorkbenchServices?: ServiceManager; __axWorkbenchGroups?: GroupStore; __axWorkbenchGroupRunner?: GroupRunner; __axWorkbenchStaticPreviews?: StaticPreviewManager };

export function store(): WorkbenchStore {
  shared.__axWorkbenchStore ??= new WorkbenchStore(workbenchHome());
  return shared.__axWorkbenchStore;
}

export function sessions(): SessionManager {
  shared.__axWorkbenchSessions ??= new SessionManager(store());
  return shared.__axWorkbenchSessions;
}

/** The task terminals. Every one of them ends when this process does. */
export function terminals(): TerminalManager {
  if (!shared.__axWorkbenchTerminals) {
    const manager = new TerminalManager(store());
    shared.__axWorkbenchTerminals = manager;
    process.once('exit', () => manager.closeAll());
  }
  return shared.__axWorkbenchTerminals;
}

/** Project services and commands Axio started. Every one of them ends when this process does. */
export function services(): ServiceManager {
  if (!shared.__axWorkbenchServices) {
    const manager = new ServiceManager(store());
    shared.__axWorkbenchServices = manager;
    process.once('exit', () => manager.stopAll());
  }
  return shared.__axWorkbenchServices;
}

/**
 * Static previews (Personal only): file servers inside this process, no child process.
 * Listed with the services Axio started; every one of them closes when this process does.
 */
export function staticPreviews(): StaticPreviewManager {
  if (!shared.__axWorkbenchStaticPreviews) {
    const manager = new StaticPreviewManager(store(), {
      isPersonal: async projectId => !(await work().workProjects()).has(projectId),
    });
    shared.__axWorkbenchStaticPreviews = manager;
    process.once('exit', () => manager.stopAll());
  }
  return shared.__axWorkbenchStaticPreviews;
}

/** Work mode (WE-ADP TRDs). Its relay, when one runs, stops when this process does. */
export function work(): WorkService {
  if (!shared.__axWorkbenchWork) {
    const service = new WorkService(new WorkStore(workbenchHome()), store());
    service.repositories = repositories();
    shared.__axWorkbenchWork = service;
    process.once('exit', () => service.stop());
  }
  return shared.__axWorkbenchWork;
}

/** Personal project groups. A repository joins one only while it is a Personal project. */
export function groups(): GroupStore {
  shared.__axWorkbenchGroups ??= new GroupStore(workbenchHome(), {
    isPersonal: async projectId => Boolean(await store().getProject(projectId)) && !(await work().workProjects()).has(projectId),
  });
  return shared.__axWorkbenchGroups;
}

/** Starts and stops a group's services together, through the same ServiceManager. */
export function groupRunner(): GroupRunner {
  shared.__axWorkbenchGroupRunner ??= new GroupRunner(services());
  return shared.__axWorkbenchGroupRunner;
}

/** The local repository index (scan folders, discovered repositories). Local only. */
export function repositories(): RepositoryService {
  shared.__axWorkbenchRepositories ??= new RepositoryService(workbenchHome(), store());
  return shared.__axWorkbenchRepositories;
}

/**
 * The same access decision the proxy makes, repeated where data is read. The proxy
 * is a first gate, not the only one: a page or handler that loads records checks
 * again for itself.
 */
export async function pageAccess(): Promise<AccessDecision> {
  const h = await headers();
  return decideAccess({
    method: 'GET',
    host: h.get('host'),
    origin: h.get('origin'),
    cookieToken: cookieValue(h.get('cookie')),
  }, configuredToken());
}

export function refused(request: Request): NextResponse | null {
  const decision = accessFromRequest(request);
  return decision.ok ? null : NextResponse.json({ error: decision.reason }, { status: decision.status });
}

export const MAX_BODY_BYTES = 64 * 1024;

export async function jsonBody(request: Request): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return { ok: false, response: NextResponse.json({ error: 'Send JSON.' }, { status: 415 }) };
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    return { ok: false, response: NextResponse.json({ error: 'The request is too large.' }, { status: 413 }) };
  }
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return { ok: true, value: value as Record<string, unknown> };
  } catch {
    // fall through
  }
  return { ok: false, response: NextResponse.json({ error: 'The request body must be a JSON object.' }, { status: 400 }) };
}

const STATUS = { invalid: 400, 'not-found': 404, conflict: 409, storage: 500 } as const;

export function storeError(error: { code: keyof typeof STATUS; message: string; issues?: unknown }): NextResponse {
  return NextResponse.json({ error: error.message, issues: error.issues ?? [] }, { status: STATUS[error.code] });
}
