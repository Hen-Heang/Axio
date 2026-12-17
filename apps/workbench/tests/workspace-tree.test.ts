import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { buildWorkspaceTree, filterTree } from '../lib/workspace-tree';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

function task(id: string, projectId: string, minute: number, status: TaskRecord['status'] = 'open'): TaskRecord {
  return {
    schemaVersion: 1, id, projectId, title: `Task ${id}`, description: `secret description of ${id}`, phase: 'requirement',
    status, acceptanceChecks: [], createdAt: at(0), updatedAt: at(minute),
  };
}

function session(id: string, taskId: string, minute: number, extra: Partial<SessionRecord> = {}): SessionRecord {
  return {
    schemaVersion: 1, id, taskId, projectId: 'p', provider: 'manual', phase: 'requirement', mode: 'manual',
    template: { id: 'investigate', hash: 'h', edited: false }, providerSessionId: null, status: 'idle',
    turns: [{ index: 1, kind: 'message', prompt: 'secret prompt', startedAt: at(minute), endedAt: at(minute), status: 'completed', exitCode: null, error: null }],
    result: null, createdAt: at(minute), updatedAt: at(minute), ...extra,
  };
}

const projects = [{ id: 'a', name: 'Alpha API' }, { id: 'b', name: 'Beta Web' }, { id: 'c', name: 'Gamma (empty)' }];

test('the tree groups tasks under projects and sessions under tasks, newest first', () => {
  const tree = buildWorkspaceTree(
    projects,
    [task('t1', 'a', 1), task('t2', 'a', 5), task('t3', 'b', 2)],
    [session('s1', 't1', 9), session('s2', 't1', 3, { status: 'running', provider: 'claude-code', template: null })],
    new Map([['investigate', 'Investigate']]),
  );
  assert.deepEqual(tree.map(project => project.id), ['a', 'b', 'c'], 'recent activity first; untouched projects keep their order');
  const alpha = tree[0]!;
  // t1's session at minute 9 makes it more recent than t2 (minute 5).
  assert.deepEqual(alpha.tasks.map(item => item.id), ['t1', 't2']);
  assert.equal(alpha.tasks[0]!.activeAt, at(9));
  assert.deepEqual(alpha.tasks[0]!.sessions.map(item => [item.id, item.label, item.status]), [
    ['s1', 'Investigate', 'idle'],
    ['s2', 'Claude Code session', 'running'],
  ]);
  assert.equal(alpha.openCount, 2);
  assert.deepEqual(tree[2]!.tasks, []);
  assert.equal(tree[2]!.activeAt, null);
});

test('the tree carries no descriptions, prompts or replies', () => {
  const tree = buildWorkspaceTree(projects, [task('t1', 'a', 1)], [session('s1', 't1', 2)]);
  const text = JSON.stringify(tree);
  assert.ok(!text.includes('secret'), text);
});

test('statuses are the records’ own; implementation sessions are marked', () => {
  const tree = buildWorkspaceTree(projects, [task('t1', 'a', 1, 'blocked')], [
    session('s1', 't1', 2, { status: 'failed', approval: { scope: 'implementation', approvedAt: at(2), baselineFingerprint: null } }),
    session('s2', 't1', 3, { status: 'cancelled' }),
  ]);
  const node = tree[0]!.tasks[0]!;
  assert.equal(node.status, 'blocked');
  assert.deepEqual(node.sessions.map(item => [item.status, item.implementation]), [['cancelled', false], ['failed', true]]);
});

test('limits keep active work and a few finished tasks, and report the totals', () => {
  const tasks = [
    ...Array.from({ length: 15 }, (_, index) => task(`open-${index}`, 'a', index + 10)),
    ...Array.from({ length: 5 }, (_, index) => task(`done-${index}`, 'a', index, 'done')),
  ];
  const sessions = Array.from({ length: 8 }, (_, index) => session(`s-${index}`, 'open-14', index));
  const alpha = buildWorkspaceTree(projects, tasks, sessions)[0]!;
  assert.equal(alpha.tasks.filter(item => item.status === 'open').length, 12);
  assert.deepEqual(alpha.tasks.filter(item => item.status === 'done').map(item => item.id), ['done-4', 'done-3', 'done-2']);
  assert.equal(alpha.taskCount, 20);
  assert.equal(alpha.openCount, 15);
  const busy = alpha.tasks.find(item => item.id === 'open-14')!;
  assert.equal(busy.sessions.length, 5);
  assert.equal(busy.sessionCount, 8);
  assert.equal(busy.sessions[0]!.id, 's-7');
});

test('the filter matches projects, tasks and sessions without changing the tree', () => {
  const tree = buildWorkspaceTree(
    projects,
    [task('t1', 'a', 1), task('t2', 'b', 2)],
    [session('s1', 't2', 3, { template: { id: 'debug', hash: 'h', edited: false } })],
    new Map([['debug', 'Debug']]),
  );
  assert.deepEqual(filterTree(tree, '  ').map(project => project.id), tree.map(project => project.id));
  assert.deepEqual(filterTree(tree, 'alpha').map(project => project.id), ['a']);
  assert.equal(filterTree(tree, 'alpha')[0]!.tasks.length, 1, 'a matching project keeps its tasks');
  assert.deepEqual(filterTree(tree, 'TASK T2').flatMap(project => project.tasks.map(item => item.id)), ['t2']);
  const bySession = filterTree(tree, 'debug');
  assert.deepEqual(bySession.map(project => project.id), ['b']);
  assert.deepEqual(bySession[0]!.tasks[0]!.sessions.map(item => item.id), ['s1']);
  assert.deepEqual(filterTree(tree, 'nothing like this'), []);
  assert.equal(tree.length, 3);
});

test('a manual turn waiting for its reply is not called running', async () => {
  const { sessionStatusLabel, isExecuting } = await import('../lib/workspace-tree');
  assert.equal(sessionStatusLabel({ provider: 'manual', status: 'running' }), 'Awaiting reply');
  assert.equal(isExecuting({ provider: 'manual', status: 'running' }), false);
  assert.equal(sessionStatusLabel({ provider: 'claude-code', status: 'running' }), 'Running');
  assert.equal(isExecuting({ provider: 'claude-code', status: 'running' }), true);
  assert.equal(sessionStatusLabel({ provider: 'manual', status: 'idle' }), 'Ready');
});

test('a TRD task title splits into its own name and its number; other titles stay whole', async () => {
  const { splitTaskTitle } = await import('../lib/workspace-tree');
  assert.deepEqual(splitTaskTitle('TRD-000000-101 [Demo] 회원 탈퇴 시 개인정보 마스킹'), { id: 'TRD-000000-101', name: '[Demo] 회원 탈퇴 시 개인정보 마스킹' });
  assert.deepEqual(splitTaskTitle('DEMO-000000-002 Search'), { id: 'DEMO-000000-002', name: 'Search' });
  assert.deepEqual(splitTaskTitle('Add search to notes'), { id: null, name: 'Add search to notes' });
  assert.deepEqual(splitTaskTitle('TRD-000000-101'), { id: null, name: 'TRD-000000-101' }, 'a bare number is not split into an empty title');
  assert.deepEqual(splitTaskTitle('v2-123 release'), { id: null, name: 'v2-123 release' }, 'only an upper-case document prefix');
});
