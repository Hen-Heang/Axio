import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { detectActions } from '../lib/server/actions/detect';
import { announcedPorts, ServiceManager, type ServiceInfo } from '../lib/server/services';
import { WorkbenchStore } from '../lib/server/store';

/*
 * The service manager with real processes: a synthetic Node service (tests/fixtures/
 * service-server.mjs) stands in for `pnpm dev` or `./gradlew bootRun`, so readiness,
 * ports, stopping a whole process group and leaving other processes alone are observed,
 * not assumed. What would run is still decided by detection and approval; only the
 * final program is swapped for the fixture.
 */

const FIXTURE = fileURLToPath(new URL('./fixtures/service-server.mjs', import.meta.url));
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-services-')));
const managers: ServiceManager[] = [];
test.after(async () => {
  for (const manager of managers) manager.stopAll();
  await rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
let counter = 0;

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function until<T>(read: () => T | undefined | null | false, timeoutMs = 10_000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting.');
    await sleep(50);
  }
}

/** A registered project whose scripts are approved, and a manager that runs the fixture in `mode`. */
async function setup(mode: string, options: { approve?: boolean; port?: number | null; env?: Record<string, string>; readyTimeoutMs?: number } = {}) {
  counter += 1;
  const repo = join(base, `repo ${counter}`);
  await mkdir(repo, { recursive: true });
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { dev: 'node server.mjs', test: 'node --test' } }));
  const store = new WorkbenchStore(join(base, `home-${counter}`));
  const project = await store.addProject({ root: repo, name: 'Shop' });
  assert.ok(project.ok);
  // `test` runs the fixture as a command that finishes; everything else in `mode`.
  const fixtureMode = (args: string[]) => (args[1] === 'test' ? 'job' : mode);
  const manager = new ServiceManager(store, {
    env: { ...process.env, ...options.env },
    pollMs: 50,
    readyTimeoutMs: options.readyTimeoutMs ?? 10_000,
    resolve: async program => ({ ok: true, launch: { file: process.execPath, args: [FIXTURE, fixtureMode(program.args)], display: 'node fixture' } }),
  });
  managers.push(manager);
  const detection = await detectActions(repo);
  if (options.approve !== false) {
    for (const action of detection.actions) await manager.approvalStore.approve(project.value.id, action.id, action.digest, action.service ? options.port ?? null : null);
  }
  return { store, repo, manager, projectId: project.value.id };
}

const state = (manager: ServiceManager, id: string) => manager.get(id)!;

test('a service is running only once the port it announced answers, and then has a local URL', async () => {
  const { manager, projectId } = await setup('serve');
  const started = await manager.start(projectId, 'node:dev');
  assert.ok(started.ok, JSON.stringify(started));
  assert.equal(started.value.state, 'starting');
  assert.equal(started.value.url, null);
  const running = await until(() => { const info = state(manager, started.value.id); return info.state === 'running' && info; });
  assert.equal(running.portConfirmed, true);
  assert.match(running.url!, /^http:\/\/localhost:\d+$/);
  const response = await fetch(running.url!);
  assert.equal(await response.text(), 'ok');
  assert.match(manager.logs(running.id)!, /^\$ npm run dev\n {2}in /);
  manager.stop(running.id);
  await until(() => state(manager, running.id).state === 'stopped');
});

test('a second start of the same command is refused and points at the running one', async () => {
  const { manager, projectId } = await setup('serve');
  const [first, second] = await Promise.all([manager.start(projectId, 'node:dev'), manager.start(projectId, 'node:dev')]);
  const ok = [first, second].filter(result => result.ok);
  assert.equal(ok.length, 1, 'two clicks at once still start one');
  const again = await manager.start(projectId, 'node:dev');
  assert.equal(again.ok, false);
  assert.ok(!again.ok && again.status === 409 && again.existing?.id === (ok[0] as { value: ServiceInfo }).value.id);
  manager.stopAll();
});

test('a configured port already in use is reported, nothing starts and the other program keeps it', async () => {
  const blocker: Server = createServer(socket => socket.end());
  await new Promise<void>(resolve => blocker.listen(0, '127.0.0.1', resolve));
  const port = (blocker.address() as { port: number }).port;
  try {
    const { manager, projectId } = await setup('serve', { port });
    const result = await manager.start(projectId, 'node:dev');
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.status === 409 && result.url === `http://localhost:${port}`);
    assert.match(!result.ok ? result.error : '', /already in use .* did not stop that program/);
    assert.deepEqual(manager.list(), []);
    assert.equal(blocker.listening, true);
  } finally {
    blocker.close();
  }
});

test('a configured port is passed as PORT and confirmed', async () => {
  const probe: Server = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const { manager, projectId } = await setup('silent', { port });
  const started = await manager.start(projectId, 'node:dev');
  assert.ok(started.ok);
  const running = await until(() => { const info = state(manager, started.value.id); return info.state === 'running' && info; });
  assert.equal(running.port, port);
  manager.stopAll();
});

test('stop ends the service and what it started, and leaves an unrelated process alone', async () => {
  const pidFile = join(base, 'child.pid');
  const unrelated = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    const { manager, projectId } = await setup('serve', { env: { CHILD_PID_FILE: pidFile } });
    const started = await manager.start(projectId, 'node:dev');
    assert.ok(started.ok);
    await until(() => state(manager, started.value.id).state === 'running');
    const grandchild = Number(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8')));
    assert.ok(alive(grandchild));
    manager.stop(started.value.id);
    assert.equal(state(manager, started.value.id).state, 'stopping');
    await until(() => state(manager, started.value.id).state === 'stopped');
    await until(() => !alive(grandchild), 5000);
    assert.equal(alive(unrelated.pid!), true, 'a process Axio did not start is never touched');
  } finally {
    unrelated.kill();
  }
});

test('a service that exits on its own is failed, with its exit code and logs kept', async () => {
  const { manager, projectId } = await setup('crash');
  const started = await manager.start(projectId, 'node:dev');
  assert.ok(started.ok);
  const failed = await until(() => { const info = state(manager, started.value.id); return info.state === 'failed' && info; });
  assert.equal(failed.exitCode, 3);
  assert.match(failed.message!, /exited on its own \(code 3\)/);
  assert.match(manager.logs(failed.id)!, /starting, then failing/);
  assert.equal(manager.dismiss(failed.id), true);
  assert.equal(manager.get(failed.id), undefined);
});

test('a service that never answers on a port becomes unhealthy, not running', async () => {
  const { manager, projectId } = await setup('silent', { readyTimeoutMs: 300 });
  const started = await manager.start(projectId, 'node:dev');
  assert.ok(started.ok);
  const unhealthy = await until(() => { const info = state(manager, started.value.id); return info.state === 'unhealthy' && info; });
  assert.equal(unhealthy.url, null);
  assert.equal(unhealthy.portConfirmed, false);
  manager.stopAll();
});

test('a command that finishes reports its exit code; it is not verification evidence', async () => {
  const { manager, projectId } = await setup('serve');
  const started = await manager.start(projectId, 'node:test');
  assert.ok(started.ok);
  assert.equal(started.value.service, false);
  const done = await until(() => { const info = state(manager, started.value.id); return info.state === 'finished' && info; });
  assert.equal(done.exitCode, 0);
  assert.match(manager.logs(done.id)!, /job ran/);
});

test('restart stops the running service and starts it again', async () => {
  const { manager, projectId } = await setup('serve');
  const started = await manager.start(projectId, 'node:dev');
  assert.ok(started.ok);
  await until(() => state(manager, started.value.id).state === 'running');
  const restarted = await manager.restart(started.value.id);
  assert.ok(restarted.ok);
  assert.notEqual(restarted.value.id, started.value.id);
  assert.equal(state(manager, started.value.id).state, 'stopped');
  await until(() => state(manager, restarted.value.id).state === 'running');
  manager.stopAll();
});

test('nothing starts without an approval, after a change, or for an unknown project or action', async () => {
  const { manager, projectId, repo } = await setup('serve', { approve: false });
  const unapproved = await manager.start(projectId, 'node:dev');
  assert.ok(!unapproved.ok && /Approve this command/.test(unapproved.error));

  const approved = await setup('serve');
  await writeFile(join(approved.repo, 'package.json'), JSON.stringify({ scripts: { dev: 'node other.mjs' } }));
  const changed = await approved.manager.start(approved.projectId, 'node:dev');
  assert.ok(!changed.ok && /changed since you approved it/.test(changed.error));

  assert.equal((await manager.start('no-such-project', 'node:dev')).ok, false);
  assert.equal((await manager.start(projectId, 'shell:anything')).ok, false);
  assert.equal((await manager.start(projectId, 'node:build')).ok, false, 'a script the project does not have');
  await rm(repo, { recursive: true, force: true });
  const moved = await approved.manager.start(projectId, 'node:dev');
  assert.equal(moved.ok, false);
  assert.deepEqual(manager.list(), []);
});

test('a URL in output is read as a port only for loopback addresses', () => {
  assert.deepEqual(announcedPorts('  ➜  Local:   http://localhost:5173/\n  ➜  Network: http://192.168.0.4:5173/'), [5173]);
  assert.deepEqual(announcedPorts('- Local:        http://127.0.0.1:3000'), [3000]);
  assert.deepEqual(announcedPorts('Tomcat started on port 8080 (http) with context path \'/\''), [8080]);
  assert.deepEqual(announcedPorts('Tomcat started on port(s): 8081 (http)'), [8081]);
  assert.deepEqual(announcedPorts('see https://example.com:8443/docs and port 22'), []);
});

test('a service never inherits the Axio server\'s port, mode, token, keys or npm lifecycle', async () => {
  const { serviceEnvironment } = await import('../lib/server/services');
  const env = serviceEnvironment({
    PATH: '/usr/bin', HOME: '/home/me', LANG: 'en_US.UTF-8', JAVA_HOME: '/opt/jdk',
    PORT: '4317', HOSTNAME: '127.0.0.1', NODE_ENV: 'production', NODE_OPTIONS: '--inspect', __NEXT_PRIVATE_ORIGIN: 'x', NEXT_RUNTIME: 'nodejs',
    npm_lifecycle_event: 'axio', npm_config_prefix: '/x', AX_WORKBENCH_TOKEN: 'secret', AX_WORKBENCH_HOME: '/data', ANTHROPIC_API_KEY: 'sk-x', OPENAI_API_KEY: 'sk-y',
  });
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/home/me', LANG: 'en_US.UTF-8', JAVA_HOME: '/opt/jdk' });
});

test('readiness: a port alone is ready by default; an HTTP check waits for its path; a process alone never is', async () => {
  const plain = await setup('serve');
  const started = await plain.manager.start(plain.projectId, 'node:dev');
  assert.ok(started.ok);
  assert.equal(started.value.ready, false, 'a process that just started is not ready');
  const ready = await until(() => { const info = state(plain.manager, started.value.id); return info.ready && info; });
  assert.equal(ready.readiness, 'port');
  assert.ok(ready.readyAt);
  plain.manager.stop(ready.id);

  const health = await setup('health', { env: { HEALTHY_AFTER_MS: '600' } });
  const checked = await health.manager.start(health.projectId, 'node:dev', { readiness: { kind: 'http', path: '/health' } });
  assert.ok(checked.ok);
  // The port answers before /health does: running, not yet ready.
  const running = await until(() => { const info = state(health.manager, checked.value.id); return info.state === 'running' && info; });
  assert.equal(running.ready, false);
  const healthy = await until(() => { const info = state(health.manager, checked.value.id); return info.ready && info; });
  assert.equal(healthy.state, 'running');
  // A restart keeps the readiness it started with.
  const restarted = await health.manager.restart(healthy.id);
  assert.ok(restarted.ok);
  assert.equal(restarted.value.readiness, 'http');
  await until(() => state(health.manager, restarted.value.id).ready);
  health.manager.stop(restarted.value.id);
  await until(() => state(health.manager, restarted.value.id).state === 'stopped');
  assert.equal(state(health.manager, restarted.value.id).ready, false, 'a stopped service is not ready');
});

test('readiness: log text split across output chunks, and manual confirmation by the person', async () => {
  const worker = await setup('worker', { readyTimeoutMs: 5_000 });
  const started = await worker.manager.start(worker.projectId, 'node:dev', { readiness: { kind: 'log', text: 'worker ready to take jobs' } });
  assert.ok(started.ok);
  const ready = await until(() => { const info = state(worker.manager, started.value.id); return info.ready && info; });
  assert.equal(ready.portConfirmed, false, 'a worker can be ready without a port');
  worker.manager.stop(ready.id);

  const manual = await setup('serve');
  const waiting = await manual.manager.start(manual.projectId, 'node:dev', { readiness: { kind: 'manual' } });
  assert.ok(waiting.ok);
  await until(() => state(manual.manager, waiting.value.id).state === 'running');
  await sleep(200);
  assert.equal(state(manual.manager, waiting.value.id).ready, false, 'a port does not confirm a manual service');
  const confirmed = manual.manager.confirmReady(waiting.value.id);
  assert.ok(confirmed.ok && confirmed.value.ready);
  manual.manager.stop(waiting.value.id);
  await until(() => state(manual.manager, waiting.value.id).state === 'stopped');
  assert.equal(manual.manager.confirmReady(waiting.value.id).ok, false, 'a stopped service cannot be confirmed');
});

test('readiness settings are validated', async () => {
  const { parseReadiness } = await import('../lib/server/services');
  assert.deepEqual(parseReadiness(undefined), { kind: 'port' });
  assert.deepEqual(parseReadiness({ kind: 'http', path: '/actuator/health' }), { kind: 'http', path: '/actuator/health' });
  for (const bad of [{ kind: 'http', path: 'actuator' }, { kind: 'http', path: '//evil.example/x' }, { kind: 'http', path: '/a b' }, { kind: 'log', text: '' }, { kind: 'log', text: 'a\nb' }, { kind: 'shell' }, 'port']) {
    assert.equal(parseReadiness(bad), null, JSON.stringify(bad));
  }
});
