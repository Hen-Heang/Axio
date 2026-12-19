import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, advance, seed, setClaude, unlock } from './support';

/*
 * Build in a terminal (Personal only): after approving an implementation session, Build
 * with Claude Code opens the person's own Claude Code in a task terminal under the
 * conversation, with the prompt the server rendered as its one argument. The client is the
 * fake in tests/fixtures (test-only override): in its interactive mode it reports how many
 * arguments it received, its folder and whether the token reached it, then echoes typed
 * lines. No real Claude Code runs.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

// Claude Code is off by default; leave it that way for the specs that follow.
test.afterEach(async ({ page }) => {
  await setClaude(page, false);
});

async function closeAll(page: Page, taskId: string) {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  const { terminals } = await reply.json() as { terminals: { id: string }[] };
  for (const terminal of terminals) await page.request.post(`/api/terminals/${terminal.id}/close`, { headers: { origin: ORIGIN }, data: {} });
}

async function approveImplementation(page: Page, taskId: string) {
  await advance(page, taskId, ['load-context', 'investigate', 'plan', 'implement']);
  await page.goto(`/tasks/${taskId}`);
  await page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Implement' }).click();
  await expect(page.getByText(/Build with Claude Code opens your own Claude Code in a terminal here/)).toBeVisible();
  await page.getByRole('checkbox', { name: /I approve changes to this project/ }).check();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByText(/^Implementation · approved/)).toBeVisible();
}

test('Build with Claude Code opens the person\'s own Claude Code in a focused task terminal', async ({ page }) => {
  await setClaude(page, true);
  const { task, project } = await seed(page, 'Build terminal', { task: { title: 'Build terminal cancellation', checks: ['Orders can be cancelled'] } });
  try {
    await approveImplementation(page, task!.id);

    // Approval started nothing in a terminal.
    const before = await (await page.request.get(`/api/terminals?taskId=${task!.id}`)).json() as { terminals: unknown[] };
    expect(before.terminals).toHaveLength(0);

    // Copy prompt stays as the fallback; the primary action builds.
    await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeVisible();
    await page.getByRole('button', { name: 'Build with Claude Code' }).click();

    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Terminal', exact: true }) });
    const tab = section.getByRole('list', { name: 'Terminals' }).getByRole('listitem');
    await expect(tab).toHaveCount(1);
    await expect(tab.first()).toContainText('Claude Code · build');
    const screen = section.locator('[data-terminal]').first();
    await expect(screen).toBeVisible();
    await expect(screen).toContainText('FAKE-CLAUDE interactive args=1');
    await expect(screen).toContainText(`cwd=${project.root}`);
    await expect(screen).toContainText('token=absent key=absent');
    await expect(screen).toContainText('task line: Task: Build terminal cancellation');
    await expect(screen).toContainText('asks before each edit');
    // The cursor is in the new terminal: the person answers Claude Code there.
    await expect(screen.locator('textarea')).toBeFocused();
    await page.keyboard.type('yes');
    await page.keyboard.press('Enter');
    await expect(screen).toContainText('fake-claude heard: yes');

    // One Claude Code per task.
    await page.getByRole('button', { name: 'Build with Claude Code' }).click();
    await expect(page.getByText('Claude Code is already open in a terminal for this task.')).toBeVisible();
    await expect(tab).toHaveCount(1);
  } finally {
    await closeAll(page, task!.id);
  }
});

test('with Claude Code off, Build explains why and keeps Copy prompt; the server refuses too', async ({ page }) => {
  await setClaude(page, false);
  const { task } = await seed(page, 'Build off', { task: { title: 'Rename a field' } });
  await approveImplementation(page, task!.id);
  await expect(page.getByRole('button', { name: 'Build with Claude Code' })).toHaveCount(0);
  await expect(page.getByText(/Build with Claude Code is unavailable/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open terminal' })).toBeVisible();
  const refused = await page.request.post('/api/terminals/claude-build', { headers: { origin: ORIGIN }, data: { taskId: task!.id } });
  expect(refused.status()).toBe(409);
  expect((await (await page.request.get(`/api/terminals?taskId=${task!.id}`)).json() as { terminals: unknown[] }).terminals).toHaveLength(0);
});

test('Work mode and Work projects are refused on the server', async ({ page }) => {
  await setClaude(page, true);
  const { task, project } = await seed(page, 'Build work', { task: { title: 'Work change' } });
  await advance(page, task!.id, ['load-context', 'investigate', 'plan', 'implement']);
  const headers = { origin: ORIGIN };
  const approved = await page.request.post('/api/sessions', { headers, data: { taskId: task!.id, provider: 'manual', templateId: null, prompt: 'Make it.', intent: 'implement', approved: true } });
  expect(approved.status(), await approved.text()).toBe(201);
  try {
    // A Work project, asked from Personal mode.
    expect((await page.request.put('/api/work/scope', { headers, data: { projectId: project.id, work: true } })).status()).toBe(200);
    const workProject = await page.request.post('/api/terminals/claude-build', { headers, data: { taskId: task!.id } });
    expect(workProject.status()).toBe(409);
    expect((await workProject.json() as { code: string }).code).toBe('other-mode');
    // Work mode, whatever the project.
    expect((await page.request.put('/api/work/scope', { headers, data: { projectId: project.id, work: false } })).status()).toBe(200);
    await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
    const workMode = await page.request.post('/api/terminals/claude-build', { headers, data: { taskId: task!.id } });
    expect(workMode.status()).toBe(409);
    expect((await workMode.json() as { code: string }).code).toBe('other-mode');
    expect((await (await page.request.get(`/api/terminals?taskId=${task!.id}`)).json() as { terminals?: unknown[] }).terminals ?? []).toHaveLength(0);
  } finally {
    await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
    await closeAll(page, task!.id);
  }
});
