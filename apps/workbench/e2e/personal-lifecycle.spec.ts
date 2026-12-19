import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, REPOS, setClaude, unlock } from './support';

/*
 * The Toggle scenario of the UX milestone, end to end in one isolated test server: idea,
 * plan, Approve & Build, Claude Code's real lifecycle (from its hooks), the terminal panel
 * opening when Claude asks and folding away when its turn ends, the live preview keeping
 * its state across Preview / Code / Changes and maximize, pinning, and a second change.
 *
 * SIMULATED PROVIDER. The Claude Code here is tests/fixtures/fake-claude.mjs: it runs the
 * hooks Axio passes with --settings, as Claude Code does, through Axio's real relay; "yes"
 * typed in its terminal answers its edit question, as the person would. No model is used,
 * and this proves nothing about the real Claude Code beyond the contract the fake follows.
 */

const headers = { origin: ORIGIN };
const IDEA = 'A single HTML page containing an accessible OFF and ON toggle button.';

test.beforeEach(async ({ page }) => {
  await unlock(page);
  await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
});

test.afterEach(async ({ page }) => {
  await setClaude(page, false);
});

const terminalPanel = (page: Page) => page.locator('#workspace-view-terminal');
const screen = (page: Page) => page.locator('#workspace-view-terminal [data-terminal]').first();
const aiStatus = (page: Page) => page.getByRole('region', { name: 'Claude Code Terminal' }).getByTestId('ai-status');

async function typeInTerminal(page: Page, text: string) {
  await screen(page).locator('textarea').focus();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

async function frameSize(page: Page) {
  const box = await page.locator('iframe[title^="Preview of"]').boundingBox();
  return box ? { width: Math.round(box.width), height: Math.round(box.height) } : null;
}

test('Toggle: real lifecycle status, terminal auto-open and collapse, preview state, pin, next change', async ({ page }) => {
  test.setTimeout(240_000);
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `lifecycle-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);
  const name = `QA Toggle ${suffix}`;

  // 1-2. A new idea and its plan.
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#home-text').fill(`${name}\n${IDEA}`);
  await page.getByRole('button', { name: 'Plan this idea' }).click();
  const plan = page.getByRole('region', { name: `Plan for ${name}` });
  await expect(plan.getByText(/Revision 1 · proposed by the assistant/)).toBeVisible({ timeout: 20_000 });

  // 3. Approve & Build.
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  await dialog.getByLabel('Folder name').fill(`qa-toggle-${suffix}`);
  await dialog.getByRole('button', { name: 'Approve & Build' }).click();

  // 4-7. Implementation starts; the status is Claude Code's own (it asks to write a file),
  // and the terminal panel is open where it asks.
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'waiting-approval', { timeout: 30_000 });
  await expect(aiStatus(page)).toContainText('Waiting for your approval');
  await expect(terminalPanel(page)).toBeVisible();
  const taskId = new URL(page.url()).pathname.split('/').pop()!;

  // 8. The person approves in the terminal; the page is written.
  await typeInTerminal(page, 'yes');
  await expect(screen(page)).toContainText('Wrote index.html');

  // 9-10. The process stays alive, and the status is no longer "working".
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'ready', { timeout: 15_000 });
  await expect(aiStatus(page)).toHaveAttribute('data-process', 'running');
  await expect(aiStatus(page)).toContainText('Response ready');
  await expect(page.getByText('Claude Code is working in the terminal')).toHaveCount(0);
  const activity = await (await page.request.get(`/api/terminals/claude-build?taskId=${taskId}`)).json() as { activity: { process: string; turn: string } };
  expect(activity.activity).toMatchObject({ process: 'running', turn: 'ready' });

  // 11. The panel Axio opened folds away once safe, and the preview gains the room.
  const frame = page.frameLocator('iframe[title^="Preview of"]');
  await expect(frame.locator('#toggle')).toHaveText('OFF', { timeout: 20_000 });
  const before = await frameSize(page);
  await expect(terminalPanel(page)).toBeHidden({ timeout: 15_000 });
  await expect.poll(async () => (await frameSize(page))?.height ?? 0).toBeGreaterThan(before?.height ?? 0);
  const after = await frameSize(page);
  console.log(`PREVIEW fit pane before collapse ${before?.width}x${before?.height}, after ${after?.width}x${after?.height}`);
  // The terminal still runs: hiding is not closing.
  const { terminals } = await (await page.request.get(`/api/terminals?taskId=${taskId}`)).json() as { terminals: { id: string; kind: string; status: string }[] };
  expect(terminals.filter(item => item.kind === 'build').map(item => item.status)).toEqual(['running']);

  // 12-15. The live preview: OFF, click ON, Space OFF.
  const side = page.getByRole('region', { name: 'Preview, Code and Changes' });
  const toggle = frame.locator('#toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveText('ON');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.press('Space');
  await expect(toggle).toHaveText('OFF');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  // 16-17. Phone size, toggled ON; resizing does not reload the page.
  await side.getByRole('button', { name: 'Mobile size' }).click();
  await expect(page.locator('iframe[title^="Preview of"]')).toHaveCSS('width', '430px');
  await expect(side.getByTestId('preview-size')).toContainText('430 × 932');
  await toggle.click();
  await expect(toggle).toHaveText('ON');

  // 18-20. Code, then Changes with the diff.
  await side.getByRole('tab', { name: 'Code' }).click();
  await expect(page.locator('#side-code')).toBeVisible();
  await side.getByRole('tab', { name: 'Changes' }).click();
  const changes = page.locator('#side-changes');
  await changes.getByRole('button', { name: /index\.html/ }).first().click();
  await expect(changes.getByText(/aria-pressed/).first()).toBeVisible({ timeout: 15_000 });

  // 21-22. Back to Preview: still ON (the frame was never remounted).
  await side.getByRole('tab', { name: 'Preview' }).click();
  await expect(toggle).toHaveText('ON');

  // 23-24. Maximize, then Escape back to the same layout; still ON.
  await side.getByRole('button', { name: 'Maximize preview' }).click();
  await expect(page.getByRole('dialog', { name: 'Preview, maximized' })).toBeVisible();
  await expect(toggle).toHaveText('ON');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Preview, maximized' })).toHaveCount(0);
  await expect(side.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
  await expect(toggle).toHaveText('ON');

  // 25-26. The person opens the terminal and pins it; a finished turn does not fold it.
  await page.getByRole('button', { name: 'Show terminal' }).click();
  await expect(terminalPanel(page)).toBeVisible();
  await page.getByRole('button', { name: 'Pin the terminal panel open' }).click();
  await typeInTerminal(page, 'hello');
  await expect(screen(page)).toContainText('fake-claude heard: hello');
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'ready');
  await page.waitForTimeout(5000);
  await expect(terminalPanel(page)).toBeVisible();

  // 27-28. Another change: a new turn, asking for approval, then ready again.
  await typeInTerminal(page, 'restyle');
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'waiting-approval', { timeout: 15_000 });
  await typeInTerminal(page, 'yes');
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'ready', { timeout: 15_000 });

  // 29. The preview follows the change by itself.
  await expect(toggle).toHaveCSS('background-color', 'rgb(22, 163, 74)', { timeout: 20_000 });

  // 30. One Claude Code terminal and one preview server for the project.
  const listed = await (await page.request.get(`/api/terminals?taskId=${taskId}`)).json() as { terminals: { kind: string }[] };
  expect(listed.terminals.filter(item => item.kind === 'build')).toHaveLength(1);
  const { services } = await (await page.request.get('/api/services')).json() as { services: { id: string; label: string }[] };
  const { projects } = await (await page.request.get('/api/projects')).json() as { projects: { id: string; name: string }[] };
  const project = projects.find(item => item.name === name)!;
  expect(services.filter(item => item.id.startsWith('static-') && item.label === 'Static preview')).toHaveLength(1);

  // Clean up what this test started.
  await page.getByRole('button', { name: 'Unpin the terminal panel' }).click();
  for (const terminal of (await (await page.request.get(`/api/terminals?taskId=${taskId}`)).json() as { terminals: { id: string }[] }).terminals) {
    await page.request.post(`/api/terminals/${terminal.id}/close`, { headers, data: {} });
  }
  expect((await page.request.delete(`/api/projects/${project.id}`, { headers })).status()).toBeLessThan(300);
});

test('an old Manual session asks once: Continue with Claude Code or Stay in Manual', async ({ page }) => {
  await setClaude(page, true);
  const suffix = Date.now().toString(36);
  const projectsRoot = join(REPOS, `legacy-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);
  const name = `Legacy ${suffix}`;
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#home-text').fill(`${name}\n${IDEA}`);
  await page.getByRole('button', { name: 'Plan this idea' }).click();
  const plan = page.getByRole('region', { name: `Plan for ${name}` });
  await expect(plan.getByText(/Revision 1 · proposed by the assistant/)).toBeVisible({ timeout: 20_000 });
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  await dialog.getByLabel('Folder name').fill(`legacy-${suffix}`);
  // "Create project only", then an approved Manual session made as older Axio made them.
  await dialog.getByRole('button', { name: 'Create project only' }).click();
  await expect(page.getByRole('dialog', { name: 'Approve & Build' })).toHaveCount(0, { timeout: 20_000 });
  const taskId = new URL(page.url()).pathname.split('/').pop()!;
  const rendered = await page.request.post('/api/sessions', { headers, data: { taskId, provider: 'manual', templateId: 'implement-feature', prompt: 'Implement the plan.', inputs: {}, intent: 'implement', approved: true } });
  expect(rendered.status(), await rendered.text()).toBeLessThan(300);
  const { session } = await rendered.json() as { session: { id: string } };
  await page.goto(`/tasks/${taskId}?session=${session.id}`);

  const choice = page.getByRole('region', { name: 'Manual session' });
  await expect(choice).toContainText('This session was started in Manual mode.');
  await expect(page.getByRole('button', { name: 'Copy prompt' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Paste the reply' })).toHaveCount(0);
  await choice.getByText('What Claude Code receives').click();
  await expect(choice.getByText('not the earlier conversation')).toBeVisible();

  // Stay in Manual: the session's own controls, kept as they were.
  await choice.getByRole('button', { name: 'Stay in Manual' }).click();
  await expect(page.getByRole('textbox', { name: 'Paste the reply' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Manual session' })).toHaveCount(0);

  const { projects } = await (await page.request.get('/api/projects')).json() as { projects: { id: string; name: string }[] };
  const project = projects.find(item => item.name === name)!;
  expect((await page.request.delete(`/api/projects/${project.id}`, { headers })).status()).toBeLessThan(300);
});
