import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { WorkbenchProject } from '@ax-harness/core';
import { groupContext, MAX_GROUP_CONTEXT } from '../lib/server/group-context';
import type { ProjectGroup } from '../lib/server/groups';

const project = (id: string, name: string, root: string) => ({ id, name, root, createdAt: '', updatedAt: '' }) as unknown as WorkbenchProject;
const group = (members: { projectId: string; role: 'frontend' | 'backend' | 'other' }[], archivedAt: string | null = null): ProjectGroup => ({
  id: 'group-aaaaaaaaaaaa', name: 'Shop', members, primaryProjectId: members[0]?.projectId ?? null, previewProjectId: null, archivedAt, createdAt: '', updatedAt: '',
});

test('group context names visible repositories only, marks where the conversation runs, and is bounded', async t => {
  const home = await mkdtemp(join(tmpdir(), 'ax-group-context-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const projects = new Map([
    ['web', project('web', 'Shop web', join(home, 'missing-web'))],
    ['api', project('api', 'Shop API', join(home, 'missing-api'))],
    ['company', project('company', 'Company core', join(home, 'company'))],
  ]);
  const keep = (id: string) => id !== 'company';
  const members = [{ projectId: 'web', role: 'frontend' as const }, { projectId: 'api', role: 'backend' as const }, { projectId: 'company', role: 'other' as const }];
  const context = await groupContext(group(members), projects, keep, home, 'web');
  assert.ok(context);
  assert.match(context.text, /^Project group "Shop" — context only/);
  assert.match(context.text, /- Shop web \(frontend, this conversation’s repository\)/);
  assert.match(context.text, /- Shop API \(backend\)/);
  assert.doesNotMatch(context.text, /Company core/, 'a Work repository is never named');
  assert.ok(context.text.length <= MAX_GROUP_CONTEXT);

  assert.equal(await groupContext(group(members), projects, keep, home, 'company'), null, 'not for a repository outside the visible group');
  assert.equal(await groupContext(group(members, '2026-12-18T00:00:00.000Z'), projects, keep, home, 'web'), null, 'not for an archived group');
  assert.equal(await groupContext(group([members[0]!]), projects, keep, home, 'web'), null, 'one repository is not "across the group"');

  const long = new Map([...projects].map(([id, value]) => [id, { ...value, name: 'N'.repeat(1500) } as WorkbenchProject]));
  const cut = await groupContext(group(members), long, keep, home, 'web');
  assert.equal(cut!.text.length, MAX_GROUP_CONTEXT);
});
