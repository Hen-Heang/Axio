import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * The terminal routes, called directly with standard Request objects against a
 * temporary data home. The shell is the fake in fixtures/, enabled through the
 * test-only override, so no real shell runs.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-terminal-routes-')));
const repo = join(base, 'repo');
await mkdir(repo);
const token = 'e'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;
process.env['AX_WORKBENCH_TEST'] = '1';
process.env['AX_WORKBENCH_TERMINAL_SHELL'] = fileURLToPath(new URL('./fixtures/fake-shell.mjs', import.meta.url));

const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const list = await import('../app/api/terminals/route');
const action = await import('../app/api/terminals/[id]/[action]/route');
const { terminals } = await import('../lib/server/context');

test.after(async () => {
  terminals().closeAll();
  // A closed terminal's process ends a moment later and holds its folder until then.
  await rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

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
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const two = (id: string, name: string) => ({ params: Promise.resolve({ id, action: name }) });

let taskId = '';

test.before(async () => {
  const added = await projects.POST(request('POST', '/api/projects', { root: repo, name: 'Orders' }));
  const { project } = await added.json() as { project: { id: string } };
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Add order cancellation' }));
  taskId = (await created.json() as { task: { id: string } }).task.id;
});

/** Reads server-sent events until `done` says the text so far is enough. */
async function readEvents(response: Response, done: (text: string) => boolean): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const deadline = Date.now() + 10_000;
  // One read stays pending across timeouts, so no chunk is dropped.
  let pending = reader.read();
  while (!done(text) && Date.now() < deadline) {
    const chunk = await Promise.race([pending, new Promise<null>(resolve => setTimeout(() => resolve(null), 500))]);
    if (chunk === null) continue;
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
    pending = reader.read();
  }
  await reader.cancel();
  return text;
}

test('every terminal route needs the token and a same-origin request', async () => {
  const noCookie = { cookie: '' };
  assert.equal((await list.GET(request('GET', `/api/terminals?taskId=${taskId}`, undefined, noCookie))).status, 403);
  assert.equal((await list.POST(request('POST', '/api/terminals', { taskId }, noCookie))).status, 403);
  assert.equal((await list.POST(request('POST', '/api/terminals', { taskId }, { origin: 'https://example.com' }))).status, 403);
  assert.equal((await action.POST(request('POST', '/api/terminals/term-000000000000/input', { data: 'x' }, noCookie), two('term-000000000000', 'input'))).status, 403);
  assert.equal((await action.GET(request('GET', '/api/terminals/term-000000000000/events', undefined, noCookie), two('term-000000000000', 'events'))).status, 403);
  assert.equal(terminals().size, 0, 'nothing started');
});

test('a terminal opens in the project, echoes input over events, redraws on reconnect, and closes', async () => {
  // Launch settings in the body are ignored: the server picks the shell and the folder.
  const created = await list.POST(request('POST', '/api/terminals', { taskId, cols: 90, rows: 20, shell: 'cmd.exe', args: ['/c', 'echo hi'], cwd: base, env: { X: '1' } }));
  assert.equal(created.status, 201);
  const { terminal } = await created.json() as { terminal: { id: string; cwd: string; status: string } };
  assert.equal(terminal.cwd, repo);
  assert.equal(terminal.status, 'running');

  const listed = await (await list.GET(request('GET', `/api/terminals?taskId=${taskId}`))).json() as { terminals: { id: string }[] };
  assert.deepEqual(listed.terminals.map(item => item.id), [terminal.id]);

  const events = await action.GET(request('GET', `/api/terminals/${terminal.id}/events`), two(terminal.id, 'events'));
  assert.equal(events.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const typed = await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'status please\r' }), two(terminal.id, 'input'));
  assert.equal(typed.status, 204);
  const stream = await readEvents(events, text => text.includes('fake-shell echo: status please'));
  assert.match(stream, /event: output/);
  assert.match(stream, /token=absent/);
  assert.match(stream, /fake-shell echo: status please/);

  // A new connection starts with what was printed so far.
  const again = await readEvents(await action.GET(request('GET', `/api/terminals/${terminal.id}/events`), two(terminal.id, 'events')), text => text.includes('status please'));
  assert.match(again, /^event: replay\n/);
  assert.match(again, /FAKE-SHELL/);
  // The startup question ConPTY asks is answered by the server and never reaches the page.
  assert.doesNotMatch(again, /\\u001b\[c/);

  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/resize`, { cols: 120, rows: 40 }), two(terminal.id, 'resize'))).status, 204);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 42 }), two(terminal.id, 'input'))).status, 400);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/run`, {}), two(terminal.id, 'run'))).status, 404);

  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'))).status, 204);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'))).status, 404);
  const gone = await readEvents(await action.GET(request('GET', `/api/terminals/${terminal.id}/events`), two(terminal.id, 'events')), text => text.includes('gone'));
  assert.match(gone, /event: gone/);
});

test('a shell that exits reports its code, and an unknown task opens nothing', async () => {
  const created = await list.POST(request('POST', '/api/terminals', { taskId }));
  const { terminal } = await created.json() as { terminal: { id: string } };
  const events = await action.GET(request('GET', `/api/terminals/${terminal.id}/events`), two(terminal.id, 'events'));
  await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'exit\r' }), two(terminal.id, 'input'));
  const stream = await readEvents(events, text => text.includes('event: exit'));
  assert.match(stream, /event: exit\ndata: \{"exitCode":3\}/);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'x' }), two(terminal.id, 'input'))).status, 409);
  await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'));

  assert.equal((await list.POST(request('POST', '/api/terminals', { taskId: 'task-nope' }))).status, 404);
  assert.equal((await list.GET(request('GET', '/api/terminals?taskId=../x'))).status, 404);
});
