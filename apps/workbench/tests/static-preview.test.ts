import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * The static preview (lib/server/static-preview.ts): a file server inside the Axio
 * process, against scratch Git repositories and a scratch data home. It serves only what
 * Git lists, with web types, on loopback Host names, GET and HEAD only.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-static-')));
const site = join(base, 'site');
const empty = join(base, 'empty');
const node = join(base, 'node-app');
const work = join(base, 'work-site');
const token = 's'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;

const projectsRoute = await import('../app/api/projects/route');
const projectRoute = await import('../app/api/projects/[id]/route');
const previewRoute = await import('../app/api/projects/[id]/preview/route');
const servicesRoute = await import('../app/api/services/route');
const serviceRoute = await import('../app/api/services/[id]/route');
const { staticPreviews, store, work: workService } = await import('../lib/server/context');
const { StaticPreviewManager, requestedPath } = await import('../lib/server/static-preview');

test.after(async () => {
  staticPreviews().stopAll();
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const ORIGIN = 'http://127.0.0.1:4317';

function request(method: string, path: string, body?: unknown, mode: 'personal' | 'work' = 'personal'): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: '127.0.0.1:4317',
      cookie: `ax_workbench=${token}; axio_mode=${mode}`,
      ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

async function repo(root: string, files: Record<string, string>): Promise<void> {
  await mkdir(root, { recursive: true });
  git(root, 'init', '-q', '-b', 'main');
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

async function addProject(root: string, name: string): Promise<string> {
  const added = await projectsRoute.POST(request('POST', '/api/projects', { root, name }));
  assert.equal(added.status, 201, await added.clone().text());
  return (await added.json() as { project: { id: string } }).project.id;
}

/** A raw request, so the Host header and the path are sent exactly as written. */
function fetchRaw(port: number, path: string, options: { method?: string; host?: string } = {}): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: { host: options.host ?? `localhost:${port}` } }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: response.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

let siteId = '';

test.before(async () => {
  await repo(site, {
    '.gitignore': 'ignored.js\ndist/\n',
    'index.html': '<!doctype html><title>Site</title><link rel=stylesheet href=style.css><script src=app.js></script>',
    'style.css': 'body{margin:0}',
    'app.js': 'console.log(1)',
    'img/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'docs/index.html': '<p>docs</p>',
    'notes.md': '# not a web type',
    '.env': 'SECRET=never',
    'credentials.json': '{"key":"never"}',
    'ignored.js': 'never',
    'dist/out.js': 'never',
  });
  await writeFile(join(base, 'outside.js'), 'outside');
  await symlink(join(base, 'outside.js'), join(site, 'link.js'));
  git(site, 'add', 'index.html', 'style.css');
  siteId = await addProject(site, 'Site');
});

test('requested paths: index for folders, nothing that could leave the list', () => {
  assert.equal(requestedPath('/'), 'index.html');
  assert.equal(requestedPath('/docs/'), 'docs/index.html');
  assert.equal(requestedPath('/style.css?v=1#x'), 'style.css');
  assert.equal(requestedPath('/a%20b.css'), 'a b.css');
  for (const bad of ['/../x', '/%2e%2e/x', '/a/%2E%2E/b', '/a%2fb', '/a%5cb', '/a\\b', '/a%00', '//x', '/a//b', '/./a', '/.git/config', '/x/.GIT/HEAD', 'x', '/%zz']) {
    assert.equal(requestedPath(bad), null, bad);
  }
});

test('serves Git-listed web files with safe headers, and nothing else', async () => {
  const started = await staticPreviews().start(siteId);
  assert.ok(started.ok);
  const port = started.value.port!;
  assert.equal(started.value.url, `http://localhost:${port}`);

  const index = await fetchRaw(port, '/');
  assert.equal(index.status, 200);
  assert.match(index.body, /<title>Site<\/title>/);
  assert.equal(index.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(index.headers['x-content-type-options'], 'nosniff');
  assert.equal(index.headers['cache-control'], 'no-store');
  assert.equal(index.headers['referrer-policy'], 'no-referrer');
  assert.equal(index.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(index.headers['access-control-allow-origin'], undefined);
  assert.equal((await fetchRaw(port, '/style.css')).headers['content-type'], 'text/css; charset=utf-8');
  // Untracked but not ignored: listed, so served.
  assert.equal((await fetchRaw(port, '/app.js')).status, 200);
  assert.equal((await fetchRaw(port, '/img/logo.svg', { host: `127.0.0.1:${port}` })).headers['content-type'], 'image/svg+xml');
  assert.equal((await fetchRaw(port, '/docs/')).body, '<p>docs</p>');
  const head = await fetchRaw(port, '/style.css', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body, '');

  for (const path of ['/.env', '/.git/config', '/.git/HEAD', '/credentials.json', '/ignored.js', '/dist/out.js', '/link.js', '/notes.md', '/img', '/img/', '/docs', '/missing.html', '/../outside.js', '/%2e%2e/outside.js', '/img%2flogo.svg', `/${'..%2F'.repeat(3)}outside.js`]) {
    assert.equal((await fetchRaw(port, path)).status, 404, path);
  }
  // Wrong Host names (DNS rebinding) and methods other than GET and HEAD are refused.
  assert.equal((await fetchRaw(port, '/', { host: 'evil.example' })).status, 421);
  assert.equal((await fetchRaw(port, '/', { host: `localhost:${port + 1}` })).status, 421);
  assert.equal((await fetchRaw(port, '/', { host: 'localhost' })).status, 421);
  assert.equal((await fetchRaw(port, '/', { method: 'POST' })).status, 405);
  assert.equal((await fetchRaw(port, '/', { method: 'PUT' })).status, 405);

  // A new file appears once the short list cache expires; the change token moves.
  const before = await staticPreviews().version(siteId);
  await writeFile(join(site, 'new.js'), 'new');
  await new Promise(resolve => setTimeout(resolve, 2100));
  assert.equal((await fetchRaw(port, '/new.js')).status, 200);
  assert.notEqual(await staticPreviews().version(siteId), before);
  staticPreviews().stop(siteId);
});

test('one server per project, also under concurrent starts; stop closes it', async () => {
  const [a, b, c] = await Promise.all([staticPreviews().start(siteId), staticPreviews().start(siteId), staticPreviews().start(siteId)]);
  assert.ok(a.ok && b.ok && c.ok);
  assert.equal(a.value.port, b.value.port);
  assert.equal(a.value.id, c.value.id);
  const again = await staticPreviews().start(siteId);
  assert.ok(again.ok);
  assert.equal(again.value.port, a.value.port);
  assert.equal(staticPreviews().list().length, 1);
  const stopped = staticPreviews().stop(siteId);
  assert.equal(stopped?.state, 'stopped');
  assert.equal(staticPreviews().list().length, 0);
  await assert.rejects(fetchRaw(a.value.port!, '/'));
});

test('stops by itself when unused', async () => {
  const manager = new StaticPreviewManager(store(), { idleMs: 150 });
  const started = await manager.start(siteId);
  assert.ok(started.ok);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await fetchRaw(started.value.port!, '/')).status, 200); // a request keeps it open
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(manager.list().length, 1);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(manager.list().length, 0);
});

test('the preview route: strategies, start and stop through the service list, Work refused', async () => {
  await repo(empty, { 'README.md': '# nothing to show' });
  await repo(node, { 'index.html': '<p>x</p>', 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
  await repo(work, { 'index.html': '<p>work</p>' });
  const emptyId = await addProject(empty, 'Empty');
  const nodeId = await addProject(node, 'Node app');
  const workId = await addProject(work, 'Work site');
  assert.ok((await workService().setProjectScope(workId, true)).ok);

  const strategy = async (id: string, mode: 'personal' | 'work' = 'personal') => {
    const response = await previewRoute.GET(request('GET', `/api/projects/${id}/preview`, undefined, mode), params(id));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  assert.equal((await strategy(siteId)).body['strategy'], 'static');
  const none = await strategy(emptyId);
  assert.equal(none.body['strategy'], 'none');
  assert.match(String(none.body['reason']), /index\.html/);
  const command = await strategy(nodeId);
  assert.equal(command.body['strategy'], 'command');
  assert.deepEqual(command.body['command'], { actionId: 'node:dev', label: 'Run', display: (command.body['command'] as { display: string }).display, approved: false });
  // A project with a run command is not served statically.
  const refusedStart = await previewRoute.POST(request('POST', `/api/projects/${nodeId}/preview`, { op: 'start' }), params(nodeId));
  assert.equal(refusedStart.status, 409);
  assert.equal(staticPreviews().forProject(nodeId), undefined);

  // Work mode, and a Work project in Personal mode, are refused on the server.
  assert.equal((await strategy(siteId, 'work')).status, 409);
  assert.equal((await strategy(workId)).status, 409);
  assert.equal((await previewRoute.POST(request('POST', `/api/projects/${siteId}/preview`, { op: 'start' }, 'work'), params(siteId))).status, 409);
  assert.equal((await previewRoute.POST(request('POST', `/api/projects/${workId}/preview`, { op: 'start' }), params(workId))).status, 409);
  assert.equal(staticPreviews().forProject(workId), undefined);
  // No access cookie: refused before anything.
  const anonymous = new Request(`${ORIGIN}/api/projects/${siteId}/preview`, { headers: { host: '127.0.0.1:4317' } });
  assert.equal((await previewRoute.GET(anonymous, params(siteId))).status, 403);

  const started = await previewRoute.POST(request('POST', `/api/projects/${siteId}/preview`, { op: 'start' }), params(siteId));
  assert.equal(started.status, 201);
  const service = (await started.json() as { service: { id: string; url: string; portConfirmed: boolean; label: string } }).service;
  assert.equal(service.label, 'Static preview');
  assert.equal(service.portConfirmed, true);
  const running = await strategy(siteId);
  assert.equal(running.body['strategy'], 'static');
  assert.equal((running.body['service'] as { id: string }).id, service.id);
  assert.match(String(running.body['version']), /^[0-9a-f]{16}$/);
  const version = await previewRoute.GET(request('GET', `/api/projects/${siteId}/preview?only=version`), params(siteId));
  assert.deepEqual(Object.keys(await version.json() as object).sort(), ['running', 'version']);

  // Listed with the services Axio started, in Personal mode only.
  const listed = await (await servicesRoute.GET(request('GET', '/api/services'))).json() as { services: { id: string; projectName: string }[] };
  assert.equal(listed.services.find(item => item.id === service.id)?.projectName, 'Site');
  const inWork = await (await servicesRoute.GET(request('GET', '/api/services', undefined, 'work'))).json() as { services: { id: string }[] };
  assert.equal(inWork.services.some(item => item.id === service.id), false);
  // Only stop applies to it, through the same route.
  assert.equal((await serviceRoute.POST(request('POST', `/api/services/${service.id}`, { op: 'restart' }), params(service.id))).status, 409);
  const stop = await serviceRoute.POST(request('POST', `/api/services/${service.id}`, { op: 'stop' }), params(service.id));
  assert.equal(stop.status, 200);
  assert.equal(staticPreviews().forProject(siteId), undefined);

  // Removing the project from Axio closes its static preview.
  assert.ok((await staticPreviews().start(siteId)).ok);
  const removed = await projectRoute.DELETE(request('DELETE', `/api/projects/${siteId}?close=1`), params(siteId));
  assert.equal(removed.status, 200);
  assert.equal(staticPreviews().forProject(siteId), undefined);
});
