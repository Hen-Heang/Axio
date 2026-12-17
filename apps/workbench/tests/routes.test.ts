import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * The route handlers are exercised directly with standard Request objects, against a
 * temporary data home. This covers the HTTP contract — access refusal, body limits,
 * status codes, and that only editable fields are taken from a body — without a
 * browser or a running server.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-routes-')));
const repo = join(base, 'repo');
await mkdir(repo);
const token = 'c'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;

const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const task = await import('../app/api/tasks/[id]/route');
const workspace = await import('../app/api/workspace/route');
const palette = await import('../app/api/palette/route');
const project = await import('../app/api/projects/[id]/route');

test.after(() => rm(base, { recursive: true, force: true }));

const ORIGIN = 'http://127.0.0.1:4317';

function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: '127.0.0.1:4317',
      cookie: `ax_workbench=${token}`,
      ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

test('the full round trip: register, create, edit, reopen', async () => {
  const added = await projects.POST(request('POST', '/api/projects', { root: repo, name: 'Demo' }));
  assert.equal(added.status, 201);
  const { project } = await added.json() as { project: { id: string; root: string } };
  assert.equal(project.root, repo);

  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'First task', acceptanceChecks: ['It works'] }));
  assert.equal(created.status, 201);
  const { task: record } = await created.json() as { task: { id: string; phase: string } };
  assert.equal(record.phase, 'requirement');

  const edited = await task.PATCH(request('PATCH', `/api/tasks/${record.id}`, {
    phase: 'load-context',
    status: 'blocked',
    id: 'hijacked',
    projectId: 'elsewhere',
    createdAt: '2000-01-01T00:00:00.000Z',
  }), params(record.id));
  assert.equal(edited.status, 200);

  const reopened = await task.GET(request('GET', `/api/tasks/${record.id}`), params(record.id));
  const { task: again } = await reopened.json() as { task: { id: string; projectId: string; phase: string; status: string; createdAt: string } };
  assert.deepEqual([again.id, again.projectId, again.phase, again.status], [record.id, project.id, 'load-context', 'blocked']);
  assert.notEqual(again.createdAt, '2000-01-01T00:00:00.000Z');

  const listed = await tasks.GET(request('GET', `/api/tasks?project=${project.id}`));
  assert.equal(((await listed.json()) as { tasks: unknown[] }).tasks.length, 1);
});

test('invalid input gets a client error with a reason, never a server error', async () => {
  const cases: [Response, number][] = [
    [await projects.POST(request('POST', '/api/projects', { root: 'relative/dir' })), 400],
    [await projects.POST(request('POST', '/api/projects', { root: join(base, 'missing') })), 400],
    [await projects.POST(request('POST', '/api/projects', '{ broken')), 400],
    [await projects.POST(request('POST', '/api/projects', [1, 2])), 400],
    [await projects.POST(request('POST', '/api/projects', { root: repo }, { 'content-type': 'text/plain' })), 415],
    [await projects.POST(request('POST', '/api/projects', { root: 'x'.repeat(70 * 1024) })), 413],
    [await tasks.POST(request('POST', '/api/tasks', { projectId: 'nobody', title: 'x' })), 400],
    [await task.GET(request('GET', '/api/tasks/..%2Fprojects'), params('../projects')), 404],
    [await task.PATCH(request('PATCH', '/api/tasks/task-0', { acceptanceChecks: 'nope' }), params('task-0')), 400],
    [await task.PATCH(request('PATCH', '/api/tasks/task-0', { title: 'x' }), params('task-0')), 404],
  ];
  for (const [response, status] of cases) {
    assert.equal(response.status, status);
    assert.equal(typeof ((await response.json()) as { error?: unknown }).error, 'string');
  }
});

test('every handler refuses a request that fails the access rules', async () => {
  const hostile = [
    { host: 'evil.example:4317' },
    { cookie: 'ax_workbench=wrong' },
    { cookie: '' },
  ];
  for (const headers of hostile) {
    assert.equal((await projects.GET(request('GET', '/api/projects', undefined, headers))).status, 403);
    assert.equal((await tasks.GET(request('GET', '/api/tasks', undefined, headers))).status, 403);
    assert.equal((await task.GET(request('GET', '/api/tasks/task-0', undefined, headers), params('task-0'))).status, 403);
    assert.equal((await workspace.GET(request('GET', '/api/workspace', undefined, headers))).status, 403);
    assert.equal((await palette.GET(request('GET', '/api/palette', undefined, headers))).status, 403);
  }
  const crossSite = await projects.POST(request('POST', '/api/projects', { root: repo }, { origin: 'http://evil.example' }));
  assert.equal(crossSite.status, 403);
  const noOrigin = new Request(`${ORIGIN}/api/tasks`, {
    method: 'POST',
    headers: { host: '127.0.0.1:4317', cookie: `ax_workbench=${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ projectId: 'x', title: 'x' }),
  });
  assert.equal((await tasks.POST(noOrigin)).status, 403);
});

test('the workspace tree lists projects and tasks by name only, never their descriptions', async () => {
  const added = await projects.POST(request('POST', '/api/projects', { root: await realpath(await mkdtemp(join(base, 'tree-'))), name: 'Tree demo' }));
  assert.equal(added.status, 201);
  const { project } = await added.json() as { project: { id: string } };
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Visible title', description: 'Private requirement text' }));
  assert.equal(created.status, 201);
  const response = await workspace.GET(request('GET', '/api/workspace'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  assert.ok(!text.includes('Private requirement text'));
  const body = JSON.parse(text) as { projects: { id: string; name: string; tasks: { title: string; sessions: unknown[] }[] }[] };
  const node = body.projects.find(item => item.id === project.id);
  assert.equal(node?.name, 'Tree demo');
  assert.deepEqual(node?.tasks.map(item => [item.title, item.sessions.length]), [['Visible title', 0]]);
});

test('the palette index lists names, titles and statuses, never task descriptions', async () => {
  const added = await projects.POST(request('POST', '/api/projects', { root: await realpath(await mkdtemp(join(base, 'palette-'))), name: 'Palette demo' }));
  const { project } = await added.json() as { project: { id: string } };
  await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Findable title', description: 'Secret requirement text' }));
  const response = await palette.GET(request('GET', '/api/palette'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  assert.ok(!text.includes('Secret requirement text'));
  const body = JSON.parse(text) as { tasks: { title: string; projectName: string; phase: string }[]; templates: { id: string }[] };
  const task = body.tasks.find(item => item.title === 'Findable title');
  assert.deepEqual(task && { projectName: task.projectName, phase: task.phase }, { projectName: 'Palette demo', phase: 'Requirement' });
  assert.ok(body.templates.some(template => template.id === 'investigate'));
});

test('DELETE /api/projects/[id] removes only the record, refuses a cross-site request, and 404s an unknown id', async () => {
  const root = await realpath(await mkdtemp(join(base, 'remove-')));
  const added = await projects.POST(request('POST', '/api/projects', { root, name: 'Remove demo' }));
  const { project: record } = await added.json() as { project: { id: string } };
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: record.id, title: 'Kept task' }));
  const { task: kept } = await created.json() as { task: { id: string } };
  const crossSite = await project.DELETE(request('DELETE', `/api/projects/${record.id}`, undefined, { origin: 'http://evil.example' }), params(record.id));
  assert.equal(crossSite.status, 403);
  const removed = await project.DELETE(request('DELETE', `/api/projects/${record.id}`), params(record.id));
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json().then(body => (body as { tasks: number; trds: number })).then(({ tasks, trds }) => ({ tasks, trds })), { tasks: 1, trds: 0 });
  const listed = await (await projects.GET(request('GET', '/api/projects'))).json() as { projects: { id: string }[] };
  assert.ok(!listed.projects.some(entry => entry.id === record.id));
  assert.equal((await task.GET(request('GET', `/api/tasks/${kept.id}`), params(kept.id))).status, 200, 'the task was deleted');
  assert.equal((await project.DELETE(request('DELETE', `/api/projects/${record.id}`), params(record.id))).status, 404);
});
