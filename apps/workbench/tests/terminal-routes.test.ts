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
const feed = await import('../app/api/terminals/events/route');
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
  assert.equal((await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`, undefined, noCookie))).status, 403);
  assert.equal((await feed.GET(request('GET', '/api/terminals/events?taskId=../x'))).status, 404);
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

  const events = await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`));
  assert.equal(events.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const typed = await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'status please\r' }), two(terminal.id, 'input'));
  assert.equal(typed.status, 204);
  const stream = await readEvents(events, text => text.includes('fake-shell echo: status please'));
  assert.match(stream, /event: output/);
  assert.match(stream, /token=absent/);
  assert.match(stream, /fake-shell echo: status please/);

  assert.match(stream, /^event: terminals\n/);
  // A new connection starts with the list, then what each terminal printed so far.
  const again = await readEvents(await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`)), text => text.includes('status please'));
  assert.match(again, new RegExp(`^event: terminals\\ndata: \\[\\{"id":"${terminal.id}"`));
  assert.match(again, new RegExp(`event: replay\\ndata: \\{"id":"${terminal.id}","data":"[^\\n]*FAKE-SHELL`));
  assert.match(again, /FAKE-SHELL/);
  // The startup question ConPTY asks is answered by the server and never reaches the page.
  assert.doesNotMatch(again, /\\u001b\[c/);

  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/resize`, { cols: 120, rows: 40 }), two(terminal.id, 'resize'))).status, 204);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 42 }), two(terminal.id, 'input'))).status, 400);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/run`, {}), two(terminal.id, 'run'))).status, 404);

  // Closing it is announced to every page watching the task.
  const watching = await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`));
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'))).status, 204);
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'))).status, 404);
  const closed = await readEvents(watching, text => text.includes('event: closed'));
  assert.match(closed, new RegExp(`event: closed\\ndata: \\{"id":"${terminal.id}"\\}`));
  const after = await readEvents(await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`)), text => text.includes('event: terminals'));
  assert.match(after, /^event: terminals\ndata: \[\]/);
});

test('a shell that exits reports its code, and an unknown task opens nothing', async () => {
  const created = await list.POST(request('POST', '/api/terminals', { taskId }));
  const { terminal } = await created.json() as { terminal: { id: string } };
  const events = await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`));
  await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'exit\r' }), two(terminal.id, 'input'));
  const stream = await readEvents(events, text => text.includes('event: exit'));
  assert.match(stream, new RegExp(`event: exit\\ndata: \\{"id":"${terminal.id}","exitCode":3,"stopped":false\\}`));
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'x' }), two(terminal.id, 'input'))).status, 409);
  await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'));

  assert.equal((await list.POST(request('POST', '/api/terminals', { taskId: 'task-nope' }))).status, 404);
  assert.equal((await list.GET(request('GET', '/api/terminals?taskId=../x'))).status, 404);
});

test('a page that stops reading is disconnected once a megabyte is waiting for it', async () => {
  const created = await list.POST(request('POST', '/api/terminals', { taskId }));
  const { terminal } = await created.json() as { terminal: { id: string } };
  const response = await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`));
  const reader = response.body!.getReader();
  // Nothing is read while the shell prints well over the budget.
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'flood\r' }), two(terminal.id, 'input'))).status, 204);
  // Let the shell print while nothing reads.
  await new Promise(resolve => setTimeout(resolve, 4000));
  let total = 0;
  let ended = false;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const chunk = await reader.read();
    if (chunk.done) {
      ended = true;
      break;
    }
    total += chunk.value.byteLength;
  }
  assert.ok(ended, `the stream was closed (${total} bytes read)`);
  assert.ok(total < 3 * 1024 * 1024, `only a bounded amount was queued (${total} bytes)`);
  await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'));
});

test('a page that reconnects to four full terminals is redrawn and stays connected', async () => {
  const ids: string[] = [];
  for (let index = 0; index < 4; index += 1) {
    const created = await list.POST(request('POST', '/api/terminals', { taskId }));
    assert.equal(created.status, 201);
    ids.push((await created.json() as { terminal: { id: string } }).terminal.id);
  }
  try {
  // Fill every terminal's kept output (512 KB each), with no page reading.
  for (const id of ids) assert.equal((await action.POST(request('POST', `/api/terminals/${id}/input`, { data: 'flood\r' }), two(id, 'input'))).status, 204);
  await new Promise(resolve => setTimeout(resolve, 5000));

  // The redraw alone is over 2 MB, more than the slow-reader budget: it must not count.
  const response = await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`));
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let ended = false;
  const replays = () => (text.match(/event: replay\n/g) ?? []).length;
  const deadline = Date.now() + 15_000;
  let pending = reader.read();
  let typed = false;
  while (Date.now() < deadline && !text.includes('fake-shell echo: still here')) {
    const chunk = await Promise.race([pending, new Promise<null>(resolve => setTimeout(() => resolve(null), 250))]);
    if (chunk !== null) {
      if (chunk.done) { ended = true; break; }
      text += decoder.decode(chunk.value, { stream: true });
      pending = reader.read();
    }
    if (!typed && replays() === 4) {
      typed = true;
      await action.POST(request('POST', `/api/terminals/${ids[0]}/input`, { data: 'still here\r' }), two(ids[0]!, 'input'));
    }
  }
  await reader.cancel().catch(() => undefined);
  assert.equal(ended, false, 'the stream stayed open after the redraw');
  assert.equal(replays(), 4, 'every terminal was redrawn');
  assert.ok(text.length > 2 * 1024 * 1024, `the redraw carried the kept output (${text.length} characters)`);
  assert.match(text, /fake-shell echo: still here/, 'live output still arrives after the redraw');
  } finally {
    for (const id of ids) await action.POST(request('POST', `/api/terminals/${id}/close`, {}), two(id, 'close'));
  }
});

test('stop keeps a terminal and its output, rename changes its label, and the list spans every task', async () => {
  const created = await list.POST(request('POST', '/api/terminals', { taskId }));
  const { terminal } = await created.json() as { terminal: { id: string } };
  try {
    // Stop and rename need the token and the same origin, like every terminal route.
    assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/stop`, {}, { cookie: '' }), two(terminal.id, 'stop'))).status, 403);
    assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/rename`, { title: 'x' }, { origin: 'https://example.com' }), two(terminal.id, 'rename'))).status, 403);

    const renamed = await action.POST(request('POST', `/api/terminals/${terminal.id}/rename`, { title: '  API server ' }), two(terminal.id, 'rename'));
    assert.equal(renamed.status, 200);
    assert.equal((await renamed.json() as { terminal: { title: string } }).terminal.title, 'API server');
    assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/rename`, { title: '' }), two(terminal.id, 'rename'))).status, 400);

    // Without taskId: every terminal, with its task's title, and no output.
    const all = await (await list.GET(request('GET', '/api/terminals'))).json() as { terminals: { id: string; title: string; taskTitle: string | null; replay?: string }[] };
    const mine = all.terminals.find(item => item.id === terminal.id);
    assert.equal(mine?.title, 'API server');
    assert.equal(mine?.taskTitle, 'Add order cancellation');
    assert.equal('replay' in (mine ?? {}), false);

    const events = await feed.GET(request('GET', `/api/terminals/events?taskId=${taskId}`));
    const stopped = await action.POST(request('POST', `/api/terminals/${terminal.id}/stop`, {}), two(terminal.id, 'stop'));
    assert.equal(stopped.status, 200);
    const body = await stopped.json() as { terminal: { status: string; stopped: boolean } };
    assert.deepEqual([body.terminal.status, body.terminal.stopped], ['exited', true]);
    const stream = await readEvents(events, text => text.includes('"stopped":true'));
    assert.match(stream, new RegExp(`event: exit\\ndata: \\{"id":"${terminal.id}","exitCode":null,"stopped":true\\}`));
    // Still listed after the stop, as exited.
    const listed = await (await list.GET(request('GET', `/api/terminals?taskId=${taskId}`))).json() as { terminals: { id: string; status: string }[] };
    assert.deepEqual(listed.terminals.map(item => [item.id, item.status]), [[terminal.id, 'exited']]);
    assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/input`, { data: 'x' }), two(terminal.id, 'input'))).status, 409);
  } finally {
    await action.POST(request('POST', `/api/terminals/${terminal.id}/close`, {}), two(terminal.id, 'close'));
  }
  assert.equal((await action.POST(request('POST', `/api/terminals/${terminal.id}/stop`, {}), two(terminal.id, 'stop'))).status, 404);
});
