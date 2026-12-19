import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { advance, freshRepo, ORIGIN, seed, unlock } from './support';

/*
 * Milestone C: the composer's modes, Build's path into the approval and baseline flow,
 * and a group conversation's scope. Claude Code is never started here.
 */

test('modes pick a template; Build creates the task and opens its implementation setup without starting anything', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Modes shop');
  await page.goto(`/?project=${project.id}`);
  const composer = page.getByRole('form', { name: 'Start a session' });
  const mode = composer.getByLabel('Mode', { exact: true });
  await expect(mode.locator('option')).toHaveText(['Ask · read-only', 'Plan · read-only', 'Build · your Claude in a terminal', 'Verify · read-only', 'Review · read-only']);
  await expect(composer.getByLabel('Assistant')).toBeVisible();

  await mode.selectOption('implement');
  await expect(composer.getByLabel('Assistant')).toBeHidden();
  await composer.getByLabel('What do you want to build today?').fill('Add a coupon field');
  await expect(composer).toContainText('your own Claude edits in a terminal');
  const before = await (await page.request.get('/api/sessions')).json() as { sessions: unknown[] };
  await composer.getByRole('button', { name: 'Create task and set up Build' }).click();
  await page.waitForURL(/\/tasks\/task-[0-9a-f]+\?start=implement$/);
  const taskId = new URL(page.url()).pathname.split('/').pop()!;

  // The implementation setup is open, and the plan comes first: nothing was skipped or started.
  await expect(page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Implement' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Implementation starts after the plan is approved.')).toBeVisible();
  const after = await (await page.request.get('/api/sessions')).json() as { sessions: unknown[] };
  expect(after.sessions.length).toBe(before.sessions.length);
  const { task } = await (await page.request.get(`/api/tasks/${taskId}`)).json() as { task: { phase: string } };
  expect(task.phase).not.toBe('implement');
  await page.getByRole('button', { name: 'Plan it first' }).click();
  await expect(page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-pressed', 'true');
});

test('an approved Build session hands off to the terminal: copy the prompt, open the Terminal view', async ({ page }) => {
  await unlock(page);
  const { project, task } = await seed(page, 'Build handoff', { task: { title: 'Rename a label' } });
  await advance(page, task!.id, ['load-context', 'investigate', 'plan', 'implement']);
  await page.goto(`/tasks/${task!.id}?start=implement`);
  await page.getByRole('checkbox', { name: /I approve changes to this project/ }).check();
  // Manual, chosen explicitly: the Claude Code Terminal is the default when Claude Code is on.
  await page.getByRole('radio', { name: /^Manual/ }).check();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  const open = page.getByRole('button', { name: 'Open terminal' });
  await expect(open).toBeVisible();
  await open.click();
  await expect(page).toHaveURL(/view=terminal/);
  // Opening the view starts no terminal by itself.
  const { terminals } = await (await page.request.get('/api/terminals')).json() as { terminals: { taskId?: string }[] };
  expect(terminals.filter(terminal => terminal.taskId === task!.id)).toEqual([]);
  expect(project.id).toBeTruthy();
});

test('a group conversation runs in one repository; "Across the group" adds bounded context, never a Work repository', async ({ page }) => {
  await unlock(page);
  const webRoot = await freshRepo('scope-web');
  await rm(join(webRoot, 'pom.xml'));
  const web = (await seed(page, 'Scope web', { root: webRoot })).project;
  const api = (await seed(page, 'Scope API')).project;
  const created = await page.request.post('/api/groups', { headers: { origin: ORIGIN }, data: { name: 'Scope group', members: [{ projectId: web.id, role: 'frontend' }, { projectId: api.id, role: 'backend' }] } });
  const { group } = await created.json() as { group: { id: string } };
  await page.goto(`/groups/${group.id}`);
  await page.getByRole('button', { name: 'New conversation' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([/Scope web.*Frontend/, /Scope API.*Backend/, /Across the group.*in Scope web/]);
  await expect((await new AxeBuilder({ page }).include('[role="menu"]').analyze()).violations).toEqual([]);
  await menu.getByRole('menuitem', { name: /Across the group/ }).click();
  await page.waitForURL(/group=/);

  const composer = page.getByRole('form', { name: 'Start a session' });
  await expect(composer.getByLabel('Project', { exact: true })).toHaveValue(web.id);
  await expect(composer.getByRole('checkbox', { name: /Across the group “Scope group”/ })).toBeChecked();
  await composer.getByLabel('What do you want to build today?').fill('Show order totals');
  await composer.getByRole('button', { name: 'Advanced options' }).click();
  const prompt = composer.getByLabel('Prompt to send');
  await expect(prompt).toHaveValue(/Project group "Scope group" — context only/);
  await expect(prompt).toHaveValue(/Scope API \(backend\)/);
  await expect(prompt).toHaveValue(/Scope web \(frontend, this conversation’s repository\)/);
  await composer.getByRole('checkbox', { name: /Across the group/ }).uncheck();
  await expect(prompt).not.toHaveValue(/Project group/);

  // A group named in the link does nothing in Work mode, and a group link for a project outside it adds nothing.
  await page.goto(`/?project=${api.id}&group=group-000000000000`);
  await expect(page.getByRole('checkbox', { name: /Across the group/ })).toHaveCount(0);
});
