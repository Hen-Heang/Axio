import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { WorkbenchProject } from '@ax-harness/core';
import { groupView } from '../lib/server/group-view';
import { GroupStore, parseGroups, startOrder, suggestRole } from '../lib/server/groups';

const PERSONAL = new Set(['web', 'api', 'worker', 'blog']);
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const home = await mkdtemp(join(tmpdir(), 'ax-groups-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  let clock = Date.parse('2026-12-18T09:00:00.000Z');
  const store = new GroupStore(home, { isPersonal: async id => PERSONAL.has(id) }, () => new Date(clock += 1000));
  return { home, store };
}

test('a group names Personal repositories in order; a Work or unknown repository is refused', async t => {
  const { home, store } = await fixture(t);
  const created = await store.create({ name: '  H  Space ', members: [{ projectId: 'web', role: 'frontend' }, { projectId: 'api', role: 'backend' }] });
  assert.ok(created.ok);
  assert.equal(created.value.name, 'H Space');
  assert.deepEqual(created.value.members.map(member => member.projectId), ['web', 'api']);
  assert.equal(created.value.primaryProjectId, 'web');
  assert.equal(created.value.previewProjectId, 'web', 'the first frontend previews by default');
  for (const projectId of ['company', '../web', 42]) {
    const refused = await store.apply(created.value.id, { op: 'add', projectId });
    assert.equal(refused.ok, false, String(projectId));
  }
  assert.equal((await store.create({ name: 'Bad', members: [{ projectId: 'company' }] })).ok, false);
  assert.equal((await store.create({ name: '' })).ok, false);
  assert.equal((await store.create({ name: 'x'.repeat(81) })).ok, false);
  const saved = JSON.parse(await readFile(join(home, 'groups.json'), 'utf8')) as { schemaVersion: number; groups: unknown[] };
  assert.equal(saved.schemaVersion, 1);
  assert.equal(saved.groups.length, 1);
});

test('a repository belongs to one group; members can be reordered, re-roled, made primary and removed', async t => {
  const { store } = await fixture(t);
  const one = await store.create({ name: 'One', members: [{ projectId: 'web' }, { projectId: 'api' }] });
  assert.ok(one.ok);
  const two = await store.create({ name: 'Two' });
  assert.ok(two.ok);
  const taken = await store.apply(two.value.id, { op: 'add', projectId: 'web' });
  assert.equal(taken.ok, false);
  assert.match(!taken.ok ? taken.error : '', /already in "One"/);

  const id = one.value.id;
  assert.ok((await store.apply(id, { op: 'add', projectId: 'worker', role: 'worker' })).ok);
  const moved = await store.apply(id, { op: 'move', projectId: 'worker', index: 0 });
  assert.ok(moved.ok);
  assert.deepEqual(moved.value.members.map(member => member.projectId), ['worker', 'web', 'api']);
  assert.equal((await store.apply(id, { op: 'move', projectId: 'worker', index: 3 })).ok, false);
  const role = await store.apply(id, { op: 'role', projectId: 'api', role: 'backend' });
  assert.ok(role.ok);
  assert.equal(role.value.members.find(member => member.projectId === 'api')?.role, 'backend');
  assert.equal((await store.apply(id, { op: 'role', projectId: 'api', role: 'root' })).ok, false);
  assert.ok((await store.apply(id, { op: 'primary', projectId: 'api' })).ok);
  assert.ok((await store.apply(id, { op: 'preview', projectId: 'web' })).ok);
  const removed = await store.apply(id, { op: 'remove', projectId: 'api' });
  assert.ok(removed.ok);
  assert.equal(removed.value.primaryProjectId, 'worker', 'the primary falls back to the first member');
  const unpreview = await store.apply(id, { op: 'remove', projectId: 'web' });
  assert.ok(unpreview.ok);
  assert.equal(unpreview.value.previewProjectId, null);
  const renamed = await store.apply(id, { op: 'rename', name: 'One again' });
  assert.ok(renamed.ok && renamed.value.name === 'One again');
});

test('archive and restore keep the group; forgetting a removed project edits only the groups', async t => {
  const { store } = await fixture(t);
  const group = await store.create({ name: 'Lab', members: [{ projectId: 'blog', role: 'frontend' }] });
  assert.ok(group.ok);
  const archived = await store.apply(group.value.id, { op: 'archive' });
  assert.ok(archived.ok && archived.value.archivedAt !== null);
  const restored = await store.apply(group.value.id, { op: 'restore' });
  assert.ok(restored.ok && restored.value.archivedAt === null);
  await store.forgetProject('blog');
  const after = await store.get(group.value.id);
  assert.deepEqual(after?.members, []);
  assert.equal(after?.primaryProjectId, null);
  assert.equal((await store.apply('group-000000000000', { op: 'archive' })).ok, false);
  assert.equal((await store.apply('../groups', { op: 'archive' })).ok, false);
});

test('a damaged groups.json is reported and never overwritten', async t => {
  const { home, store } = await fixture(t);
  await writeFile(join(home, 'groups.json'), '{ not json');
  assert.deepEqual(await store.list(), { groups: [], unreadable: true });
  assert.equal((await store.create({ name: 'New' })).ok, false);
  assert.equal(await readFile(join(home, 'groups.json'), 'utf8'), '{ not json');
  // A hand-edited file that lists one repository twice keeps it in the first group only.
  const parsed = parseGroups(JSON.stringify({ schemaVersion: 1, groups: [
    { id: 'group-aaaaaaaaaaaa', name: 'A', members: [{ projectId: 'web', role: 'frontend' }], createdAt: 'x', updatedAt: 'x' },
    { id: 'group-bbbbbbbbbbbb', name: 'B', members: [{ projectId: 'web', role: 'nonsense' }, { projectId: 'api' }], primaryProjectId: 'web', createdAt: 'x', updatedAt: 'x' },
  ] }));
  assert.deepEqual(parsed.groups[1]!.members, [{ projectId: 'api', role: 'other' }]);
  assert.equal(parsed.groups[1]!.primaryProjectId, 'api');
});

test('Personal sees only Personal members; a member moved to Work is hidden and counted', () => {
  const project = (id: string): WorkbenchProject => ({ id, name: id.toUpperCase(), root: `/repos/${id}` } as WorkbenchProject);
  const projects = new Map(['web', 'api'].map(id => [id, project(id)]));
  const view = groupView({
    id: 'group-aaaaaaaaaaaa', name: 'H Space', archivedAt: null, createdAt: 'x', updatedAt: 'x',
    members: [{ projectId: 'web', role: 'frontend' }, { projectId: 'api', role: 'backend' }, { projectId: 'gone', role: 'other' }],
    primaryProjectId: 'api', previewProjectId: 'web',
  }, projects, id => id !== 'api');
  assert.deepEqual(view.members.map(member => member.projectId), ['web']);
  assert.equal(view.hidden, 2);
  assert.equal(view.primaryProjectId, 'web', 'a hidden primary is never offered');
  assert.equal(view.previewProjectId, 'web');
});

test('a role is suggested from discovered metadata only', () => {
  assert.equal(suggestRole(['Next.js (pnpm)']), 'frontend');
  assert.equal(suggestRole(['Gradle wrapper', 'Spring Boot']), 'backend');
  assert.equal(suggestRole(['Vue (npm)']), 'frontend');
  assert.equal(suggestRole(['Docker Compose (not started by Axio)']), 'other');
});

test('service settings: a command, dependencies inside the group without cycles, readiness and a bounded timeout', async t => {
  const { home, store } = await fixture(t);
  const created = await store.create({ name: 'Shop', members: [{ projectId: 'web' }, { projectId: 'api' }, { projectId: 'worker' }] });
  assert.ok(created.ok);
  const id = created.value.id;
  const set = (body: Record<string, unknown>) => store.apply(id, { op: 'service', ...body } as never);

  assert.ok((await set({ projectId: 'api', actionId: 'gradle:bootRun', readiness: { kind: 'http', path: '/actuator/health' }, timeoutSeconds: 120 })).ok);
  assert.ok((await set({ projectId: 'web', actionId: 'node:dev', dependsOn: ['api'] })).ok);
  assert.ok((await set({ projectId: 'worker', actionId: 'node:dev', dependsOn: ['api'], readiness: { kind: 'log', text: 'worker ready' } })).ok);

  for (const bad of [
    { projectId: 'api', dependsOn: ['web'] },
    { projectId: 'api', dependsOn: ['api'] },
    { projectId: 'api', dependsOn: ['blog'] },
    { projectId: 'api', actionId: 'rm -rf /' },
    { projectId: 'api', readiness: { kind: 'http', path: 'http://evil.example' } },
    { projectId: 'api', timeoutSeconds: 1 },
    { projectId: 'api', timeoutSeconds: 10_000 },
    { projectId: 'blog', actionId: 'node:dev' },
  ]) assert.equal((await set(bad)).ok, false, JSON.stringify(bad));

  const group = (await store.get(id))!;
  assert.deepEqual(startOrder(group.members), ['api', 'web', 'worker']);
  assert.deepEqual(group.members.find(member => member.projectId === 'api')!.service, { actionId: 'gradle:bootRun', dependsOn: [], readiness: { kind: 'http', path: '/actuator/health' }, timeoutSeconds: 120 });

  // Removing a member drops what depended on it; the file keeps the rest.
  assert.ok((await store.apply(id, { op: 'remove', projectId: 'api' })).ok);
  const after = (await store.get(id))!;
  assert.deepEqual(after.members.map(member => member.service?.dependsOn), [[], []]);
  const raw = await readFile(join(home, 'groups.json'), 'utf8');
  assert.match(raw, /worker ready/);

  // A damaged service entry falls back to safe defaults instead of failing the group.
  const parsed = parseGroups(JSON.stringify({ schemaVersion: 1, groups: [{ ...JSON.parse(raw).groups[0], members: [{ projectId: 'web', role: 'frontend', service: { actionId: '../x', dependsOn: ['ghost', 'web'], readiness: { kind: 'shell' }, timeoutSeconds: -1 } }] }] }));
  assert.deepEqual(parsed.groups[0]!.members[0]!.service, { actionId: null, dependsOn: [], readiness: { kind: 'port' }, timeoutSeconds: 180 });
});
