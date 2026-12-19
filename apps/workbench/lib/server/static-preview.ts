import { createHash, randomBytes } from 'node:crypto';
import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isAbsolute, join, posix, relative, sep } from 'node:path';
import { isHarnessRecord, isIdentifier, isSecretPath, type WorkbenchProject } from '@ax-harness/core';
import { listProjectFiles } from './project-files';
import { checkProjectRoot, sameRoot } from './roots';
import type { ServiceInfo } from './services';

/*
 * Static preview, by the person's decision of 2026-12-19 (AGENTS.md, "Static preview").
 *
 * A Personal project with an index.html and no run command can be shown without running
 * anything the project defines: a small file server inside the Axio process itself — no
 * child process, no shell — on 127.0.0.1 and a free port, one per project.
 *
 * It answers only GET and HEAD, only when the Host header names loopback with its own port
 * (a DNS-rebinding guard), and only for files Git lists for the registered root (tracked
 * and untracked, never ignored), with a web-asset extension, never credential-like paths,
 * AX run records, anything under `.git`, a link, or a file whose real path leaves the root.
 * It never lists a folder, never sets CORS, and never forwards anything to Axio.
 *
 * It is not a second process manager: it starts no process. It is shown beside the services
 * Axio started (GET /api/services merges `list()`), and stopped through the same route.
 */

export const IDLE_MS = 30 * 60_000;
export const MAX_STATIC_BYTES = 10 * 1024 * 1024;
const LIST_CACHE_MS = 2_000;
const VERSION_MAX_FILES = 5_000;
export const STATIC_ACTION_ID = 'static:preview';

export const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  webmanifest: 'application/manifest+json',
  xml: 'application/xml; charset=utf-8',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

export function contentType(path: string): string | null {
  const dot = path.lastIndexOf('.');
  if (dot < 0 || dot < path.lastIndexOf('/')) return null;
  return CONTENT_TYPES[path.slice(dot + 1).toLowerCase()] ?? null;
}

/**
 * The repository path a request URL asks for, or null when it may not name one: no
 * encoded slash, backslash or NUL, no `.` or `..` segment, no empty segment. `/` and a
 * trailing `/` mean that folder's index.html.
 */
export function requestedPath(url: string | undefined): string | null {
  if (!url || !url.startsWith('/') || url.startsWith('//')) return null;
  const raw = url.split(/[?#]/, 1)[0]!;
  if (/%(2f|5c|00)/i.test(raw)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return null;
  const withIndex = decoded.endsWith('/') ? `${decoded}index.html` : decoded;
  const path = withIndex.slice(1);
  const segments = path.split('/');
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) return null;
  if (posix.normalize(path) !== path) return null;
  if (segments.some(segment => segment.toLowerCase() === '.git')) return null;
  return path;
}

export type PreviewFailure = { ok: false; status: number; error: string };
export type PreviewResult<T> = { ok: true; value: T } | PreviewFailure;

interface Entry {
  info: ServiceInfo;
  server: Server;
  project: WorkbenchProject;
  root: string;
  idle: NodeJS.Timeout | null;
  list: { at: number; files: Set<string>; ordered: string[] } | null;
  listing: Promise<Set<string> | null> | null;
}

export interface StaticPreviewOptions {
  /** Whether the project is Personal (not marked Work). The route checks the mode too. */
  isPersonal?: (projectId: string) => Promise<boolean>;
  idleMs?: number;
  now?: () => Date;
  platform?: NodeJS.Platform;
}

interface ProjectSource {
  readonly home: string;
  getProject(id: string): Promise<WorkbenchProject | undefined>;
}

function inside(root: string, path: string, platform: NodeJS.Platform): boolean {
  const fold = (value: string) => (platform === 'win32' ? value.toLowerCase() : value);
  const rel = relative(fold(root), fold(path));
  return rel !== '' && !isAbsolute(rel) && rel.split(sep)[0] !== '..';
}

export class StaticPreviewManager {
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, Promise<PreviewResult<ServiceInfo>>>();
  private readonly idleMs: number;
  private readonly now: () => Date;
  private readonly platform: NodeJS.Platform;
  private readonly isPersonal: (projectId: string) => Promise<boolean>;

  constructor(private readonly store: ProjectSource, options: StaticPreviewOptions = {}) {
    this.idleMs = options.idleMs ?? IDLE_MS;
    this.now = options.now ?? (() => new Date());
    this.platform = options.platform ?? process.platform;
    this.isPersonal = options.isPersonal ?? (async () => true);
  }

  /** Running static previews, shaped like the services Axio started. */
  list(): ServiceInfo[] {
    return [...this.entries.values()].map(entry => ({ ...entry.info }));
  }

  get(id: string): ServiceInfo | undefined {
    const entry = [...this.entries.values()].find(item => item.info.id === id);
    return entry ? { ...entry.info } : undefined;
  }

  forProject(projectId: string): ServiceInfo | undefined {
    const entry = this.entries.get(projectId);
    return entry ? { ...entry.info } : undefined;
  }

  /** Whether the project has a Git-listed index.html at its root, and why not. */
  async eligible(project: WorkbenchProject): Promise<PreviewResult<{ root: string }>> {
    if (project.idea) return { ok: false, status: 409, error: 'This is still an idea: there are no project files to preview yet.' };
    const checked = await checkProjectRoot(project.root, this.store.home, this.platform);
    if (!checked.ok || !sameRoot(checked.root, project.root, this.platform)) {
      return { ok: false, status: 409, error: 'The project folder is missing or has moved. Check it under Projects.' };
    }
    const listed = await listProjectFiles(project, this.store.home);
    if (!listed.ok) {
      return { ok: false, status: 409, error: listed.reason === 'not-a-repository' || listed.reason === 'repository-root-mismatch' ? 'The project folder is not a Git repository, so Axio cannot tell which files to serve.' : 'Git could not list the project files.' };
    }
    if (listed.files.length === 0) return { ok: false, status: 409, error: 'The project has no files yet.' };
    if (!listed.files.includes('index.html')) return { ok: false, status: 409, error: 'There is no index.html at the project root to preview.' };
    return { ok: true, value: { root: checked.root } };
  }

  /** Starts (or returns) the static preview of a Personal project. Concurrent calls share one start. */
  start(projectId: unknown): Promise<PreviewResult<ServiceInfo>> {
    if (!isIdentifier(projectId)) return Promise.resolve({ ok: false, status: 404, error: 'No such project.' });
    const running = this.entries.get(projectId);
    if (running) {
      this.touch(running);
      return Promise.resolve({ ok: true, value: { ...running.info } });
    }
    const inFlight = this.pending.get(projectId);
    if (inFlight) return inFlight;
    const started = this.startChecked(projectId).finally(() => this.pending.delete(projectId));
    this.pending.set(projectId, started);
    return started;
  }

  private async startChecked(projectId: string): Promise<PreviewResult<ServiceInfo>> {
    const project = await this.store.getProject(projectId);
    if (!project) return { ok: false, status: 404, error: 'No such project.' };
    if (!(await this.isPersonal(projectId))) return { ok: false, status: 409, error: 'Static preview is for Personal projects only.' };
    const eligible = await this.eligible(project);
    if (!eligible.ok) return eligible;
    const root = eligible.value.root;

    const entry = { project, root, idle: null, list: null, listing: null } as unknown as Entry;
    const server = createServer((request, response) => void this.handle(entry, request, response));
    server.keepAliveTimeout = 5_000;
    const port = await new Promise<number | null>(resolve => {
      server.once('error', () => resolve(null));
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    });
    if (port === null) return { ok: false, status: 500, error: 'The preview could not listen on a local port.' };
    const at = this.now().toISOString();
    entry.server = server;
    entry.info = {
      id: `static-${randomBytes(8).toString('hex')}`, projectId, actionId: STATIC_ACTION_ID, kind: 'run',
      label: 'Static preview', display: 'Static files served by Axio (nothing from the project runs)', service: true,
      state: 'running', port, portConfirmed: true, url: `http://localhost:${port}`,
      readiness: 'port', ready: true, readyAt: at, startedAt: at, endedAt: null, exitCode: null, message: null,
    };
    server.unref();
    this.entries.set(projectId, entry);
    this.touch(entry);
    return { ok: true, value: { ...entry.info } };
  }

  /** Any use (a request, or the preview pane asking for changes) keeps it open. */
  private touch(entry: Entry): void {
    if (entry.idle) clearTimeout(entry.idle);
    entry.idle = setTimeout(() => this.stop(entry.info.projectId), this.idleMs);
    entry.idle.unref?.();
  }

  /** Stops a project's static preview. Returns what was stopped, if anything. */
  stop(projectId: string): ServiceInfo | null {
    const entry = this.entries.get(projectId);
    if (!entry) return null;
    this.entries.delete(projectId);
    if (entry.idle) clearTimeout(entry.idle);
    entry.server.close();
    entry.server.closeAllConnections();
    return { ...entry.info, state: 'stopped', url: null, ready: false, endedAt: this.now().toISOString() };
  }

  stopById(id: string): ServiceInfo | null {
    const info = this.get(id);
    return info ? this.stop(info.projectId) : null;
  }

  stopAll(): void {
    for (const projectId of [...this.entries.keys()]) this.stop(projectId);
  }

  /** Git's current list of the project, cached briefly so a new file appears within seconds. */
  private async files(entry: Entry): Promise<Set<string> | null> {
    if (entry.list && Date.now() - entry.list.at < LIST_CACHE_MS) return entry.list.files;
    entry.listing ??= (async () => {
      const listed = await listProjectFiles(entry.project, this.store.home);
      if (!listed.ok) return null;
      const ordered = listed.files.filter(file => !isSecretPath(file) && !isHarnessRecord(file));
      entry.list = { at: Date.now(), files: new Set(ordered), ordered };
      return entry.list.files;
    })().finally(() => { entry.listing = null; });
    return entry.listing;
  }

  /**
   * A cheap change token for the preview pane: the served file list with each web file's
   * size and modification time. It changes when a file is added, removed or written.
   */
  async version(projectId: string): Promise<string | null> {
    const entry = this.entries.get(projectId);
    if (!entry) return null;
    this.touch(entry);
    await this.files(entry);
    const files = (entry.list?.ordered ?? []).filter(file => contentType(file) !== null).slice(0, VERSION_MAX_FILES);
    const hash = createHash('sha256');
    const stats = await Promise.all(files.map(file => stat(join(entry.root, ...file.split('/'))).then(info => `${info.size}:${info.mtimeMs}`, () => '-')));
    files.forEach((file, index) => hash.update(`${file}\u0000${stats[index]}\u0000`));
    return hash.digest('hex').slice(0, 16);
  }

  private async handle(entry: Entry, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const send = (status: number, text: string, extra: Record<string, string> = {}) => {
      response.writeHead(status, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra });
      response.end(request.method === 'HEAD' ? undefined : text);
    };
    try {
      const port = entry.info.port;
      const host = request.headers.host ?? '';
      if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) return send(421, 'Misdirected request.');
      if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, 'Only GET and HEAD.', { Allow: 'GET, HEAD' });
      if (!this.entries.has(entry.info.projectId)) return send(503, 'Stopped.');
      this.touch(entry);
      const path = requestedPath(request.url);
      if (!path) return send(404, 'Not found.');
      const type = contentType(path);
      if (!type || isSecretPath(path) || isHarnessRecord(path)) return send(404, 'Not found.');
      const files = await this.files(entry);
      if (!files || !files.has(path)) return send(404, 'Not found.');
      const full = join(entry.root, ...path.split('/'));
      const info = await lstat(full);
      if (info.isSymbolicLink() || !info.isFile()) return send(404, 'Not found.');
      if (!inside(entry.root, await realpath(full), this.platform)) return send(404, 'Not found.');
      if (info.size > MAX_STATIC_BYTES) return send(413, 'Too large to preview.');
      const body = request.method === 'HEAD' ? null : await readFile(full);
      if (body && body.length > MAX_STATIC_BYTES) return send(413, 'Too large to preview.');
      response.writeHead(200, { ...BASE_HEADERS, 'Content-Type': type, 'Content-Length': String(body ? body.length : info.size) });
      response.end(body ?? undefined);
    } catch {
      if (!response.headersSent) send(404, 'Not found.');
      else response.destroy();
    }
  }
}

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
} as const;
