import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * The task terminals under the conversation (the terminal dock of the Agent view). The shell is the fake in tests/fixtures
 * (enabled through the test-only override), which reports its folder and whether the
 * token reached it, then echoes each line. No real shell runs.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

function panel(page: Page) {
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Terminal', exact: true }) });
  return {
    section,
    // One New terminal action: the empty state's, or the toolbar's once a terminal is open.
    create: section.getByRole('button', { name: 'New terminal' }).first(),
    tabs: section.getByRole('list', { name: 'Terminals' }).getByRole('listitem'),
    // The dock toggle sits in the task header (Ctrl+`).
    toggle: page.getByRole('button', { name: /^(Hide|Show) terminal$/ }),
    screen: (index: number) => section.locator('[data-terminal]').nth(index),
    layout: async (name: 'Single' | 'Side by side' | 'Grid') => {
      await section.getByRole('button', { name: 'More terminal actions' }).click();
      await page.getByRole('menuitemradio', { name }).click();
    },
  };
}

/** Opens the terminal dock under the conversation; it starts closed. */
async function showDock(page: Page) {
  const toggle = page.getByRole('button', { name: /^(Hide|Show) terminal$/ });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** Types into a terminal the way a person does: focus its screen, then keys. */
async function typeInto(page: Page, screen: ReturnType<ReturnType<typeof panel>['screen']>, text: string) {
  await screen.click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

async function closeAll(page: Page, taskId: string) {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  const { terminals } = await reply.json() as { terminals: { id: string }[] };
  for (const terminal of terminals) await page.request.post(`/api/terminals/${terminal.id}/close`, { headers: { origin: ORIGIN }, data: {} });
}

test('a terminal opens in the project folder without the token, runs what is typed, and survives a reload', async ({ page }) => {
  const { task, project } = await seed(page, 'Terminal Atlas', { task: { title: 'Terminal task' } });
  await page.goto(`/tasks/${task!.id}`);
  await showDock(page);
  const terminal = panel(page);
  await expect(terminal.section.getByText(/No terminal open/)).toBeVisible();
  await terminal.create.click();
  await expect(terminal.tabs).toHaveCount(1);
  await expect(terminal.tabs.first()).toHaveText(/Test shell 1/);
  const screen = terminal.screen(0);
  await expect(screen).toContainText('FAKE-SHELL');
  await expect(screen).toContainText('token=absent key=absent term=1');
  // The folder is the project's root (long paths wrap, so compare without spaces).
  await expect.poll(async () => (await screen.innerText()).replace(/\s+/g, '')).toContain(`cwd=${project.root}`.replace(/\s+/g, ''));

  await typeInto(page, screen, 'npm test');
  await expect(screen).toContainText('fake-shell echo: npm test');

  // Ctrl+K belongs to the shell while it has focus: the command palette stays shut.
  await screen.click();
  await page.keyboard.press('Control+K');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The terminal belongs to the task, not the page: it is still there, redrawn, after a reload.
  await page.reload();
  await expect(terminal.tabs).toHaveCount(1);
  await expect(terminal.screen(0)).toContainText('fake-shell echo: npm test');

  expect(await axe(page)).toEqual([]);
  await closeAll(page, task!.id);
});

test('tabs, split and grid show up to four; a fifth is refused; the × stops one', async ({ page }) => {
  const { task } = await seed(page, 'Terminal Birch', { task: { title: 'Four terminals' } });
  await page.goto(`/tasks/${task!.id}`);
  await showDock(page);
  const terminal = panel(page);
  for (let index = 1; index <= 4; index += 1) {
    await terminal.create.click();
    await expect(terminal.tabs).toHaveCount(index);
  }
  const visible = terminal.section.locator('[role="group"]:has([data-terminal]):visible');

  await terminal.layout('Single');
  await expect(visible).toHaveCount(1);
  await terminal.layout('Side by side');
  await expect(visible).toHaveCount(2);
  await expect(terminal.section.getByRole('button', { name: 'Side by side' })).toHaveAttribute('aria-pressed', 'true');
  await terminal.layout('Grid');
  await expect(visible).toHaveCount(4);
  await terminal.section.getByRole('button', { name: 'More terminal actions' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Grid' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // A fifth is not offered, and the server refuses one too.
  await expect(terminal.section.getByRole('button', { name: 'New terminal' })).toBeDisabled();
  const fifth = await page.request.post('/api/terminals', { headers: { origin: ORIGIN }, data: { taskId: task!.id, cols: 80, rows: 24 } });
  expect(fifth.status()).toBeGreaterThanOrEqual(400);
  expect(((await fifth.json()) as { error: string }).error).toContain('A task can have 4 terminals');
  await expect(terminal.tabs).toHaveCount(4);

  await terminal.section.getByRole('button', { name: 'Close Test shell 2' }).click();
  await expect(terminal.tabs).toHaveCount(3);
  await expect(terminal.tabs.filter({ hasText: 'Test shell 2' })).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await closeAll(page, task!.id);
});

test('Ctrl+` hides and shows the panel, keeps the shell running, and a shell that exits says so', async ({ page }) => {
  const { task } = await seed(page, 'Terminal Cedar', { task: { title: 'Toggle task' } });
  await page.goto(`/tasks/${task!.id}`);
  await showDock(page);
  const terminal = panel(page);
  await terminal.create.click();
  const screen = terminal.screen(0);
  await expect(screen).toContainText('FAKE-SHELL');

  // From inside the terminal: the chord is the app's, not the shell's.
  await screen.click();
  await page.keyboard.press('Control+Backquote');
  await expect(terminal.toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(screen).toBeHidden();
  await page.locator('body').press('Control+Backquote');
  await expect(terminal.toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(screen).toBeVisible();

  // Hidden is remembered across a reload.
  await terminal.toggle.click();
  await page.reload();
  await expect(terminal.toggle).toHaveAttribute('aria-expanded', 'false');
  await terminal.toggle.click();
  await expect(terminal.screen(0)).toContainText('FAKE-SHELL');

  await typeInto(page, terminal.screen(0), 'exit');
  await expect(terminal.screen(0)).toContainText('Process exited with code 3.');
  await expect(terminal.tabs.first()).toContainText('Exited · code 3');
  await closeAll(page, task!.id);
});

test('two pages on one task share its terminals: opened in one, typed in the other, closed in either', async ({ page, context }) => {
  const { task } = await seed(page, 'Terminal Dune', { task: { title: 'Two pages' } });
  await page.goto(`/tasks/${task!.id}`);
  // The dock's open state is a preference shared by the browser's pages: open it once.
  await showDock(page);
  const second = await context.newPage();
  await second.goto(`/tasks/${task!.id}`);
  await expect(second.getByRole('button', { name: 'Hide terminal' })).toHaveAttribute('aria-expanded', 'true');
  const here = panel(page);
  const there = panel(second);

  await here.create.click();
  await expect(here.screen(0)).toContainText('FAKE-SHELL');
  // The other page learns of it from its own event stream, without a reload.
  await expect(there.tabs).toHaveCount(1);
  // xterm draws only while a screen is in view, and nothing has scrolled this page to
  // its terminal panel, so look at it the way a person would before reading it.
  await there.screen(0).scrollIntoViewIfNeeded();
  await expect(there.screen(0)).toContainText('FAKE-SHELL');

  await typeInto(second, there.screen(0), 'from the second page');
  await expect(here.screen(0)).toContainText('fake-shell echo: from the second page');

  await there.section.getByRole('button', { name: 'Close Test shell 1' }).click();
  await expect(there.tabs).toHaveCount(0);
  await expect(here.tabs).toHaveCount(0);
  await expect(here.section.getByText(/No terminal open/)).toBeVisible();
  await second.close();
});
