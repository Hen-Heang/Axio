import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * Work-mode routes against a temporary data home, with the Demo source (synthetic).
 * No WE-ADP server is contacted.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-work-routes-')));
const personalRepo = join(base, 'personal');
const workRepo = join(base, 'company');
await mkdir(personalRepo);
await mkdir(join(workRepo, 'olv-api'), { recursive: true });
await writeFile(join(workRepo, 'olv-api', 'pom.xml'), '<project/>');
const token = 'd'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;

const connection = await import('../app/api/work/connection/route');
const trds = await import('../app/api/work/trds/route');
const trd = await import('../app/api/work/trds/[key]/route');
const mapRoute = await import('../app/api/work/trds/[key]/map/route');
const openRoute = await import('../app/api/work/trds/[key]/open/route');
const results = await import('../app/api/work/trds/[key]/results/route');
const summary = await import('../app/api/work/trds/[key]/summary/route');
const importRoute = await import('../app/api/work/import/route');
const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const workspace = await import('../app/api/workspace/route');
const palette = await import('../app/api/palette/route');
const taskRoute = await import('../app/api/tasks/[id]/route');
const terminalsRoute = await import('../app/api/terminals/route');
const sessionsRoute = await import('../app/api/sessions/route');
const { work } = await import('../lib/server/context');

test.after(async () => {
  work().stop();
  await rm(base, { recursive: true, force: true });
});

const ORIGIN = 'http://127.0.0.1:4317';
function request(method: string, path: string, body?: unknown, extra: { mode?: string; headers?: Record<string, string> } = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: '127.0.0.1:4317',
      cookie: `ax_workbench=${token}${extra.mode ? `; axio_mode=${extra.mode}` : ''}`,
      ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }),
      ...extra.headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const key = (value: string) => ({ params: Promise.resolve({ key: value }) });

test('every Work route refuses a request without the token or from another origin', async () => {
  const noCookie = { cookie: '' };
  assert.equal((await connection.GET(request('GET', '/api/work/connection', undefined, { headers: noCookie }))).status, 403);
  assert.equal((await trds.POST(request('POST', '/api/work/trds', {}, { headers: { origin: 'http://evil.example' } }))).status, 403);
  assert.equal((await importRoute.POST(request('POST', '/api/work/import', { externalId: 'TRD-1', title: 't' }, { headers: noCookie }))).status, 403);
  assert.equal((await results.PUT(request('PUT', '/api/work/trds/demo--x/results', {}, { headers: noCookie }), key('demo--x'))).status, 403);
  assert.equal((await openRoute.POST(request('POST', '/api/work/trds/demo--x/open', {}, { headers: noCookie }), key('demo--x'))).status, 403);
});

test('without a source, Work reports not configured and refresh is refused', async () => {
  const status = await (await connection.GET(request('GET', '/api/work/connection'))).json() as { state: string; source: string };
  assert.deepEqual([status.state, status.source], ['not-configured', 'none']);
  assert.equal((await trds.POST(request('POST', '/api/work/trds', {}))).status, 409);
});

test('My TRDs → select → map → open → verify → summary, with the Demo source; personal and work stay apart', async () => {
  const personal = await (await projects.POST(request('POST', '/api/projects', { root: personalRepo, name: 'h-space' }))).json() as { project: { id: string } };
  // Added while in Work mode: registered as a company repository.
  const company = await (await projects.POST(request('POST', '/api/projects', { root: workRepo, name: 'olv-root' }, { mode: 'work' }))).json() as { project: { id: string } };
  await tasks.POST(request('POST', '/api/tasks', { projectId: personal.project.id, title: 'Personal secret task' }));

  assert.equal((await connection.PUT(request('PUT', '/api/work/connection', { source: 'demo' }))).status, 200);
  const refreshed = await trds.POST(request('POST', '/api/work/trds', {}));
  assert.equal(refreshed.status, 200);
  const listed = await (await trds.GET(request('GET', '/api/work/trds'))).json() as { records: { key: string; externalId: string }[] };
  assert.equal(listed.records.length, 4); // three open demo TRDs and one completed in WE-ADP
  const id = 'demo--demo-000000-001';

  // Detail: criteria and (none for this one) review.
  const detail = await trd.POST(request('POST', `/api/work/trds/${id}`, {}), key(id));
  assert.equal(detail.status, 200);

  // Opening needs a repository first; mapping marks the project as Work.
  assert.equal((await openRoute.POST(request('POST', `/api/work/trds/${id}/open`, {}), key(id))).status, 409);
  const personalMap = await mapRoute.POST(request('POST', `/api/work/trds/${id}/map`, { projectId: personal.project.id }), key(id));
  assert.equal(personalMap.status, 409, 'a Personal repository was mapped without being moved to Work');
  const modules = await (await mapRoute.GET(request('GET', `/api/work/trds/${id}/map?projectId=${company.project.id}`))).json() as { modules: string[] };
  assert.deepEqual(modules.modules, ['olv-api']);
  assert.equal((await mapRoute.POST(request('POST', `/api/work/trds/${id}/map`, { projectId: company.project.id, module: 'olv-api' }), key(id))).status, 200);
  const opened = await (await openRoute.POST(request('POST', `/api/work/trds/${id}/open`, {}), key(id))).json() as { taskId: string; created: boolean };
  assert.equal(opened.created, true);

  // Verification: an AI claim is refused as a pass; human evidence is accepted.
  const ai = await results.PUT(request('PUT', `/api/work/trds/${id}/results`, { criterionId: 'AC-01', state: 'passed', evidence: { kind: 'ai', text: 'looks done' } }), key(id));
  assert.equal(ai.status, 400);
  const human = await results.PUT(request('PUT', `/api/work/trds/${id}/results`, { criterionId: 'AC-01', state: 'passed', evidence: { kind: 'human', text: 'Download asked for the second factor' } }), key(id));
  const view = await human.json() as { readiness: { verified: number; total: number; ready: boolean } };
  assert.deepEqual([view.readiness.verified, view.readiness.total, view.readiness.ready], [1, 5, false]);
  const blocked = await results.PUT(request('PUT', `/api/work/trds/${id}/results`, { criterionId: 'AC-04', state: 'blocked' }), key(id));
  assert.equal(blocked.status, 400, 'blocked without a reason');

  const quick = await (await summary.GET(request('GET', `/api/work/trds/${id}/summary?lang=ko`), key(id))).json() as { text: string; format: string };
  assert.equal(quick.format, 'quick', 'quick update is the default');
  assert.match(quick.text, /완료 조건 5건 중 1건 확인했습니다/);
  const draft = await (await summary.GET(request('GET', `/api/work/trds/${id}/summary?lang=ko&format=detailed`), key(id))).json() as { text: string };
  assert.match(draft.text, /AC-01 확인 완료/);
  assert.match(draft.text, /AC-02 미확인/);

  // Isolation: the sidebar and search in each mode.
  const workTree = await (await workspace.GET(request('GET', '/api/workspace', undefined, { mode: 'work' }))).json() as { projects: { id: string; tasks: { title: string }[] }[] };
  const personalTree = await (await workspace.GET(request('GET', '/api/workspace', undefined, { mode: 'personal' }))).json() as { projects: { id: string; tasks: { title: string }[] }[] };
  assert.deepEqual(workTree.projects.map(project => project.id), [company.project.id]);
  assert.deepEqual(personalTree.projects.map(project => project.id), [personal.project.id]);
  assert.ok(personalTree.projects.flatMap(project => project.tasks).every(task => !task.title.includes('DEMO-')), 'a Work task appeared in Personal');
  const workSearch = await (await palette.GET(request('GET', '/api/palette', undefined, { mode: 'work' }))).json() as { tasks: { title: string }[] };
  assert.ok(workSearch.tasks.every(task => task.title !== 'Personal secret task'), 'a personal task appeared in Work search');

  // Server-side boundaries: lists hold only the mode's records, and a direct request for
  // the other mode's task, terminal or session is refused without stopping anything.
  const personalTasks = await (await tasks.GET(request('GET', '/api/tasks', undefined, { mode: 'personal' }))).json() as { tasks: { id: string; title: string; projectId: string }[] };
  const workTasks = await (await tasks.GET(request('GET', '/api/tasks', undefined, { mode: 'work' }))).json() as { tasks: { id: string; projectId: string }[] };
  assert.ok(personalTasks.tasks.every(task => task.projectId === personal.project.id));
  assert.deepEqual(workTasks.tasks.map(task => task.id), [opened.taskId]);
  const personalTask = personalTasks.tasks.find(task => task.title === 'Personal secret task')!;
  const taskParams = (value: string) => ({ params: Promise.resolve({ id: value }) });
  const crossed = await taskRoute.GET(request('GET', `/api/tasks/${personalTask.id}`, undefined, { mode: 'work' }), taskParams(personalTask.id));
  assert.equal(crossed.status, 409);
  assert.equal(((await crossed.json()) as { code: string }).code, 'other-mode');
  assert.equal((await taskRoute.GET(request('GET', `/api/tasks/${personalTask.id}`, undefined, { mode: 'personal' }), taskParams(personalTask.id))).status, 200);
  assert.equal((await terminalsRoute.POST(request('POST', '/api/terminals', { taskId: personalTask.id, cols: 80, rows: 24 }, { mode: 'work' }))).status, 409, 'a Work page opened a terminal in a Personal task');
  assert.equal((await terminalsRoute.GET(request('GET', `/api/terminals?taskId=${personalTask.id}`, undefined, { mode: 'work' }))).status, 409);
  assert.equal((await sessionsRoute.POST(request('POST', '/api/sessions', { taskId: personalTask.id, provider: 'claude-code' }, { mode: 'work' }))).status, 409, 'a Work page started a session in a Personal task');
  const workProjectsList = await (await projects.GET(request('GET', '/api/projects', undefined, { mode: 'work' }))).json() as { projects: { id: string }[] };
  assert.deepEqual(workProjectsList.projects.map(project => project.id), [company.project.id]);
  const workSessions = await (await sessionsRoute.GET(request('GET', '/api/sessions', undefined, { mode: 'work' }))).json() as { sessions: unknown[] };
  assert.equal(workSessions.sessions.length, 0);

  // A refresh keeps the local result.
  await trds.POST(request('POST', '/api/work/trds', {}));
  const again = await (await trd.GET(request('GET', `/api/work/trds/${id}`), key(id))).json() as { record: { local: { results: Record<string, unknown>; taskId: string } } };
  assert.ok(again.record.local.results['AC-01']);
  assert.equal(again.record.local.taskId, opened.taskId);
});

test('the endpoint is never echoed back and only safe shapes are stored', async () => {
  const bad = await connection.PUT(request('PUT', '/api/work/connection', { source: 'we-adp', endpoint: 'http://example.com/mcp' }));
  assert.equal(bad.status, 400);
  const good = await connection.PUT(request('PUT', '/api/work/connection', { endpoint: 'http://10.9.8.7:9000/mcp' }));
  const body = await good.text();
  assert.equal(good.status, 200);
  assert.doesNotMatch(body, /10\.9\.8\.7/);
  const status = await (await connection.GET(request('GET', '/api/work/connection'))).text();
  assert.doesNotMatch(status, /10\.9\.8\.7/);
  await connection.PUT(request('PUT', '/api/work/connection', { source: 'none' }));
});
