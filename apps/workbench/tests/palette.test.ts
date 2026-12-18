import assert from 'node:assert/strict';
import test from 'node:test';
import { paletteEntries, searchPalette, type PaletteIndex } from '../lib/palette';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

const index: PaletteIndex = {
  projects: [{ id: 'orders', name: 'Orders API' }],
  tasks: [
    { id: 't1', title: 'Add order cancellation', projectName: 'Orders API', status: 'open', phase: 'Plan', updatedAt: at(1) },
    { id: 't2', title: 'Validate order quantities', projectName: 'Orders API', status: 'open', phase: 'Investigate', updatedAt: at(5) },
    { id: 't3', title: 'Upgrade Spring Boot', projectName: 'Orders API', status: 'done', phase: 'Handoff', updatedAt: at(3) },
  ],
  sessions: [
    { id: 's1', taskId: 't2', taskTitle: 'Validate order quantities', label: 'Investigate', status: 'Ready', updatedAt: at(6) },
    { id: 's2', taskId: 't1', taskTitle: 'Add order cancellation', label: 'Plan feature', status: 'Awaiting reply', updatedAt: at(2) },
  ],
  templates: [{ id: 'debug', title: 'Debug', phase: 'Investigate', builtIn: true }],
};
const engineering = [{ section: 'Quality', label: 'Quality gates', href: '/engineering/quality' }];
const entries = paletteEntries(index, engineering, { onTaskPage: false });
const labels = (query: string) => searchPalette(entries, query).map(section => [section.group, section.entries.map(entry => entry.label)]);

test('with no query it offers the commands and the most recent work', () => {
  const sections = searchPalette(entries, '');
  assert.deepEqual(sections.map(section => section.group), ['Commands', 'Tasks', 'Sessions']);
  assert.deepEqual(sections[1]!.entries.map(entry => entry.label), ['Validate order quantities', 'Upgrade Spring Boot', 'Add order cancellation']);
  assert.equal(sections[2]!.entries[0]!.href, '/tasks/t2?session=s1');
});

test('every word must match, across labels, details and keywords', () => {
  assert.deepEqual(labels('order cancel'), [
    ['Tasks', ['Add order cancellation']],
    ['Sessions', ['Add order cancellation']],
  ], 'equally good matches keep the fixed group order');
  assert.deepEqual(labels('awaiting reply'), [['Sessions', ['Add order cancellation']]]);
  assert.deepEqual(labels('nothing like this'), []);
});

test('a label that starts with the query ranks first', () => {
  // "Upgrade Spring Boot" matches only through its project, Orders API, so it comes last.
  const tasks = searchPalette(entries, 'order').find(section => section.group === 'Tasks')!;
  assert.deepEqual(tasks.entries.map(entry => entry.label), ['Validate order quantities', 'Add order cancellation', 'Upgrade Spring Boot']);
  assert.deepEqual(searchPalette(entries, 'validate').find(section => section.group === 'Tasks')!.entries.map(entry => entry.label), ['Validate order quantities']);
});

test('nothing in the palette starts a session or changes a record', () => {
  // Switching mode changes which records are shown, never a record.
  for (const entry of paletteEntries({ ...index, mode: 'work', trds: [{ key: 'demo--1', externalId: 'TRD-000000-001', title: 'Demo TRD', status: 'RUNNING', workspace: 't1' }] }, engineering, { onTaskPage: true })) {
    if (entry.href) assert.ok(entry.href.startsWith('/') && !entry.href.startsWith('//'), `${entry.id} stays on this app`);
    else assert.match(entry.action ?? '', /^(add-project|open-settings|theme-(system|light|dark)|toggle-sidebar|toggle-task-panel|view-(agent|terminal|changes|verify)|mode-(work|personal))$/, `${entry.id} only changes the display`);
    // Opening Settings changes nothing by itself; Claude Code is switched on only by a click inside it.
    // Add project only opens its dialog; the project is added when the person confirms there.
  }
  const template = entries.find(entry => entry.id === 'template:debug')!;
  assert.equal(template.href, '/?template=debug', 'a template opens Home with it chosen; the person starts the session');
});

test('the task panel command appears only on a task page, and the index is optional', () => {
  assert.ok(!entries.some(entry => entry.action === 'toggle-task-panel'));
  assert.ok(paletteEntries(index, engineering, { onTaskPage: true }).some(entry => entry.action === 'toggle-task-panel'));
  // The view commands exist only on a task page, where there is a workspace to switch.
  assert.ok(!entries.some(entry => entry.action?.startsWith('view-')));
  assert.deepEqual(
    paletteEntries(index, engineering, { onTaskPage: true }).filter(entry => entry.action?.startsWith('view-')).map(entry => entry.label),
    ['View: Agent', 'View: Terminal', 'View: Changes', 'View: Verify'],
  );
  const bare = paletteEntries(null, engineering, { onTaskPage: false });
  assert.ok(bare.some(entry => entry.group === 'Engineering' && entry.href === '/engineering/quality'));
  assert.ok(!bare.some(entry => entry.group === 'Tasks'));
});

test('the group holding the best match comes first, so Enter opens what was typed', () => {
  // A session whose task is named after templates matches every word only loosely.
  const crowded = paletteEntries({
    ...index,
    tasks: [...index.tasks, { id: 't9', title: 'Use the debug template idea', projectName: 'Orders API', status: 'open', phase: 'Plan', updatedAt: at(9) }],
  }, engineering, { onTaskPage: false });
  const sections = searchPalette(crowded, 'use template debug');
  assert.equal(sections[0]!.group, 'Templates');
  assert.equal(sections[0]!.entries[0]!.label, 'Use template: Debug');
  assert.ok(sections.some(section => section.group === 'Tasks'), 'the weaker match is still listed');
});

test('Add project, New session and Terminal are commands', () => {
  const add = entries.find(entry => entry.id === 'cmd:add-project')!;
  assert.equal(add.action, 'add-project');
  assert.equal(add.href, undefined, 'Add project opens the dialog; it never navigates');
  const fresh = entries.find(entry => entry.id === 'cmd:new-session')!;
  assert.equal(fresh.href, '/?new=1', 'New session lands on Home with the composer focused');
  assert.equal(searchPalette(entries, 'add project')[0]?.entries[0]?.id, 'cmd:add-project');
  assert.equal(searchPalette(entries, 'terminal')[0]?.entries[0]?.id, 'cmd:terminals');
});

test('in Work mode TRDs are searchable by ID or title, and a TRD with a workspace resumes it', () => {
  const work: PaletteIndex = {
    ...index, mode: 'work',
    trds: [
      { key: 'demo--001', externalId: 'DEMO-000000-001', title: '엑셀 다운로드 2차 인증 검증', status: 'RUNNING', workspace: 't1' },
      { key: 'demo--002', externalId: 'DEMO-000000-002', title: '가맹점 목록 검색 조건 추가', status: 'WAIT', workspace: null },
    ],
  };
  const found = paletteEntries(work, [], { onTaskPage: false });
  const byId = searchPalette(found, 'DEMO-000000-002');
  assert.equal(byId[0]!.group, 'TRDs');
  assert.equal(byId[0]!.entries[0]!.href, '/work/demo--002', 'no workspace yet: the requirements open');
  const resume = searchPalette(found, '엑셀').find(section => section.group === 'TRDs')!.entries;
  assert.deepEqual(resume.map(entry => entry.href), ['/tasks/t1', '/work/demo--001'], 'resume first, the requirements one step away');
  assert.ok(found.some(entry => entry.action === 'mode-personal' && entry.label === 'Switch to Personal'));
  assert.ok(!found.some(entry => entry.action === 'mode-work'), 'only the switch to the other mode');
  const personal = paletteEntries({ ...index, mode: 'personal' }, [], { onTaskPage: false });
  assert.ok(!personal.some(entry => entry.group === 'TRDs'), 'Personal mode lists no TRDs');
  assert.ok(personal.some(entry => entry.action === 'mode-work'));
});
