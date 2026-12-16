import assert from 'node:assert/strict';
import test from 'node:test';
import {
  groupRunning, parseMemory, recentlyStopped, recentTasks, remember, resolveTask, sessionCounts, terminalHref,
  type ListedSession,
} from '../lib/terminal-session';

/* Phase 4: counting and grouping sessions, and which task the Terminal workspace opens. */

function session(id: string, extra: Partial<ListedSession> = {}): ListedSession {
  return {
    id, taskId: 'task-a', title: id, taskTitle: 'Alpha task', projectId: 'p1', projectName: 'Beta project',
    status: 'running', exitCode: null, stopped: false, createdAt: '2026-12-16T00:00:00.000Z', endedAt: null, ...extra,
  };
}

test('counts separate running from stopped, and a stopped session still holds its slot', () => {
  const list = [
    session('term-1'),
    session('term-2', { status: 'exited', stopped: true, endedAt: '2026-12-16T00:01:00.000Z' }),
    session('term-3', { status: 'exited', exitCode: 0, endedAt: '2026-12-16T00:02:00.000Z' }),
  ];
  assert.deepEqual(sessionCounts(list), { running: 1, stopped: 2, occupied: 3 });
  assert.deepEqual(sessionCounts([]), { running: 0, stopped: 0, occupied: 0 });
});

test('running sessions group by project then task, in name order, pinned first; stopped ones are left out', () => {
  const list = [
    session('term-1', { taskId: 'task-b', taskTitle: 'Zeta task' }),
    session('term-2', { projectId: 'p0', projectName: 'alpha project', taskId: 'task-c', taskTitle: 'Gamma' }),
    session('term-3'),
    session('term-4'),
    session('term-5', { status: 'exited', stopped: true }),
    session('term-6', { projectId: null, projectName: null, taskId: 'task-gone', taskTitle: null }),
  ];
  const groups = groupRunning(list, ['term-4']);
  assert.deepEqual(groups.map(group => group.projectName), ['alpha project', 'Beta project', 'Unregistered project']);
  const beta = groups[1]!;
  assert.deepEqual(beta.tasks.map(task => task.taskTitle), ['Alpha task', 'Zeta task']);
  assert.deepEqual(beta.tasks[0]!.sessions.map(item => item.id), ['term-4', 'term-3']);
  assert.equal(groups.flatMap(group => group.tasks).flatMap(task => task.sessions).some(item => item.id === 'term-5'), false);
  assert.equal(groups[2]!.tasks[0]!.taskTitle, 'task-gone');
});

test('recently stopped lists every session that is not running, the latest to end first', () => {
  const list = [
    session('term-1'),
    session('term-2', { status: 'exited', stopped: true, endedAt: '2026-12-16T00:01:00.000Z' }),
    session('term-3', { status: 'exited', exitCode: 1, endedAt: '2026-12-16T00:05:00.000Z' }),
  ];
  assert.deepEqual(recentlyStopped(list).map(item => item.id), ['term-3', 'term-2']);
});

test('the sidebar Terminal link keeps the task or project of the current page', () => {
  assert.equal(terminalHref('/tasks/task-0351e30a56'), '/terminals?task=task-0351e30a56');
  assert.equal(terminalHref('/tasks/task-0351e30a56/anything'), '/terminals?task=task-0351e30a56');
  assert.equal(terminalHref('/projects/henheang-1a2b'), '/terminals?project=henheang-1a2b');
  assert.equal(terminalHref('/'), '/terminals');
  assert.equal(terminalHref('/terminals'), '/terminals');
  assert.equal(terminalHref('/tasks'), '/terminals');
});

const tasks = [{ id: 'task-a', projectId: 'p1' }, { id: 'task-b', projectId: 'p1' }, { id: 'task-c', projectId: 'p2' }];
const projects = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];

test('an address naming a task wins over the remembered one', () => {
  assert.deepEqual(resolveTask({ task: 'task-c', project: null, stored: 'task-a', tasks, projects, memory: {} }), { taskId: 'task-c', projectId: 'p2', notice: null });
  assert.deepEqual(resolveTask({ task: 'task-c', project: 'p1', stored: null, tasks, projects, memory: {} }).taskId, 'task-c');
});

test('without an address the last task opens; a deleted one opens nothing', () => {
  assert.deepEqual(resolveTask({ task: null, project: null, stored: 'task-b', tasks, projects, memory: {} }), { taskId: 'task-b', projectId: 'p1', notice: null });
  assert.deepEqual(resolveTask({ task: null, project: null, stored: 'task-deleted', tasks, projects, memory: {} }), { taskId: null, projectId: null, notice: null });
});

test('a task or project that no longer exists falls back to the last task and says so', () => {
  assert.deepEqual(resolveTask({ task: 'task-deleted', project: null, stored: 'task-a', tasks, projects, memory: {} }), { taskId: 'task-a', projectId: 'p1', notice: 'task-unavailable' });
  assert.deepEqual(resolveTask({ task: 'task-deleted', project: null, stored: null, tasks, projects, memory: {} }), { taskId: null, projectId: null, notice: 'task-unavailable' });
  assert.deepEqual(resolveTask({ task: null, project: 'p-gone', stored: 'task-c', tasks, projects, memory: {} }), { taskId: 'task-c', projectId: 'p2', notice: 'project-unavailable' });
});

test('a project opens its most recently used task, or the project with none chosen', () => {
  const memory = { 'task-a': { at: 10 }, 'task-b': { at: 20 }, 'task-c': { at: 30 } };
  assert.deepEqual(resolveTask({ task: null, project: 'p1', stored: 'task-c', tasks, projects, memory }), { taskId: 'task-b', projectId: 'p1', notice: null });
  assert.deepEqual(resolveTask({ task: null, project: 'p3', stored: 'task-c', tasks, projects, memory }), { taskId: null, projectId: 'p3', notice: null });
});

test('per-task memory keeps a layout and a session, drops malformed entries, and stays bounded', () => {
  assert.deepEqual(parseMemory('{"task-a":{"layout":"grid","term":"term-1a2b","at":5},"task-b":{"layout":"bogus","term":"../x","at":"no"},"task-c":3}'), {
    'task-a': { layout: 'grid', term: 'term-1a2b', at: 5 },
    'task-b': { at: 0 },
  });
  assert.deepEqual(parseMemory('not json'), {});
  assert.deepEqual(parseMemory('[1]'), {});
  let memory = {};
  for (let index = 0; index < 60; index += 1) memory = remember(memory, `task-${index}`, { layout: 'columns' }, index);
  assert.equal(Object.keys(memory).length, 50);
  assert.equal('task-0' in memory, false);
  memory = remember(memory, 'task-59', { term: 'term-ff' }, 100);
  assert.deepEqual((memory as Record<string, unknown>)['task-59'], { layout: 'columns', term: 'term-ff', at: 100 });
});

test('recent tasks are newest first and only those that still exist', () => {
  const memory = { 'task-a': { at: 1 }, 'task-b': { at: 3 }, 'task-gone': { at: 9 }, 'task-c': { at: 0 } };
  assert.deepEqual(recentTasks(memory, new Set(['task-a', 'task-b', 'task-c'])), ['task-b', 'task-a']);
});
