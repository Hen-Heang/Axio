import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * Settings as a dialog over the current screen, Home's Quick Start, and the status marks.
 * The shell is the fake in tests/fixtures; no real shell or model runs.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.target.join(' ')).slice(0, 3) }));
}

async function terminals(page: Page, taskId: string) {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  return ((await reply.json()) as { terminals: { id: string; status: string }[] }).terminals;
}

async function closeAll(page: Page, taskId: string) {
  for (const terminal of await terminals(page, taskId)) {
    await page.request.post(`/api/terminals/${terminal.id}/close`, { headers: { origin: ORIGIN }, data: {} });
  }
}

test('Settings opens over the page with Ctrl+, and from the sidebar, traps focus, and gives it back', async ({ page }) => {
  await page.goto('/tasks');
  const trigger = page.getByRole('complementary', { name: 'Axio' }).getByRole('link', { name: 'Settings', exact: true });
  await trigger.focus();
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  // It opened over Tasks, without navigating.
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeAttached();

  // The sections are tabs: arrow keys move between them, Home and End jump.
  const general = dialog.getByRole('tab', { name: 'General' });
  await general.focus();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('tab', { name: 'Appearance' })).toBeFocused();
  await expect(dialog.getByRole('tab', { name: 'Appearance' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(dialog.getByRole('tab', { name: 'About' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('tab', { name: 'General' })).toBeFocused();

  // Tab never leaves the dialog for the page behind it.
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const active = document.activeElement;
      return !active || active === document.body || Boolean(active.closest('dialog'));
    });
    expect(inside, `Tab ${step + 1} stays inside Settings`).toBe(true);
  }

  // Only functional sections are listed; Connections (the company WE-ADP source) only in Work mode.
  await expect(dialog.getByRole('tab')).toHaveText(['General', 'Appearance', 'Terminal', 'AI Providers', 'Shortcuts', 'About']);
  expect(await axe(page), 'settings dialog').toEqual([]);

  // Escape closes it and focus returns to the Settings link.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Ctrl+, opens it again, from anywhere outside a terminal; the close button closes it.
  await page.locator('body').press('Control+,');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings' }).filter({ visible: true }).click();
  await expect(dialog).toBeHidden();
});

test('the command palette opens Settings on a section', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Search Axio' }).fill('settings terminal');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Terminal' })).toHaveAttribute('aria-selected', 'true');
});

test('terminal settings ask before discarding, and a saved font size reaches a running terminal without restarting it', async ({ page }) => {
  const { task } = await seed(page, 'Settings Larch', { task: { title: 'Larch task' } });
  await page.goto(`/terminals?task=${task!.id}`);
  // With no terminal open, the stage holds the one New terminal action.
  await page.getByRole('button', { name: 'New terminal', exact: true }).click();
  const screen = page.locator('[data-session]:not([hidden]) [data-terminal]').first();
  await expect(screen).toContainText('FAKE-SHELL');
  await page.keyboard.type('kept through settings');
  await page.keyboard.press('Enter');
  await expect(screen).toContainText('fake-shell echo: kept through settings');
  const [before] = await terminals(page, task!.id);
  const fontSize = () => screen.evaluate(element => getComputedStyle(element.querySelector('.xterm-rows') ?? element).fontSize);
  expect(await fontSize()).toBe('14px');

  // Keys typed into the terminal stay there: Ctrl+, inside it does not open Settings.
  await expect(screen.locator('textarea')).toBeFocused();
  await page.keyboard.press('Control+,');
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();

  // Opened from outside the terminal, it shows the defaults.
  await page.getByRole('complementary', { name: 'Axio' }).getByRole('link', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('tab', { name: 'Terminal' }).click();
  const size = dialog.getByLabel('Font size');
  await expect(size).toHaveValue('14');
  await expect(dialog.getByLabel('Line height')).toHaveValue('1.4');
  await expect(dialog.getByLabel('Padding')).toHaveValue('12');
  await expect(dialog.getByLabel('Font', { exact: true })).toHaveValue('jetbrains');

  // An unsaved change is not lost to Escape: Settings asks first.
  await size.selectOption('18');
  await expect(dialog.getByText('Unsaved changes')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText('Save your terminal changes before closing?');
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toBeHidden();
  expect(await fontSize()).toBe('14px');

  // Saved, it applies to the running terminal in place: same process, same output.
  await page.locator('body').press('Control+,');
  await dialog.getByRole('tab', { name: 'Terminal' }).click();
  await dialog.getByLabel('Font size').selectOption('18');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByText('Saved. Open terminals use it now.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(fontSize).toBe('18px');
  await expect(screen).toContainText('fake-shell echo: kept through settings');
  const [after] = await terminals(page, task!.id);
  expect(after).toEqual(before);

  // It is remembered after a reload, and Restore defaults puts it back.
  await page.reload();
  await expect(screen).toContainText('fake-shell echo: kept through settings');
  await expect.poll(fontSize).toBe('18px');
  await page.goto('/settings?section=terminal');
  await page.getByRole('button', { name: 'Restore defaults' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Font size')).toHaveValue('14');
  await closeAll(page, task!.id);
});

test('Home keeps Quick Start to the essentials and lists what needs attention first', async ({ page }) => {
  const { task, project } = await seed(page, 'Home Maple', { task: { title: 'Maple review' } });
  for (const phase of ['load-context', 'investigate', 'plan', 'implement', 'verify', 'review', 'evaluate', 'human-approval']) {
    const moved = await page.request.patch(`/api/tasks/${task!.id}`, { headers: { origin: ORIGIN }, data: { phase } });
    expect(moved.status(), phase).toBe(200);
  }
  const blocked = await page.request.post('/api/tasks', { headers: { origin: ORIGIN }, data: { projectId: project.id, title: 'Maple blocked', acceptanceChecks: [] } });
  const blockedId = ((await blocked.json()) as { task: { id: string } }).task.id;
  expect((await page.request.patch(`/api/tasks/${blockedId}`, { headers: { origin: ORIGIN }, data: { status: 'blocked' } })).status()).toBe(200);

  await page.goto('/');
  const quick = page.getByRole('form', { name: 'Start a session' });
  // Visible: the task, the project, the assistant, Advanced options and Start. Nothing else.
  await expect(quick.getByLabel('What do you want to build today?')).toBeVisible();
  await expect(quick.getByLabel('Project', { exact: true })).toBeVisible();
  await expect(quick.getByLabel('Assistant')).toBeVisible();
  await expect(quick.getByRole('button', { name: 'Advanced options' })).toBeVisible();
  for (const hidden of [quick.getByLabel('Template', { exact: true }), quick.getByLabel('Prompt to send'), quick.getByRole('button', { name: 'Create task only' })]) await expect(hidden).toBeHidden();

  // Approval comes before blocked work, each with its status in words and a direct way in.
  const attention = page.getByRole('list', { name: 'Needs attention' });
  // (Other tests' records share this store, so only this test's two rows are compared.)
  const rows = (await attention.getByRole('listitem').allTextContents()).filter(text => text.includes('Maple'));
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain('Maple review');
  expect(rows[0]).toContain('Waiting for your review');
  expect(rows[1]).toContain('Maple blocked');
  await expect(attention.getByRole('link', { name: /Maple review/ })).toHaveAttribute('href', `/tasks/${task!.id}`);
  await expect(attention.getByRole('listitem').filter({ hasText: 'Maple review' }).locator('[data-status="approval"]')).toHaveCount(1);
  expect(await axe(page), 'home').toEqual([]);
});

test('status marks hold still for a person who prefers reduced motion', async ({ page }) => {
  const { task, project } = await seed(page, 'Motion Rowan', { task: { title: 'Rowan review' } });
  void project;
  for (const phase of ['load-context', 'investigate', 'plan', 'implement', 'verify', 'review', 'evaluate', 'human-approval']) {
    expect((await page.request.patch(`/api/tasks/${task!.id}`, { headers: { origin: ORIGIN }, data: { phase } })).status(), phase).toBe(200);
  }
  const animation = () => page.locator('[data-status="approval"] span span').first().evaluate(element => getComputedStyle(element).animationName);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  expect(await animation()).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  expect(await animation()).toBe('none');
});
