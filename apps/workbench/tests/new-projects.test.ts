import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { sessionRoot } from '../lib/server/ideas';
import { checkProjectsRoot, createFromIdea, FOLDER_NAME, readPersonalSettings, setProjectsRoot, suggestFolderName } from '../lib/server/new-projects';
import { addRevision, approvedText, approveRevision, readPlan } from '../lib/server/plans';
import { WorkbenchStore } from '../lib/server/store';

async function sandbox(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-new-projects-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const projects = join(base, 'projects');
  const workRoot = join(base, 'company');
  await mkdir(projects);
  await mkdir(workRoot);
  const store = new WorkbenchStore(home, { now: () => new Date('2026-12-19T10:00:00.000Z') });
  return { base, home, projects, workRoot, store, work: { folders: [workRoot] } };
}

test('an idea is a Personal project whose only folder is an empty one in Axio’s data home', async t => {
  const { home, store } = await sandbox(t);
  const idea = await store.addIdeaProject({ name: 'Expense tracker' });
  assert.ok(idea.ok);
  if (!idea.ok) return;
  assert.equal(idea.value.name, 'Expense tracker');
  assert.ok(idea.value.idea);
  assert.equal(idea.value.root, join(home, 'ideas', idea.value.id));
  assert.deepEqual(await readdir(idea.value.root), []);
  // Only a planning session may use it, and only that exact folder.
  assert.ok((await sessionRoot(idea.value, home)).ok);
  assert.equal((await sessionRoot({ ...idea.value, root: join(home, 'ideas') }, home)).ok, false);
  const { idea: _mark, ...unmarked } = idea.value;
  assert.equal((await sessionRoot(unmarked, home)).ok, false, 'without the mark, the data home is refused as usual');
});

test('the projects root must be a real folder apart from every Work folder', async t => {
  const { home, projects, workRoot, work, base } = await sandbox(t);
  assert.equal((await checkProjectsRoot(workRoot, home, work)).ok, false);
  assert.equal((await checkProjectsRoot(join(workRoot), home, work)).ok, false);
  await mkdir(join(workRoot, 'inner'));
  assert.equal((await checkProjectsRoot(join(workRoot, 'inner'), home, work)).ok, false, 'inside a Work folder');
  assert.equal((await checkProjectsRoot(base, home, work)).ok, false, 'containing a Work folder');
  assert.equal((await checkProjectsRoot(join(base, 'missing'), home, work)).ok, false);
  assert.equal((await checkProjectsRoot('relative/path', home, work)).ok, false);
  const saved = await setProjectsRoot(projects, home, work);
  assert.ok(saved.ok);
  assert.equal((await readPersonalSettings(home)).projectsRoot, projects);
});

test('plan revisions are kept, duplicates are not, and only an existing revision can be approved', async t => {
  const { home } = await sandbox(t);
  assert.equal((await readPlan(home, 'task-1')).revisions.length, 0);
  await addRevision(home, 'task-1', { text: 'Plan A', source: 'assistant', sessionId: 'session-1' });
  await addRevision(home, 'task-1', { text: 'Plan A', source: 'assistant' });
  const edited = await addRevision(home, 'task-1', { text: 'Plan A, edited', source: 'edited' });
  assert.ok(edited.ok && edited.value.revisions.length === 2);
  assert.equal((await addRevision(home, 'task-1', { text: '   ', source: 'edited' })).ok, false);
  assert.equal((await approveRevision(home, 'task-1', 9)).ok, false);
  const approved = await approveRevision(home, 'task-1', 2);
  assert.ok(approved.ok);
  if (approved.ok) assert.equal(approvedText(approved.value), 'Plan A, edited');
  assert.equal((await readPlan(home, '../escape')).revisions.length, 0);
});

test('creating a project makes one new folder, git init and PLAN.md, then the idea becomes the project', async t => {
  const { home, projects, store, work } = await sandbox(t);
  const idea = await store.addIdeaProject({ name: 'Expense tracker' });
  assert.ok(idea.ok);
  if (!idea.ok) return;
  // No projects root yet.
  assert.equal((await createFromIdea(store, idea.value, { folderName: 'expense-tracker', gitInit: true, planText: 'The plan' }, work)).ok, false);
  await setProjectsRoot(projects, home, work);
  for (const bad of ['..', '.hidden', 'a/b', '', 'x'.repeat(65)]) {
    assert.equal((await createFromIdea(store, idea.value, { folderName: bad, gitInit: true, planText: 'The plan' }, work)).ok, false, bad);
  }
  const made = await createFromIdea(store, idea.value, { folderName: 'expense-tracker', gitInit: true, planText: 'The plan' }, work);
  assert.ok(made.ok);
  if (!made.ok) return;
  assert.deepEqual(made.value.steps.map(step => `${step.step}:${step.status}`), ['folder:done', 'git-init:done', 'plan-file:done', 'register:done']);
  const root = join(projects, 'expense-tracker');
  assert.equal(await readFile(join(root, 'PLAN.md'), 'utf8'), 'The plan\n');
  assert.ok((await lstat(join(root, '.git'))).isDirectory());
  const project = await store.getProject(idea.value.id);
  assert.equal(project?.root, root);
  assert.equal(project?.idea, undefined);
  await assert.rejects(lstat(join(home, 'ideas', idea.value.id)), 'the empty planning folder is removed');
  // It is no longer an idea, so it cannot be created again.
  assert.equal((await createFromIdea(store, project!, { folderName: 'other', gitInit: false, planText: 'x' }, work)).ok, false);
});

test('an existing folder with the person’s files is never used, and a link is refused', async t => {
  const { home, projects, store, work, base } = await sandbox(t);
  await setProjectsRoot(projects, home, work);
  const idea = await store.addIdeaProject({ name: 'Taken' });
  assert.ok(idea.ok);
  if (!idea.ok) return;
  await mkdir(join(projects, 'taken'));
  await writeFile(join(projects, 'taken', 'notes.txt'), 'mine');
  const refused = await createFromIdea(store, idea.value, { folderName: 'taken', gitInit: false, planText: 'p' }, work);
  assert.equal(refused.ok, false);
  assert.equal(await readFile(join(projects, 'taken', 'notes.txt'), 'utf8'), 'mine');
  await mkdir(join(base, 'elsewhere'));
  await symlink(join(base, 'elsewhere'), join(projects, 'linked'));
  assert.equal((await createFromIdea(store, idea.value, { folderName: 'linked', gitInit: false, planText: 'p' }, work)).ok, false);
});

test('an interrupted creation can be continued without touching what was made', async t => {
  const { home, projects, store, work } = await sandbox(t);
  await setProjectsRoot(projects, home, work);
  const idea = await store.addIdeaProject({ name: 'Resume me' });
  assert.ok(idea.ok);
  if (!idea.ok) return;
  await mkdir(join(projects, 'resume-me'));
  await writeFile(join(projects, 'resume-me', 'PLAN.md'), 'Earlier plan\n');
  const made = await createFromIdea(store, idea.value, { folderName: 'resume-me', gitInit: false, planText: 'Newer plan' }, work);
  assert.ok(made.ok);
  if (!made.ok) return;
  assert.deepEqual(made.value.steps.map(step => `${step.step}:${step.status}`), ['folder:already-there', 'git-init:skipped', 'plan-file:already-there', 'register:done']);
  assert.equal(await readFile(join(projects, 'resume-me', 'PLAN.md'), 'utf8'), 'Earlier plan\n', 'PLAN.md is never overwritten');
});

test('folder names are suggested from the project name', () => {
  assert.equal(suggestFolderName('Personal Expense Tracker!'), 'personal-expense-tracker');
  assert.equal(suggestFolderName('កម្មវិធី'), 'new-project');
  assert.ok(FOLDER_NAME.test(suggestFolderName('Café Ünïcode')));
});

test('an idea plan prompt asks for the fixed sections and keeps the idea as data', async () => {
  const { ideaPlanPrompt, planSections, IDEA_PLAN_SECTIONS } = await import('../lib/idea-plan');
  const prompt = ideaPlanPrompt('Expense tracker', 'Track spending by category.');
  assert.match(prompt, /<idea>\nExpense tracker\n\nTrack spending by category.\n<\/idea>/);
  for (const section of IDEA_PLAN_SECTIONS) assert.ok(prompt.includes(`## ${section}`));
  const sections = planSections('Intro\n## Summary\nA thing.\n## Milestones ##\n1. One');
  assert.deepEqual(sections.map(section => section.heading), [null, 'Summary', 'Milestones']);
  assert.equal(sections[2]!.body, '1. One');
});

test('the final reply is read from a client turn’s recorded output', async () => {
  const { replyFromOutput } = await import('../lib/server/plans');
  const output = ['{"type":"system","subtype":"init"}', 'not json', '{"type":"result","subtype":"success","result":"## Summary\\nPlan"}'].join('\n');
  assert.equal(replyFromOutput(output), '## Summary\nPlan');
  assert.equal(replyFromOutput('{"type":"result","is_error":true,"result":"boom"}'), null);
});
