import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GroupMemberView, GroupView } from '../lib/group-types';
import { GroupRunner, MAX_PARALLEL, type ServiceControl } from '../lib/server/group-services';
import type { ServiceInfo } from '../lib/server/services';

/*
 * The group orchestrator against a stand-in service manager whose services become ready
 * on a schedule, so order, parallelism and failure handling are observed exactly.
 */

type Plan = { readyAfterMs?: number; fail?: string; crashAfterMs?: number; never?: boolean };

function fakeServices(plans: Record<string, Plan>) {
  const entries = new Map<string, ServiceInfo>();
  const log: string[] = [];
  let active = 0;
  let peak = 0;
  let counter = 0;
  const control: ServiceControl = {
    async start(projectId, actionId, options) {
      const plan = plans[projectId] ?? {};
      log.push(`start ${projectId}`);
      if (plan.fail) return { ok: false, status: 409, error: plan.fail };
      const id = `svc-${(counter += 1)}`;
      const info = { id, projectId, actionId, kind: 'run', label: 'Run', display: 'x', service: true, state: 'starting', port: null, portConfirmed: false, url: null, readiness: options.readiness?.kind ?? 'port', ready: false, readyAt: null, startedAt: '', endedAt: null, exitCode: null, message: null } as ServiceInfo;
      entries.set(id, info);
      active += 1;
      peak = Math.max(peak, active);
      if (!plan.never) setTimeout(() => {
        const current = entries.get(id)!;
        if (current.state !== 'starting') return;
        entries.set(id, plan.crashAfterMs !== undefined ? { ...current, state: 'failed', message: 'crashed' } : { ...current, state: 'running', ready: true, url: 'http://localhost:1' });
        active -= 1;
        log.push(`${plan.crashAfterMs !== undefined ? 'crashed' : 'ready'} ${projectId}`);
      }, plan.crashAfterMs ?? plan.readyAfterMs ?? 20);
      return { ok: true, value: info };
    },
    stop(id) {
      const info = entries.get(id)!;
      log.push(`stop ${info.projectId}`);
      entries.set(id, { ...info, state: 'stopped', ready: false });
      return { ok: true, value: entries.get(id)! };
    },
    get: id => entries.get(id),
    list: () => [...entries.values()],
    waitStopped: async () => true,
  };
  return { control, log, peak: () => peak, entries };
}

const member = (projectId: string, dependsOn: string[] = [], timeoutSeconds = 5, actionId: string | null = 'node:dev'): GroupMemberView => ({
  projectId, role: 'other', name: projectId.toUpperCase(), root: `/r/${projectId}`,
  service: { actionId, dependsOn, readiness: { kind: 'port' }, timeoutSeconds },
});
const group = (members: GroupMemberView[]): GroupView => ({ id: 'group-aaaaaaaaaaaa', name: 'G', members, primaryProjectId: null, previewProjectId: null, archived: false, hidden: 0, updatedAt: '' });

test('start: dependencies are ready before their dependents start; independent ones overlap up to the limit', async () => {
  const fake = fakeServices({ db: { readyAfterMs: 60 }, api: { readyAfterMs: 40 }, web: { readyAfterMs: 10 }, docs: { readyAfterMs: 30 }, worker: { readyAfterMs: 30 } });
  const runner = new GroupRunner(fake.control, { pollMs: 5 });
  const started = runner.start(group([member('web', ['api']), member('api', ['db']), member('db'), member('docs'), member('worker')]));
  assert.ok(started.ok);
  await started.done;
  const order = fake.log.filter(line => line.startsWith('start') || line.startsWith('ready'));
  assert.ok(order.indexOf('ready db') < order.indexOf('start api'), order.join(', '));
  assert.ok(order.indexOf('ready api') < order.indexOf('start web'), order.join(', '));
  assert.ok(fake.peak() <= MAX_PARALLEL, `at most ${MAX_PARALLEL} started at once (saw ${fake.peak()})`);
  assert.ok(runner.latest(started.value.groupId)!.steps.every(step => step.state === 'ready'));
  assert.ok(runner.latest(started.value.groupId)!.finishedAt);
});

test('start: a failed dependency skips its dependents and stops nothing; a second start reuses what runs', async () => {
  const fake = fakeServices({ api: { fail: 'Port 8080 is already in use by another program.' }, web: {}, docs: {} });
  const runner = new GroupRunner(fake.control, { pollMs: 5 });
  const view = group([member('web', ['api']), member('api'), member('docs')]);
  const first = runner.start(view);
  assert.ok(first.ok);
  await first.done;
  const steps = runner.latest(view.id)!.steps;
  assert.equal(steps.find(step => step.projectId === 'api')!.state, 'failed');
  assert.match(steps.find(step => step.projectId === 'api')!.message!, /already in use/);
  assert.equal(steps.find(step => step.projectId === 'web')!.state, 'skipped');
  assert.equal(steps.find(step => step.projectId === 'docs')!.state, 'ready');
  assert.equal(fake.log.includes('start web'), false);
  assert.equal(fake.log.some(line => line.startsWith('stop')), false, 'nothing is stopped because another failed');

  const again = runner.start(view, ['docs']);
  assert.ok(again.ok);
  await again.done;
  assert.equal(runner.latest(view.id)!.steps[0]!.state, 'already-running');
  assert.equal(fake.log.filter(line => line === 'start docs').length, 1, 'never started twice');
});

test('start: a crash, a timeout and a member without a command are reported; selecting one brings its dependencies', async () => {
  const fake = fakeServices({ api: { crashAfterMs: 10 }, slow: { never: true }, web: {} });
  const runner = new GroupRunner(fake.control, { pollMs: 5 });
  const view = group([member('web', ['api']), member('api'), member('slow', [], 0), member('plain', [], 5, null)]);
  // timeoutSeconds 0 is below the configured minimum in real groups; here it makes the wait short.
  const run = runner.start(view, ['web', 'slow']);
  assert.ok(run.ok);
  assert.deepEqual(run.value.steps.map(step => step.projectId).sort(), ['api', 'slow', 'web'], 'web brought api along; plain was not chosen');
  await run.done;
  const steps = runner.latest(view.id)!.steps;
  assert.equal(steps.find(step => step.projectId === 'api')!.state, 'failed');
  assert.equal(steps.find(step => step.projectId === 'web')!.state, 'skipped');
  assert.equal(steps.find(step => step.projectId === 'slow')!.state, 'not-ready');
  assert.equal(fake.log.some(line => line === 'stop slow'), false, 'a slow service is left running for the person');

  const plain = runner.start(view, ['plain']);
  assert.ok(plain.ok);
  await plain.done;
  assert.equal(runner.latest(view.id)!.steps[0]!.state, 'not-configured');
});

test('stop: exactly the chosen members, dependents first; one operation per group at a time', async () => {
  const fake = fakeServices({ db: {}, api: {}, web: {} });
  const runner = new GroupRunner(fake.control, { pollMs: 5 });
  const view = group([member('web', ['api']), member('api', ['db']), member('db')]);
  const started = runner.start(view);
  assert.ok(started.ok);
  assert.equal(runner.start(view).ok, false, 'a second operation waits for the first');
  await started.done;

  const onlyApi = runner.stop(view, ['api']);
  assert.ok(onlyApi.ok);
  await onlyApi.done;
  assert.deepEqual(fake.log.filter(line => line.startsWith('stop')), ['stop api']);
  assert.ok(fake.control.list().some(info => info.projectId === 'web' && info.state === 'running'), 'the frontend keeps running');

  const restart = runner.restart(view, ['api']);
  assert.ok(restart.ok);
  await restart.done;
  assert.equal(runner.latest(view.id)!.steps.find(step => step.projectId === 'api')!.state, 'ready');
  assert.equal(fake.log.filter(line => line === 'start web').length, 1, 'restarting the API does not restart the frontend');

  const all = runner.stop(view);
  assert.ok(all.ok);
  await all.done;
  const stops = fake.log.filter(line => line.startsWith('stop')).slice(-3);
  assert.deepEqual(stops, ['stop web', 'stop api', 'stop db'], 'dependents stop first');
  assert.equal(runner.stop(group([]), ['nope']).ok, false);
  assert.equal(runner.start({ ...view, archived: true }).ok, false);
});
