import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalNote, hostLabel, isLive, mainService, stateLabel, type ServiceView } from '../lib/services-view';

const base: ServiceView = {
  id: 'svc-1', projectId: 'shop', actionId: 'node:dev', kind: 'run', label: 'Run', display: 'pnpm run dev', service: true,
  state: 'starting', port: null, portConfirmed: false, url: null, startedAt: '2026-12-17T09:00:00Z', endedAt: null, exitCode: null, message: null,
};

test('every state has a word, so colour never carries it alone', () => {
  assert.deepEqual(stateLabel(base), { label: 'Starting', tone: 'running' });
  assert.deepEqual(stateLabel({ ...base, state: 'running' }), { label: 'Running', tone: 'success' });
  assert.deepEqual(stateLabel({ ...base, state: 'unhealthy' }), { label: 'No port yet', tone: 'warning' });
  assert.deepEqual(stateLabel({ ...base, state: 'finished', service: false, exitCode: 0 }), { label: 'Passed', tone: 'success' });
  assert.deepEqual(stateLabel({ ...base, state: 'failed', service: false, exitCode: 1 }), { label: 'Failed (exit 1)', tone: 'danger' });
});

test('only a confirmed port is shown as an address', () => {
  assert.equal(hostLabel({ ...base, port: 3000 }), null, 'a configured port is not yet a confirmed one');
  assert.equal(hostLabel({ ...base, port: 3000, portConfirmed: true, url: 'http://localhost:3000' }), 'localhost:3000');
});

test('the main service is the live run of the project, else its latest run', () => {
  const stopped = { ...base, id: 'old', state: 'stopped' as const };
  const live = { ...base, id: 'live', state: 'running' as const };
  const other = { ...base, id: 'x', projectId: 'other', state: 'running' as const };
  const test1 = { ...base, id: 't', kind: 'test' as const, state: 'running' as const };
  assert.equal(mainService([stopped, live, other, test1], 'shop')?.id, 'live');
  assert.equal(mainService([stopped], 'shop')?.id, 'old');
  assert.equal(mainService([other], 'shop'), null);
  assert.equal(isLive('stopping'), true);
  assert.equal(isLive('finished'), false);
});

test('a changed command says so before it runs again', () => {
  assert.match(approvalNote({ approval: 'changed' })!, /changed since you approved it/);
  assert.match(approvalNote({ approval: 'new' })!, /asks again if it changes/);
  assert.equal(approvalNote({ approval: 'approved' }), null);
});

test('a service with its own readiness check is Ready only once it passes; the default keeps "Running"', () => {
  const service = { state: 'running' as const, service: true, exitCode: null };
  assert.deepEqual(stateLabel({ ...service, readiness: 'port', ready: true }), { label: 'Running', tone: 'success' });
  assert.deepEqual(stateLabel({ ...service, readiness: 'http', ready: false }), { label: 'Not ready yet', tone: 'running' });
  assert.deepEqual(stateLabel({ ...service, readiness: 'http', ready: true }), { label: 'Ready', tone: 'success' });
  assert.deepEqual(stateLabel({ ...service, state: 'unhealthy', readiness: 'log', ready: false }), { label: 'Not ready', tone: 'warning' });
});
