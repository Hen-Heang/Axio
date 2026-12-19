import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { seed, setClaude, unlock } from './support';

/*
 * Workflow commands in the composer: type `/`, choose one, see what it will do, start.
 * Claude Code here is the fake client; Axio sends the workflow's procedure as the
 * prompt and never Claude Code's own slash command.
 */

test('typing / lists the workflows; choosing one shows what it will do and starts it read-only', async ({ page }) => {
  await unlock(page);
  await setClaude(page, true);
  const { project } = await seed(page, 'Workflow shop');
  await page.goto(`/?project=${project.id}`);
  const composer = page.getByRole('form', { name: 'Start a session' });
  const box = composer.getByLabel('What do you want to build today?');

  await box.fill('/');
  const list = composer.getByRole('listbox', { name: 'Workflows' });
  await expect(list.getByRole('option')).toHaveCount(8);
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  expect(await new AxeBuilder({ page }).include('form[aria-label="Start a session"]').analyze().then(result => result.violations.map(v => v.id))).toEqual([]);

  await box.fill('/ax-fi');
  await expect(list.getByRole('option')).toHaveCount(1);
  await box.press('Enter');
  await expect(box).toHaveValue('/ax-finish ');
  await expect(list).toBeHidden();
  await box.pressSequentially('Prepare the coupon task for review');

  const card = composer.getByRole('region', { name: 'Workflow: Finish task' });
  await expect(card).toContainText('Workflow shop');
  await expect(card).toContainText('Claude Code’s own /ax-finish command is not run');
  await expect(card).toContainText('this workflow does none of them');
  // The mode select gives way to the workflow, which can be removed.
  await expect(composer.getByLabel('Mode', { exact: true })).toHaveCount(0);
  await expect(composer.getByRole('button', { name: /Workflow Finish task, \/ax-finish/ })).toBeVisible();

  await composer.getByRole('button', { name: 'Advanced options' }).click();
  const prompt = composer.getByLabel('Prompt to send');
  await expect(prompt).toHaveValue(/Workflow: Finish task \(\/ax-finish\)\./);
  await expect(prompt).toHaveValue(/Follow the "Handoff" procedure/);
  // The prompt is Axio's rendering, not a slash command for Claude Code to expand.
  expect((await prompt.inputValue()).startsWith('/')).toBe(false);

  await composer.getByRole('button', { name: 'Start with Claude Code' }).click();
  await page.waitForURL(/\/tasks\/task-[0-9a-f]+\?session=/);
  const url = new URL(page.url());
  const taskId = url.pathname.split('/').pop()!;
  const { task } = await (await page.request.get(`/api/tasks/${taskId}`)).json() as { task: { title: string; description: string } };
  expect(task.title).toBe('Prepare the coupon task for review');
  expect(task.description).toContain('Workflow: Finish task (/ax-finish).');
  const sessionId = url.searchParams.get('session')!;
  const { session } = await (await page.request.get(`/api/sessions/${sessionId}`)).json() as { session: { template: { id: string } | null; provider: string } };
  expect(session.provider).toBe('claude-code');
  expect(session.template?.id).toBe('handoff');
});

test('/ax-task goes the Build way: the task and its implementation setup, nothing started', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Workflow build');
  await page.goto(`/?project=${project.id}`);
  const composer = page.getByRole('form', { name: 'Start a session' });
  await composer.getByLabel('What do you want to build today?').fill('/ax-task Add a coupon field');
  await expect(composer.getByRole('region', { name: 'Workflow: Build feature' })).toContainText('Changes are made only by your own client');
  const before = await (await page.request.get('/api/sessions')).json() as { sessions: unknown[] };
  await composer.getByRole('button', { name: 'Create task and set up Build' }).click();
  await page.waitForURL(/\/tasks\/task-[0-9a-f]+\?start=implement$/);
  const after = await (await page.request.get('/api/sessions')).json() as { sessions: unknown[] };
  expect(after.sessions.length).toBe(before.sessions.length);
});

test('removing the workflow keeps the text; Escape closes the list; Search opens Home with a workflow typed', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Workflow search');
  await page.goto(`/?project=${project.id}`);
  const composer = page.getByRole('form', { name: 'Start a session' });
  const box = composer.getByLabel('What do you want to build today?');
  await box.fill('/ax-debug The order test fails');
  await composer.getByRole('button', { name: /Workflow Investigate bug/ }).click();
  await expect(box).toHaveValue('The order test fails');
  await expect(composer.getByLabel('Mode', { exact: true })).toBeVisible();

  await box.fill('/ax');
  await expect(composer.getByRole('listbox', { name: 'Workflows' })).toBeVisible();
  await box.press('Escape');
  await expect(composer.getByRole('listbox', { name: 'Workflows' })).toBeHidden();
  await box.fill('');

  await page.keyboard.press('Control+K');
  const search = page.getByRole('dialog');
  await search.getByRole('combobox').fill('Workflow: Review changes');
  await search.getByRole('option', { name: /Workflow: Review changes/ }).first().click();
  await expect(page).toHaveURL(/workflow=ax-review/);
  await expect(page.getByLabel('What do you want to build today?')).toHaveValue(/^\/ax-review /);
});
