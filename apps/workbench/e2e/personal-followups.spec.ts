import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, REPOS, setClaude, unlock } from './support';

/*
 * Conversational editing, per-turn diff and safe checkpoints (Tests A–E of the milestone),
 * end to end in one isolated test server.
 *
 * SIMULATED PROVIDER: tests/fixtures/fake-claude.mjs runs the hooks Axio passes, through
 * Axio's real relay, and asks before each edit; "yes" typed in its terminal answers, as the
 * person would. No model is used. The QA Toggle page it writes is untracked by Git, as in
 * the observed project. No real project of the person's is touched.
 */

const headers = { origin: ORIGIN };
const IDEA = 'A single HTML page containing an accessible OFF and ON toggle button with a light and dark theme.';
const FOLLOW_UP = 'Change the toggle button to green and add a reset button.';

test.beforeEach(async ({ page }) => {
  await unlock(page);
  await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
});

test.afterEach(async ({ page }) => {
  await setClaude(page, false);
});

const screen = (page: Page) => page.locator('#workspace-view-terminal [data-terminal]').first();
const aiStatus = (page: Page) => page.getByRole('region', { name: 'Claude Code Terminal' }).getByTestId('ai-status');
const sha = async (path: string) => createHash('sha256').update(await readFile(path)).digest('hex');

async function typeInTerminal(page: Page, text: string) {
  await screen(page).locator('textarea').focus();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

async function buildToggle(page: Page, suffix: string) {
  const projectsRoot = join(REPOS, `followups-${suffix}`);
  await mkdir(projectsRoot, { recursive: true });
  expect((await page.request.put('/api/personal/projects-root', { headers, data: { projectsRoot } })).status()).toBe(200);
  const name = `QA Toggle ${suffix}`;
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#home-text').fill(`${name}\n${IDEA}`);
  await page.getByRole('button', { name: 'Plan this idea' }).click();
  const plan = page.getByRole('region', { name: `Plan for ${name}` });
  await expect(plan.getByText(/Revision 1 · proposed by the assistant/)).toBeVisible({ timeout: 20_000 });
  await plan.getByRole('button', { name: 'Approve & Build' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve & Build' });
  await dialog.getByLabel('Folder name').fill(`qa-toggle-${suffix}`);
  await dialog.getByRole('button', { name: 'Approve & Build' }).click();
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'waiting-approval', { timeout: 30_000 });
  await typeInTerminal(page, 'yes');
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'ready', { timeout: 15_000 });
  const taskId = new URL(page.url()).pathname.split('/').pop()!;
  const { projects } = await (await page.request.get('/api/projects')).json() as { projects: { id: string; name: string; root: string }[] };
  const project = projects.find(item => item.name === name)!;
  return { taskId, project };
}

async function cleanup(page: Page, taskId: string, projectId: string) {
  for (const terminal of (await (await page.request.get(`/api/terminals?taskId=${taskId}`)).json() as { terminals: { id: string }[] }).terminals) {
    await page.request.post(`/api/terminals/${terminal.id}/close`, { headers, data: {} });
  }
  await page.request.delete(`/api/projects/${projectId}`, { headers });
}

test('A–D: a follow-up from the composer, its own diff, Undo and Redo, with the app state kept', async ({ page }) => {
  test.setTimeout(240_000);
  await setClaude(page, true);
  const { taskId, project } = await buildToggle(page, Date.now().toString(36));
  const index = join(project.root, 'index.html');
  const plan = join(project.root, 'PLAN.md');
  const planHash = await sha(plan);

  // A1-2. The preview works; the person turns the toggle ON (kept in localStorage).
  const frame = page.frameLocator('iframe[title^="Preview of"]');
  const toggle = frame.locator('#toggle');
  await expect(toggle).toHaveText('OFF', { timeout: 20_000 });
  await toggle.click();
  await expect(toggle).toHaveText('ON');
  await expect(toggle).toHaveCSS('background-color', 'rgb(37, 99, 235)');
  const sessionsBefore = (await (await page.request.get(`/api/tasks/${taskId}`)).json() as { sessions?: unknown[] }).sessions?.length;

  // A3-8. The follow-up goes through Axio's composer; Claude Code asks; the person approves in the terminal.
  const composer = page.getByRole('textbox', { name: 'Ask for changes' });
  await composer.fill(FOLLOW_UP);
  // A double click sends once.
  await page.getByRole('button', { name: 'Send to Claude Code' }).dblclick();
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'waiting-approval', { timeout: 15_000 });
  await expect(composer).toHaveValue('');
  await expect(page.locator('#workspace-view-terminal')).toBeVisible();
  await expect(screen(page)).toContainText('Do you want to make this edit to index.html?');
  await expect(page.getByTestId('followup-blocked')).toContainText('waiting for your approval');
  await typeInTerminal(page, 'yes');
  await expect(aiStatus(page)).toHaveAttribute('data-turn', 'ready', { timeout: 15_000 });
  const activity = await (await page.request.get(`/api/terminals/claude-build?taskId=${taskId}`)).json() as { activity: { prompts: number } };
  expect(activity.activity.prompts).toBe(2);
  const sessionsAfter = (await (await page.request.get(`/api/tasks/${taskId}`)).json() as { sessions?: unknown[] }).sessions?.length;
  expect(sessionsAfter).toBe(sessionsBefore);
  const { terminals } = await (await page.request.get(`/api/terminals?taskId=${taskId}`)).json() as { terminals: { kind: string }[] };
  expect(terminals.filter(item => item.kind === 'build')).toHaveLength(1);

  // A9. The preview follows: green, with a reset button; the toggle is still ON.
  await expect(toggle).toHaveCSS('background-color', 'rgb(22, 163, 74)', { timeout: 20_000 });
  await expect(frame.locator('#reset')).toBeVisible();
  await expect(toggle).toHaveText('ON');

  // The compact result: counts from the checkpoint only.
  const result = page.getByTestId('turn-result');
  await expect(result).toContainText('Changes ready');
  await expect(result.getByTestId('turn-counts')).toContainText('1 file changed · +2 −1');

  // B. Latest AI change: only this turn's lines, although index.html is untracked.
  await result.getByRole('button', { name: 'View changes' }).click();
  const changes = page.locator('#side-changes');
  await expect(changes.getByTestId('ai-changes')).toBeVisible();
  await expect(changes.getByTestId('ai-change-counts')).toContainText('+2 −1');
  await expect(changes.getByText('background: #16a34a').first()).toBeVisible();
  await expect(changes.getByText('<button id="reset" type="button">Reset</button>').first()).toBeVisible();
  await expect(changes.getByTestId('ai-changes').getByText('new file')).toHaveCount(0);
  // All Git changes still shows the whole untracked file.
  await changes.getByText('Git changes', { exact: true }).click();
  await expect(changes.getByRole('radio', { name: 'Git changes' })).toBeChecked();
  await expect(changes.getByText(/untracked/).first()).toBeVisible({ timeout: 15_000 });
  await changes.getByText('Latest AI change', { exact: true }).click();
  await expect(changes.getByTestId('ai-changes')).toBeVisible();

  // C. Undo: preview, confirm; blue again, no reset, still ON; PLAN.md untouched.
  await result.getByRole('button', { name: 'Undo' }).click();
  const undo = page.getByRole('dialog', { name: /Undo version/ });
  await expect(undo.getByTestId('restore-plan')).toContainText('index.html');
  await expect(undo.getByTestId('restore-plan')).toContainText('1 file will be restored.');
  await expect(undo.getByTestId('restore-plan')).toContainText('Code only');
  await undo.getByRole('button', { name: 'Undo change' }).click();
  await expect(undo).toHaveCount(0);
  await expect(toggle).toHaveCSS('background-color', 'rgb(37, 99, 235)', { timeout: 20_000 });
  await expect(frame.locator('#reset')).toHaveCount(0);
  await expect(toggle).toHaveText('ON', { timeout: 10_000 });
  expect(await sha(plan)).toBe(planHash);
  await expect(result).toContainText('Change undone');

  // D. Redo: green and reset return; the app still works.
  await result.getByRole('button', { name: 'Redo' }).click();
  const redo = page.getByRole('dialog', { name: /Redo version/ });
  await redo.getByRole('button', { name: 'Redo change' }).click();
  await expect(toggle).toHaveCSS('background-color', 'rgb(22, 163, 74)', { timeout: 20_000 });
  await page.getByRole('tablist', { name: 'Result' }).getByRole('tab', { name: 'Preview' }).click();
  await frame.locator('#reset').click();
  await expect(toggle).toHaveText('OFF');

  // E. The person edits index.html after the AI turn: Undo is refused, the edit kept.
  const edited = (await readFile(index, 'utf8')).replace('Reset</button>', 'Start over</button>');
  await writeFile(index, edited);
  await result.getByRole('button', { name: 'Undo' }).click();
  const blocked = page.getByRole('dialog', { name: /Undo version/ });
  await expect(blocked.getByRole('alert')).toContainText('cannot be restored safely');
  await expect(blocked.getByTestId('restore-plan')).toContainText('changed after the AI turn');
  await expect(blocked.getByRole('button', { name: 'Undo change' })).toBeDisabled();
  await blocked.getByRole('button', { name: 'Cancel' }).click();
  expect(await readFile(index, 'utf8')).toBe(edited);

  // F. A refresh does not resend anything; a draft survives it.
  await composer.fill('Explain the latest changes.');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Ask for changes' })).toHaveValue('Explain the latest changes.', { timeout: 15_000 });
  const after = await (await page.request.get(`/api/terminals/claude-build?taskId=${taskId}`)).json() as { activity: { prompts: number } };
  expect(after.activity.prompts).toBe(2);

  await cleanup(page, taskId, project.id);
});

test('F: a follow-up is refused while Claude Code waits for approval, and after the person typed in the terminal', async ({ page }) => {
  test.setTimeout(180_000);
  await setClaude(page, true);
  const { taskId, project } = await buildToggle(page, `f${Date.now().toString(36)}`);
  // The person types in the terminal without sending: Axio does not mix a message into it.
  await screen(page).locator('textarea').focus();
  await page.keyboard.type('half typed');
  const refused = await page.request.post('/api/terminals/claude-build/message', { headers, data: { taskId, text: 'Make it red.', requestId: 'req-typed-0001' } });
  expect(refused.status()).toBe(409);
  expect((await refused.json() as { code: string }).code).toBe('typed');
  // Work mode cannot reach it.
  await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
  const work = await page.request.post('/api/terminals/claude-build/message', { headers, data: { taskId, text: 'Make it red.', requestId: 'req-work-00001' } });
  expect(work.status()).toBe(409);
  const checkpoints = await page.request.get(`/api/projects/${project.id}/checkpoints`);
  expect(checkpoints.status()).toBe(409);
  await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
  // A missing checkpoint.
  const missing = await page.request.post(`/api/projects/${project.id}/checkpoints`, { headers, data: { op: 'preview', turn: '0123456789abcdef', direction: 'undo' } });
  expect(missing.status()).toBe(404);
  await cleanup(page, taskId, project.id);
});
