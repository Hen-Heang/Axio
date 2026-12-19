import { lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, REPOS, setClaude, unlock } from './support';

/*
 * The regression for the QA Counter scenario, end to end in one isolated test server:
 * describe an idea, get a plan, Approve & Build once, let (simulated) Claude Code write a
 * static counter page, see it previewed inside Axio with no command typed, check it at
 * phone size, change it through an approved edit, review the diff, return to the preview
 * without restarting it, and remove the project with everything Axio started stopped.
 *
 * The provider is the fake in tests/fixtures (AX_FAKE_CLAUDE_EDITS=1): "yes" typed in its
 * terminal answers its edit question, as the person would. No model is used. The
 * person's real QA Counter project is never touched: everything lives under REPOS.
 */

const headers = { origin: ORIGIN };
const IDEA = 'A single HTML page displaying a counter starting at zero, with a +1 button and no dependencies.';

test.beforeEach(async ({ page }) => {
  await unlock(page);
  await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
});

test.afterEach(async ({ page }) => {
  await setClaude(page, false);
});

async function typeInTerminal(page: Page, text: string) {
  const screen = page.locator('#workspace-view-terminal [data-terminal]').first();
  await screen.locator('textarea').focus();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

async function previewState(page: Page, projectId: string) {
  return await (await page.request.get(`/api/projects/${projectId}/preview`)).json() as { strategy: string; service?: { id: string; port: number } };
}

async function planIdea(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#home-text').fill(`${name}\n${IDEA}`);
  await page.getByRole('button', { name: 'Plan this idea' }).click();
  await expect(page).toHaveURL(/\/tasks\/[^?]+\?session=/);
  const plan = page.getByRole('region', { name: `Plan for ${name}` });
  await expect(plan.getByText(/Revision 1 · proposed by the assistant/)).toBeVisible({ timeout: 20_000 });
  return plan;
}

test('a static counter is planned, built, previewed, changed and reviewed without a terminal command', async ({ page, context }) => {
  test.setTimeout(180_000);
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `approve-build-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);
  const name = `QA Counter ${suffix}`;
  const folder = `qa-counter-${suffix}`;

  // 1. A plan for the idea.
  const plan = await planIdea(page, name);

  // 2-3. One approval, after a summary of what it allows.
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  const summary = dialog.getByRole('definition');
  await expect(dialog.getByText('Plan', { exact: true })).toBeVisible();
  for (const term of ['Project', 'Folder', 'Git', 'Scope', 'Commands', 'Permissions']) await expect(dialog.getByText(term, { exact: true })).toBeVisible();
  await expect(summary.filter({ hasText: 'asks before each edit and each command' })).toBeVisible();
  await dialog.getByLabel('Folder name').fill(folder);
  await dialog.getByRole('button', { name: 'Approve & Build' }).click();
  const panel = page.getByRole('region', { name: 'Claude Code Terminal' });
  await expect(panel.getByTestId('build-state')).toContainText('Waiting for your approval', { timeout: 30_000 });

  const root = join(await realpath(projectsRoot), folder);
  expect((await lstat(join(root, '.git'))).isDirectory()).toBe(true);
  expect((await readFile(join(root, 'PLAN.md'), 'utf8')).length).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Copy prompt' })).toHaveCount(0);
  const { projects } = await (await page.request.get('/api/projects')).json() as { projects: { id: string; root: string }[] };
  const project = projects.find(item => item.root === root)!;
  expect(project).toBeTruthy();

  // 4. Claude Code asks; the person answers "yes" in the terminal; it writes index.html.
  await expect(page.locator('#workspace-view-terminal [data-terminal]').first()).toContainText('asks before each edit');
  await typeInTerminal(page, 'yes');
  await expect(page.locator('#workspace-view-terminal [data-terminal]').first()).toContainText('Wrote index.html');

  // 5-7. Static HTML is detected and previewed inside Axio, with no command typed.
  const side = page.getByRole('region', { name: 'Preview, Code and Changes' });
  await expect(side.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
  const frame = page.frameLocator('iframe[title^="Preview of"]');
  await expect(frame.locator('#count')).toHaveText('0', { timeout: 20_000 });
  const started = await previewState(page, project.id);
  expect(started.strategy).toBe('static');
  const port = started.service!.port;

  // 8-11. 0, +1, Enter, Refresh.
  await frame.getByRole('button', { name: '+1' }).click();
  await expect(frame.locator('#count')).toHaveText('1');
  await frame.getByRole('button', { name: '+1' }).press('Enter');
  await expect(frame.locator('#count')).toHaveText('2');
  await side.getByRole('button', { name: 'Refresh' }).click();
  await expect(frame.locator('#count')).toHaveText('0');
  await page.screenshot({ path: test.info().outputPath('preview-desktop.png') });

  // 12-13. 430 x 932, no horizontal overflow.
  await side.getByRole('button', { name: 'Mobile size' }).click();
  await expect(page.locator('iframe[title^="Preview of"]')).toHaveCSS('width', '430px');
  const inner = page.frames().find(item => item.url().startsWith(`http://localhost:${port}`))!;
  expect(await inner.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }))).toEqual({ width: 430, scroll: 430 });
  await page.screenshot({ path: test.info().outputPath('preview-mobile.png') });

  // 14-15. An approved edit restyles the button; the preview follows by itself.
  await typeInTerminal(page, 'restyle');
  await expect(page.locator('#workspace-view-terminal [data-terminal]').first()).toContainText('Do you want to make this edit to index.html?');
  await typeInTerminal(page, 'yes');
  await expect(frame.getByRole('button', { name: '+1' })).toHaveCSS('background-color', 'rgb(22, 163, 74)', { timeout: 20_000 });

  // 16-17. Changes shows index.html with the new colour.
  await side.getByRole('tab', { name: 'Changes' }).click();
  const changes = page.locator('#side-changes');
  await changes.getByRole('button', { name: /index\.html/ }).first().click();
  await expect(changes.getByText(/background: #16a34a/).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: test.info().outputPath('changes-diff.png') });

  // 18. Back to Preview: the same server, no restart, no reload of its state.
  await side.getByRole('tab', { name: 'Preview' }).click();
  await expect(frame.locator('#count')).toHaveText('0');
  expect((await previewState(page, project.id)).service?.port).toBe(port);

  // A second tab on the same task shares the one preview server.
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(second.frameLocator('iframe[title^="Preview of"]').locator('#count')).toHaveText('0', { timeout: 20_000 });
  expect((await previewState(page, project.id)).service?.port).toBe(port);
  await second.close();

  // 19. Remove the project: its terminals and preview server are stopped.
  const { terminals } = await (await page.request.get(`/api/terminals?taskId=${new URL(page.url()).pathname.split('/').pop()}`)).json() as { terminals: { id: string }[] };
  for (const terminal of terminals) await page.request.post(`/api/terminals/${terminal.id}/close`, { headers, data: {} });
  const removed = await page.request.delete(`/api/projects/${project.id}`, { headers });
  expect(removed.status(), await removed.text()).toBeLessThan(300);
  await expect(page.request.get(`http://localhost:${port}/`, { timeout: 3000 })).rejects.toThrow();
  const { services } = await (await page.request.get('/api/services')).json() as { services: { id: string }[] };
  expect(services.some(item => item.id === started.service!.id)).toBe(false);
  // The folder itself stays: Axio never deletes project files.
  expect((await lstat(join(root, 'index.html'))).isFile()).toBe(true);
});

test('Not now approves nothing and creates nothing', async ({ page }) => {
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `approve-reject-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);
  const plan = await planIdea(page, `Rejected ${suffix}`);
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  await dialog.getByLabel('Folder name').fill(`rejected-${suffix}`);
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(plan.getByText(/· approved/)).toHaveCount(0);
  await expect(lstat(join(projectsRoot, `rejected-${suffix}`))).rejects.toThrow();
});

test('with Claude Code off, Approve & Build says why and offers Create project only', async ({ page }) => {
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `approve-off-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);
  const plan = await planIdea(page, `Off ${suffix}`);
  await setClaude(page, false);
  await page.reload();
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  await expect(dialog.getByText(/Claude Code cannot be used/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve & Build' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Create project only' })).toBeEnabled();
});
