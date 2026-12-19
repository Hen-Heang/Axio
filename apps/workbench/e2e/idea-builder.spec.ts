import AxeBuilder from '@axe-core/playwright';
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ORIGIN, REPOS, setClaude, unlock } from './support';

/*
 * Idea first: describe an idea on Home, get a read-only plan from the (fake) assistant,
 * edit it, approve it, and create the project folder. Axio makes one empty folder in the
 * chosen Personal projects folder, runs git init and writes PLAN.md, and nothing else.
 * The client is the fake in tests/fixtures; no model is involved.
 */

const headers = { origin: ORIGIN };

test.beforeEach(async ({ page }) => {
  await unlock(page);
  await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
});

test('an idea is planned read-only, edited, approved, and becomes a new project folder', async ({ page }) => {
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `personal-projects-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });

  await page.goto('/');
  await expect(page.getByText('What do you want to build today?')).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.locator('#home-project')).toHaveValue('__new-idea__');
  await page.locator('#home-text').fill(`Habit tracker ${suffix}\nTrack daily habits with streaks.`);
  await page.getByRole('button', { name: 'Plan this idea' }).click();

  await expect(page).toHaveURL(/\/tasks\/[^?]+\?session=/);
  const plan = page.getByRole('region', { name: `Plan for Habit tracker ${suffix}` });
  await expect(plan.getByText(/Revision 1 · proposed by the assistant/)).toBeVisible({ timeout: 20_000 });
  expect((await new AxeBuilder({ page }).include('#idea-plan-heading').analyze()).violations).toEqual([]);

  // Edit: a new revision; the assistant's stays in the history.
  await plan.getByRole('button', { name: 'Edit plan' }).click();
  await plan.getByLabel('Plan').fill('## Summary\nA small habit tracker.\n\n## Milestones\n1. A page that lists habits.');
  await plan.getByRole('button', { name: 'Save revision' }).click();
  await expect(plan.getByText(/Revision 2 · edited by you/)).toBeVisible();
  await expect(plan.getByRole('heading', { name: 'Milestones' })).toBeVisible();

  // Approve, choose the projects folder, create.
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  // Another test in this server may have chosen a projects folder already.
  if (await dialog.getByRole('button', { name: 'Change' }).isVisible()) await dialog.getByRole('button', { name: 'Change' }).click();
  await dialog.getByLabel('Personal projects folder').fill(projectsRoot);
  await dialog.getByRole('button', { name: 'Use this folder' }).click();
  await expect(dialog.getByText('Personal projects folder:')).toBeVisible();
  await dialog.getByLabel('Folder name').fill(`habit-tracker-${suffix}`);
  await dialog.getByRole('button', { name: 'Create project only' }).click();
  await expect(page).toHaveURL(/\?start=implement/, { timeout: 20_000 });

  const root = join(await realpath(projectsRoot), `habit-tracker-${suffix}`);
  expect(await readFile(join(root, 'PLAN.md'), 'utf8')).toBe('## Summary\nA small habit tracker.\n\n## Milestones\n1. A page that lists habits.\n');
  expect((await lstat(join(root, '.git'))).isDirectory()).toBe(true);
});

test('a folder that already has files is never used, and nothing in it changes', async ({ page }) => {
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `personal-projects-taken-${suffix}`);
  await mkdir(join(projectsRoot, 'taken'), { recursive: true });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(projectsRoot, 'taken', 'notes.txt'), 'mine');
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);

  const idea = await page.request.post('/api/ideas', { headers, data: { name: `Taken ${suffix}` } });
  expect(idea.status()).toBe(201);
  const { project } = await idea.json() as { project: { id: string } };
  const task = await page.request.post('/api/tasks', { headers, data: { projectId: project.id, title: 'Plan it' } });
  const { task: { id: taskId } } = await task.json() as { task: { id: string } };
  // No approved plan yet: refused.
  expect((await page.request.post(`/api/ideas/${project.id}/create`, { headers, data: { taskId, folderName: 'taken', gitInit: false } })).status()).toBe(409);
  await page.request.post(`/api/tasks/${taskId}/plan`, { headers, data: { op: 'save', text: '## Summary\nx' } });
  await page.request.post(`/api/tasks/${taskId}/plan`, { headers, data: { op: 'approve', revision: 1 } });
  const refused = await page.request.post(`/api/ideas/${project.id}/create`, { headers, data: { taskId, folderName: 'taken', gitInit: true } });
  expect(refused.status()).toBe(409);
  expect(await readFile(join(projectsRoot, 'taken', 'notes.txt'), 'utf8')).toBe('mine');
  await expect(lstat(join(projectsRoot, 'taken', '.git'))).rejects.toThrow();
  await expect(lstat(join(projectsRoot, 'taken', 'PLAN.md'))).rejects.toThrow();
});

test('ideas, project creation and the projects folder are refused in Work mode, on the server', async ({ page }) => {
  await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
  expect((await page.request.post('/api/ideas', { headers, data: { name: 'Nope' } })).status()).toBe(409);
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot: REPOS } })).status()).toBe(409);
  expect((await page.request.get('/api/personal/projects-root', { headers })).status()).toBe(409);
  expect((await page.request.post('/api/ideas/anything/create', { headers, data: { taskId: 'x', folderName: 'x', gitInit: false } })).status()).toBe(409);
  // Work Home has no idea option.
  await page.goto('/');
  await expect(page.locator('option[value="__new-idea__"]')).toHaveCount(0);
});

test('the Personal projects folder is chosen in Settings', async ({ page }) => {
  const suffix = Date.now().toString(36);
  const folder = join(REPOS, `settings-projects-${suffix}`);
  await mkdir(folder, { recursive: true });
  await page.goto('/settings');
  await page.getByRole('button', { name: /^(Choose|Change)$/ }).click();
  await page.getByRole('textbox', { name: 'Personal projects folder' }).fill(folder);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(await realpath(folder))).toBeVisible();
  // heading-order is excluded: the Settings page's own "General" h3 already skips a level (not this change).
  expect((await new AxeBuilder({ page }).disableRules(['heading-order']).analyze()).violations).toEqual([]);
});

test('worktrees are read for Personal projects only, on the server', async ({ page }) => {
  await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
  expect((await page.request.get('/api/projects/anything/worktrees', { headers })).status()).toBe(409);
});

test('in a short window with the terminal open, the plan keeps Approve & Build in view and the page does not scroll', async ({ page }) => {
  await setClaude(page, true);
  await page.setViewportSize({ width: 1568, height: 707 });
  const suffix = Date.now().toString(36);
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#home-text').fill(`Short window ${suffix}\nA single static page with a toggle that remembers its state.`);
  await page.getByRole('button', { name: 'Plan this idea' }).click();
  const plan = page.getByRole('region', { name: `Plan for Short window ${suffix}` });
  await expect(plan.getByText(/Revision 1 · proposed by the assistant/)).toBeVisible({ timeout: 20_000 });
  // A plan as long as a real one (sixty lines), saved as a revision.
  await plan.getByRole('button', { name: 'Edit plan' }).click();
  const long = ['## Summary', 'A toggle that remembers its state.', '## Milestones', ...Array.from({ length: 60 }, (_, index) => `${index + 1}. Step ${index + 1}: build and check one small part.`)].join('\n');
  await page.locator('#idea-plan-edit').fill(long);
  await plan.getByRole('button', { name: 'Save revision' }).click();
  await expect(plan.getByText(/Revision 2 · edited by you/)).toBeVisible();
  // The terminal panel takes its share of the height, as it did when this was found.
  const show = page.getByRole('button', { name: 'Show terminal' });
  if (await show.isVisible()) await show.click();
  await expect(page.locator('#workspace-view-terminal')).toBeVisible();

  const approve = plan.getByRole('button', { name: 'Approve & Build' });
  await expect(approve).toBeInViewport();
  const measured = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Approve & Build')!;
    const box = button.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { page: document.scrollingElement!.scrollHeight - innerHeight, covered: !button.contains(top) };
  });
  expect(measured.page, 'the page itself never scrolls').toBeLessThanOrEqual(0);
  expect(measured.covered, 'nothing covers Approve & Build').toBe(false);
  // The plan text scrolls inside its own box; the button stays where it is.
  const before = await approve.boundingBox();
  await plan.getByLabel('Proposed plan').evaluate(element => { element.scrollTop = element.scrollHeight; });
  expect((await approve.boundingBox())!.y).toBe(before!.y);
  await approve.click();
  await expect(page.getByRole('dialog', { name: 'Approve & Build' })).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
});
