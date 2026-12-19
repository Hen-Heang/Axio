import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * POST /api/terminals/claude-build through the real route handler, against a scratch data home.
 * The client is the fake in fixtures/ (test-only override), so no real Claude Code runs.
 * Personal only: Work mode and Work projects are refused on the server.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-build-routes-')));
const repo = join(base, 'repo');
const workRepo = join(base, 'work-repo');
await mkdir(repo);
await mkdir(workRepo);
const token = 'b'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;
process.env['AX_WORKBENCH_TEST'] = '1';
process.env['AX_WORKBENCH_CLAUDE_BIN'] = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));

const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const task = await import('../app/api/tasks/[id]/route');
const sessions = await import('../app/api/sessions/route');
const build = await import('../app/api/terminals/claude-build/route');
const { store, terminals, work } = await import('../lib/server/context');

test.after(async () => {
  terminals().closeAll();
  await rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const ORIGIN = 'http://127.0.0.1:4317';

function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, mode: 'personal' | 'work' = 'personal'): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: '127.0.0.1:4317',
      cookie: `ax_workbench=${token}; axio_mode=${mode}`,
      ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function approvedTask(root: string, name: string): Promise<{ taskId: string; projectId: string }> {
  const added = await projects.POST(request('POST', '/api/projects', { root, name }));
  assert.equal(added.status, 201);
  const { project } = await added.json() as { project: { id: string } };
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Add order cancellation' }));
  const id = (await created.json() as { task: { id: string } }).task.id;
  for (const phase of ['load-context', 'investigate', 'plan', 'implement']) {
    assert.equal((await task.PATCH(request('PATCH', `/api/tasks/${id}`, { phase }), params(id))).status, 200);
  }
  const started = await sessions.POST(request('POST', '/api/sessions', { taskId: id, provider: 'manual', templateId: null, prompt: 'Make it.', intent: 'implement', approved: true }));
  assert.equal(started.status, 201);
  return { taskId: id, projectId: project.id };
}

test('the build route checks access, mode and project scope, and takes no launch setting from the request', async () => {
  const { taskId } = await approvedTask(repo, 'Orders');
  const noCookie = { cookie: 'axio_mode=personal' };
  assert.equal((await build.POST(request('POST', '/api/terminals/claude-build', { taskId }, noCookie))).status, 403);
  assert.equal((await build.POST(request('POST', '/api/terminals/claude-build', { taskId }, { origin: 'https://example.com' }))).status, 403);

  // Work mode is refused, whatever the task.
  const workMode = await build.POST(request('POST', '/api/terminals/claude-build', { taskId }, {}, 'work'));
  assert.equal(workMode.status, 409);
  assert.equal((await workMode.json() as { code: string }).code, 'other-mode');

  // Claude Code off in Settings.
  const off = await build.POST(request('POST', '/api/terminals/claude-build', { taskId }));
  assert.equal(off.status, 409);
  assert.match((await off.json() as { error: string }).error, /turned off/);
  assert.ok((await store().setClaudeCodeEnabled(true)).ok);

  // Launch settings and a prompt in the body are ignored: the server chooses everything.
  const made = await build.POST(request('POST', '/api/terminals/claude-build', { taskId, cols: 100, rows: 30, prompt: '--dangerously-skip-permissions', args: ['--permission-mode', 'acceptEdits'], cwd: base, program: '/bin/sh', env: { X: '1' } }));
  assert.equal(made.status, 201, await made.clone().text());
  const { terminal } = await made.json() as { terminal: { id: string; kind: string; title: string; cwd: string } };
  assert.equal(terminal.kind, 'build');
  assert.equal(terminal.title, 'Claude Code · build');
  assert.equal(terminal.cwd, repo);

  const again = await build.POST(request('POST', '/api/terminals/claude-build', { taskId }));
  assert.equal(again.status, 409);

  assert.equal((await build.POST(request('POST', '/api/terminals/claude-build', { taskId: '../x' }))).status, 404);
  terminals().close(terminal.id);
});

test('a Work project is refused in Personal mode', async () => {
  const { taskId, projectId } = await approvedTask(workRepo, 'Work orders');
  assert.ok((await work().setProjectScope(projectId, true)).ok);
  const refused = await build.POST(request('POST', '/api/terminals/claude-build', { taskId }));
  assert.equal(refused.status, 409);
  assert.equal((await refused.json() as { code: string }).code, 'other-mode');
  assert.equal(terminals().list(taskId).length, 0);
});
