import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * Work and Personal isolation, reproducing the reported leak: a Personal task's terminal
 * appeared in the Terminal page after switching to Work. The shell is the test fake
 * (tests/fixtures); no real shell runs. Synthetic projects only.
 */

async function mode(page: Page, name: 'Work' | 'Personal') {
  await page.getByRole('group', { name: 'Context' }).getByRole('button', { name }).click();
  await expect(page.getByRole('group', { name: 'Context' }).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
}

async function terminalsOf(page: Page, taskId: string): Promise<{ id: string }[]> {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  return reply.ok() ? ((await reply.json()) as { terminals: { id: string }[] }).terminals : [];
}

test('a Personal terminal never appears in Work, and is still running back in Personal', async ({ page, context }) => {
  test.setTimeout(90_000);
  await unlock(page);
  const { project, task } = await seed(page, 'Personal Isolation', { task: { title: 'Personal isolation task' } });

  // Personal: open the task's terminal workspace and start a terminal (the test fake).
  await page.goto(`/terminals?task=${task!.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Personal isolation task');
  // An empty task has one New terminal action, on the stage.
  await page.getByRole('button', { name: 'New terminal', exact: true }).click();
  await expect.poll(async () => (await terminalsOf(page, task!.id)).length).toBe(1);
  const [terminal] = await terminalsOf(page, task!.id);

  // Work: the Terminal page must not fall back to the Personal task.
  await mode(page, 'Work');
  await page.goto('/terminals');
  await expect(page.getByText('No work repository connected.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect repository' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to My TRDs' })).toBeVisible();
  await expect(page.getByText('Personal isolation task')).toHaveCount(0);
  await expect(page.getByText(project.name)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('No work repository connected.')).toBeVisible();
  await expect(page.getByText('Personal isolation task')).toHaveCount(0);

  // Direct URLs to the Personal task are refused with a way back, in pages and the API.
  await page.goto(`/terminals?task=${task!.id}`);
  await expect(page.getByRole('heading', { name: 'This task belongs to Personal mode' })).toBeVisible();
  await page.goto(`/tasks/${task!.id}`);
  await expect(page.getByRole('heading', { name: 'This task belongs to Personal mode' })).toBeVisible();
  await expect(page.getByText(project.root)).toHaveCount(0);
  const listed = await page.request.get('/api/terminals');
  expect(((await listed.json()) as { terminals: unknown[] }).terminals).toEqual([]);
  expect((await page.request.post('/api/terminals', { headers: { origin: ORIGIN }, data: { taskId: task!.id, cols: 80, rows: 24 } })).status()).toBe(409);
  expect((await page.request.post(`/api/terminals/${terminal!.id}/input`, { headers: { origin: ORIGIN }, data: { data: 'echo hi\r' } })).status()).toBe(409);

  // A second tab opened now is in Work too (the mode is one per browser).
  const second = await context.newPage();
  await second.goto('/terminals');
  await expect(second.getByText('No work repository connected.')).toBeVisible();

  // Switching in the second tab updates the first one when it is used again.
  await second.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Personal' }).click();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Personal' })).toHaveAttribute('aria-pressed', 'true');
  await second.close();

  // Personal again: the original terminal is still there; nothing was stopped.
  await page.goto('/terminals');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Personal isolation task');
  const after = await terminalsOf(page, task!.id);
  expect(after.map(entry => entry.id)).toEqual([terminal!.id]);
  await page.request.post(`/api/terminals/${terminal!.id}/close`, { headers: { origin: ORIGIN }, data: {} });
});

test('split view never opens a session from the other mode beside this one', async ({ page }) => {
  await unlock(page);
  const headers = { origin: ORIGIN };
  const manual = async (taskId: string, prompt: string) => {
    const created = await page.request.post('/api/sessions', { headers, data: { taskId, provider: 'manual', templateId: 'investigate', prompt } });
    expect(created.status(), await created.text()).toBe(201);
    return ((await created.json()) as { session: { id: string } }).session.id;
  };
  const personal = await seed(page, 'Personal beside demo', { task: { title: 'Personal beside task' } });
  const company = await seed(page, 'Work beside demo', { task: { title: 'Work beside task' } });
  const personalSession = await manual(personal.task!.id, 'Personal demo prompt.');
  const companySession = await manual(company.task!.id, 'Work demo prompt.');
  const otherPersonal = await manual(personal.task!.id, 'Second personal demo prompt.');
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: company.project.id, work: true } })).status()).toBe(200);

  // Personal: the Work session is neither offered beside nor shown when named in the address.
  await page.goto(`/tasks/${personal.task!.id}?session=${personalSession}&beside=${companySession}`);
  await expect(page.getByRole('region', { name: 'Session beside' })).toHaveCount(0);
  await expect(page.getByText('Work beside task')).toHaveCount(0);
  await page.getByRole('button', { name: 'More session actions' }).click();
  await expect(page.getByRole('menuitem', { name: /Personal beside task/ })).toHaveCount(1);
  await expect(page.getByRole('menuitem', { name: /Work beside task/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // A session of the same mode still opens beside.
  await page.goto(`/tasks/${personal.task!.id}?session=${personalSession}&beside=${otherPersonal}`);
  await page.getByRole('button', { name: 'Hide task details' }).click();
  await expect(page.getByRole('region', { name: 'Session beside' })).toBeVisible();

  // Work: the same holds the other way round.
  await mode(page, 'Work');
  await page.goto(`/tasks/${company.task!.id}?session=${companySession}&beside=${personalSession}`);
  await expect(page.getByRole('region', { name: 'Session beside' })).toHaveCount(0);
  await expect(page.getByText('Personal beside task')).toHaveCount(0);
  await mode(page, 'Personal');
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: company.project.id, work: false } })).status()).toBe(200);
});
