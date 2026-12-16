import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * The read-only file explorer through its route, against a scratch data home and a
 * scratch Git repository. A path from the request is only looked up in Git's list of
 * the project, so ignored files, credential-like files, links, binaries and anything
 * outside the folder are never read.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-files-')));
const repo = join(base, 'repo');
const outside = join(base, 'outside.txt');
const token = 'f'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;

const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const files = await import('../app/api/tasks/[id]/files/route');
const { MAX_VIEW_BYTES } = await import('../lib/server/project-files');

test.after(() => rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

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

const params = (id: string) => ({ params: Promise.resolve({ id }) });

function git(...args: string[]): void {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

let taskId = '';
let linksMade = false;

async function read(taskPath: string, extra: Record<string, string> = {}) {
  const query = new URLSearchParams(extra).toString();
  return files.GET(request('GET', `/api/tasks/${taskPath}/files${query ? `?${query}` : ''}`), params(taskPath));
}

test.before(async () => {
  await mkdir(join(repo, 'src', 'deep'), { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'AX Test');
  git('config', 'user.email', 'ax@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  await writeFile(join(repo, '.gitignore'), 'ignored.txt\nbuild/\n');
  await writeFile(join(repo, 'README.md'), '# Fixture\nsecond line\n');
  await writeFile(join(repo, 'src', 'app.ts'), 'export const answer = 42;\n');
  await writeFile(join(repo, 'src', 'deep', 'note.txt'), 'deep\n');
  await writeFile(join(repo, '.env'), 'SECRET=never-shown\n');
  await writeFile(join(repo, 'ignored.txt'), 'ignored\n');
  await mkdir(join(repo, 'build'));
  await writeFile(join(repo, 'build', 'out.js'), 'built\n');
  await writeFile(join(repo, 'image.bin'), Buffer.from([0x89, 0x50, 0x00, 0x01, 0x02]));
  await writeFile(join(repo, 'big.txt'), 'x'.repeat(MAX_VIEW_BYTES + 1));
  await mkdir(join(repo, '.ax', 'runs'), { recursive: true });
  await writeFile(join(repo, '.ax', 'runs', 'run.json'), '{}\n');
  await writeFile(outside, 'outside the project\n');
  await mkdir(join(base, 'outside-dir'));
  await writeFile(join(base, 'outside-dir', 'secret.txt'), 'outside folder\n');
  // A junction needs no privilege on Windows; elsewhere this is a directory link. Git lists files
  // through a junction on Windows, and lists only the link itself elsewhere.
  await symlink(join(base, 'outside-dir'), join(repo, 'linked'), 'junction');
  try {
    await symlink(outside, join(repo, 'link.txt'), 'file');
    linksMade = true;
  } catch {
    // Creating a symbolic link needs Developer Mode or elevation on Windows.
  }
  git('add', '--', '.gitignore', 'README.md', 'src/app.ts');
  git('commit', '-q', '-m', 'fixture');
  // Untracked but not ignored: listed too.
  await writeFile(join(repo, 'draft.md'), 'untracked draft\n');

  const added = await projects.POST(request('POST', '/api/projects', { root: repo, name: 'Files fixture' }));
  assert.equal(added.status, 201);
  const { project } = await added.json() as { project: { id: string } };
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Read files', acceptanceChecks: [] }));
  assert.equal(created.status, 201);
  taskId = (await created.json() as { task: { id: string } }).task.id;
});

test('the list is what Git lists, without ignored, credential-like or run-record paths', async () => {
  const response = await read(taskId);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json() as { files: string[]; truncated: boolean };
  assert.equal(body.truncated, false);
  for (const path of ['.gitignore', 'README.md', 'src/app.ts', 'src/deep/note.txt', 'draft.md', 'image.bin', 'big.txt']) {
    assert.ok(body.files.includes(path), `${path} is listed`);
  }
  for (const path of ['.env', 'ignored.txt', 'build/out.js', '.ax/runs/run.json']) {
    assert.ok(!body.files.includes(path), `${path} is not listed`);
  }
  assert.deepEqual(body.files, [...body.files].sort());
});

test('a listed text file is returned with its size', async () => {
  const response = await read(taskId, { path: 'src/app.ts' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { path: 'src/app.ts', size: 26, text: 'export const answer = 42;\n' });
  const untracked = await read(taskId, { path: 'draft.md' });
  assert.equal((await untracked.json() as { text: string }).text, 'untracked draft\n');
});

test('nothing outside the list is read, whatever the path says', async () => {
  for (const path of ['.env', 'ignored.txt', 'build/out.js', '.ax/runs/run.json', '../outside.txt', outside, 'src/../.env', 'src\\app.ts', '.git/config', 'nope.txt', '', 'src/app.ts\u0000']) {
    const response = await read(taskId, { path });
    assert.equal(response.status, 404, JSON.stringify(path));
    const body = await response.json() as { error: string; text?: string };
    assert.equal(body.error, 'not-listed', JSON.stringify(path));
    assert.equal(body.text, undefined);
  }
});

test('binary, too large and linked files are listed but not shown', async () => {
  const binary = await read(taskId, { path: 'image.bin' });
  assert.equal(binary.status, 422);
  assert.equal((await binary.json() as { error: string }).error, 'binary');
  const big = await read(taskId, { path: 'big.txt' });
  assert.equal(big.status, 422);
  assert.deepEqual(await big.json(), { error: 'too-large', size: MAX_VIEW_BYTES + 1 });
  if (linksMade) {
    const link = await read(taskId, { path: 'link.txt' });
    assert.equal(link.status, 422);
    const body = await link.json() as { error: string; text?: string };
    assert.equal(body.error, 'not-a-file');
    assert.equal(body.text, undefined);
  }
});

test('a folder link that leads outside the project is listed by Git but never read', async () => {
  const list = await (await read(taskId)).json() as { files: string[] };
  if (process.platform === 'win32') {
    // A junction is a folder to Git on Windows, so Git lists the file through it.
    assert.ok(list.files.includes('linked/secret.txt'), 'Git lists the file through the junction');
    const response = await read(taskId, { path: 'linked/secret.txt' });
    assert.equal(response.status, 422);
    const body = await response.json() as { error: string; text?: string };
    assert.equal(body.error, 'outside-project');
    assert.equal(body.text, undefined);
    return;
  }
  // Elsewhere Git lists the link itself and never looks through it.
  assert.ok(list.files.includes('linked'), 'Git lists the link');
  assert.ok(!list.files.includes('linked/secret.txt'), 'Git does not list the file through the link');
  const link = await read(taskId, { path: 'linked' });
  assert.equal(link.status, 422);
  const linkBody = await link.json() as { error: string; text?: string };
  assert.equal(linkBody.error, 'not-a-file');
  assert.equal(linkBody.text, undefined);
  const through = await read(taskId, { path: 'linked/secret.txt' });
  assert.equal(through.status, 404);
  const throughBody = await through.json() as { error: string; text?: string };
  assert.equal(throughBody.error, 'not-listed');
  assert.equal(throughBody.text, undefined);
});

test('the routes keep the access check and are read-only', async () => {
  const noCookie = await files.GET(new Request(`${ORIGIN}/api/tasks/${taskId}/files`, { headers: { host: '127.0.0.1:4317' } }), params(taskId));
  assert.equal(noCookie.status, 403);
  const wrongHost = await files.GET(request('GET', `/api/tasks/${taskId}/files`, undefined, { host: 'evil.example:4317' }), params(taskId));
  assert.equal(wrongHost.status, 403);
  assert.equal((await read('not a task')).status, 404);
  assert.equal((await read('t-missing')).status, 404);
  assert.deepEqual(Object.keys(files).filter(name => /^(POST|PUT|PATCH|DELETE)$/.test(name)), []);
});
