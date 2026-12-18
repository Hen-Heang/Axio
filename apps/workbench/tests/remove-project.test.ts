import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ApprovalStore } from '../lib/server/actions/approvals';
import { removeProject, type RemoveProjectDeps } from '../lib/server/remove-project';
import { WorkbenchStore } from '../lib/server/store';
import { WorkService } from '../lib/server/work/service';
import { WorkStore } from '../lib/server/work/work-store';
import { inMode } from '../lib/mode';

/*
 * "Remove from Axio" changes Axio's records only. Synthetic projects and TRDs throughout.
 */

const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-remove-')));
test.after(() => rm(base, { recursive: true, force: true }));
let counter = 0;

async function setup() {
  counter += 1;
  const home = join(base, `home-${counter}`);
  const root = join(base, `acme-orders-${counter}`);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'README.md'), 'synthetic\n');
  await mkdir(join(root, 'acme-api'));
  const records = new WorkbenchStore(home);
  const work = new WorkService(new WorkStore(home), records);
  const approvals = new ApprovalStore(home);
  const added = await records.addProject({ name: 'acme-orders', root });
  assert.ok(added.ok);
  const project = added.value;
  const task = await records.createTask({ projectId: project.id, title: 'Synthetic task' });
  assert.ok(task.ok);
  const deps = (overrides: Partial<RemoveProjectDeps> = {}): RemoveProjectDeps => ({
    store: records,
    terminals: () => [],
    services: () => [],
    closeTerminal: () => { throw new Error('closed a terminal without being asked'); },
    stopService: () => { throw new Error('stopped a service without being asked'); },
    forgetTrds: projectId => work.forgetProject(projectId),
    forgetApprovals: projectId => approvals.forget(projectId),
    ...overrides,
  });
  return { home, root, records, work, approvals, project, task: task.value, deps };
}

async function connectedTrd(work: WorkService, projectId: string, externalId: string) {
  const imported = await work.importManual({ json: JSON.stringify({ trdNumber: externalId, title: 'Synthetic', acceptanceCriteria: [{ acNumber: 'AC-01', content: 'x' }] }) });
  assert.ok(imported.ok);
  const mapped = await work.map(imported.value.key, { projectId, module: 'acme-api' });
  assert.ok(mapped.ok, mapped.ok ? '' : mapped.error);
  assert.ok((await work.updateLocal(imported.value.key, { notes: 'kept note' })).ok);
  return imported.value.key;
}

test('removing a project deletes only its record: the folder and its tasks stay', async () => {
  const { root, records, project, task, deps } = await setup();
  const removed = await removeProject(deps(), project.id);
  assert.ok(removed.ok, removed.ok ? '' : removed.error);
  assert.equal(removed.value.tasks, 1);
  assert.equal(await records.getProject(project.id), undefined);
  assert.ok(existsSync(join(root, 'README.md')), 'a project file was touched');
  const kept = await records.getTask(task.id);
  assert.ok(kept.ok, 'the task record was deleted');
  assert.equal(kept.value.projectId, project.id);
});

test('connected TRDs go back to Needs repository and keep their notes; mappings to it are forgotten', async () => {
  const { work, project, deps } = await setup();
  await work.setProjectScope(project.id, true);
  const key = await connectedTrd(work, project.id, 'TRD-000000-301');
  const other = await connectedTrd(work, project.id, 'TRD-000000-302');
  const before = (await work.get(key))!;
  assert.equal(before.local.projectId, project.id);
  // A remembered project mapping to this project, and one to another project.
  const store = work.work;
  const mappings = await store.getMappings();
  mappings.mappings['we-adp:acme'] = { projectId: project.id, module: null, confirmedAt: '2026-12-18T00:00:00.000Z' };
  mappings.mappings['we-adp:other'] = { projectId: 'other-project-1a2b3c', module: null, confirmedAt: '2026-12-18T00:00:00.000Z' };
  await store.saveMappings(mappings);

  const removed = await removeProject(deps(), project.id);
  assert.ok(removed.ok);
  assert.equal(removed.value.trds, 2);
  for (const id of [key, other]) {
    const record = (await work.get(id))!;
    assert.equal(record.local.projectId, null);
    assert.equal(record.local.module, null);
    assert.equal(record.local.taskId, null);
    assert.equal(record.local.repositoryIdentity, null);
    assert.equal(record.local.notes, 'kept note');
  }
  const after = await store.getMappings();
  assert.deepEqual(Object.keys(after.mappings), ['we-adp:other']);
  // Its leftover tasks stay company work: they must not start showing in Personal mode.
  assert.ok(after.workProjects.includes(project.id));
  assert.equal(inMode(project.id, 'personal', new Set(after.workProjects)), false);
  const match = await work.match((await work.get(key))!);
  assert.equal(match.state, 'not-connected', 'the TRD should need a repository again');
});

test('its action approvals are forgotten', async () => {
  const { home, approvals, project, deps } = await setup();
  await approvals.approve(project.id, 'node:test', 'a'.repeat(64), null);
  assert.ok(Object.keys((await approvals.get(project.id)).approved).length);
  assert.ok((await removeProject(deps(), project.id)).ok);
  assert.deepEqual((await approvals.get(project.id)).approved, {});
  assert.deepEqual((await readdir(join(home, 'actions'))).filter(name => name.startsWith(project.id)), []);
});

test('it is refused while a terminal of its tasks or one of its services is running', async () => {
  const { records, project, task, deps } = await setup();
  const terminal = await removeProject(deps({ terminals: () => [{ id: 't1', taskId: task.id, status: 'running' }] }), project.id);
  assert.equal(terminal.ok, false);
  assert.equal(terminal.ok ? 0 : terminal.status, 409);
  const service = await removeProject(deps({ services: () => [{ id: 's1', projectId: project.id, live: true }] }), project.id);
  assert.equal(service.ok, false);
  assert.ok(await records.getProject(project.id), 'a refused removal changed the record');
  // An exited terminal or a stopped service of it does not block removal.
  const allowed = await removeProject(deps({
    terminals: () => [{ id: 't1', taskId: task.id, status: 'exited' }],
    services: () => [{ id: 's1', projectId: project.id, live: false }],
  }), project.id);
  assert.ok(allowed.ok);
});

test('an unknown or malformed id is not found, and other projects are kept', async () => {
  const { records, project, deps } = await setup();
  const second = join(base, `acme-billing-${counter}`);
  await mkdir(second, { recursive: true });
  const added = await records.addProject({ name: 'acme-billing', root: second });
  assert.ok(added.ok);
  for (const id of ['no-such-project-000000', '../projects', '']) {
    const result = await removeProject(deps(), id);
    assert.equal(result.ok ? 0 : result.status, 404);
  }
  assert.ok((await removeProject(deps(), project.id)).ok);
  assert.deepEqual((await records.listProjects()).projects.map(entry => entry.name), ['acme-billing']);
  // The same folder can be added again afterwards.
  assert.ok((await records.addProject({ name: 'acme-orders', root: project.root })).ok);
});

test('with closeRunning, its terminals are closed and its services stopped first, and nobody else\'s', async () => {
  const { records, project, task, deps } = await setup();
  const closed: string[] = [];
  const stopped: string[] = [];
  const live = new Set(['s1']);
  const removed = await removeProject(deps({
    terminals: () => [{ id: 't1', taskId: task.id, status: 'running' }, { id: 't2', taskId: task.id, status: 'exited' }, { id: 'other', taskId: 'another-task', status: 'running' }],
    services: () => [{ id: 's1', projectId: project.id, live: live.has('s1') }, { id: 's2', projectId: 'another-project', live: true }],
    closeTerminal: id => { closed.push(id); },
    // The service ends a moment after it is asked to stop.
    stopService: id => { stopped.push(id); },
    sleep: async () => { live.delete('s1'); },
  }), project.id, { closeRunning: true });
  assert.ok(removed.ok, removed.ok ? '' : removed.error);
  assert.deepEqual(closed.sort(), ['t1', 't2']);
  assert.deepEqual(stopped, ['s1']);
  assert.equal(removed.value.closedTerminals, 2);
  assert.equal(removed.value.stoppedServices, 1);
  assert.equal(await records.getProject(project.id), undefined);
});

test('with closeRunning, a service that does not stop keeps the project', async () => {
  const { records, project, deps } = await setup();
  const removed = await removeProject(deps({
    services: () => [{ id: 's1', projectId: project.id, live: true }],
    stopService: () => {},
    sleep: async () => {},
  }), project.id, { closeRunning: true });
  assert.equal(removed.ok ? 0 : removed.status, 409);
  assert.ok(await records.getProject(project.id));
});
