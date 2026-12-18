import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * The Terminal workspace (/terminals). The shell is the fake in tests/fixtures, enabled
 * through the test-only override: it reports its folder, then echoes each line. No real
 * shell runs.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function count(page: Page, taskId: string): Promise<number> {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  return ((await reply.json()) as { terminals: unknown[] }).terminals.length;
}

async function closeAll(page: Page, taskId: string) {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  const { terminals } = await reply.json() as { terminals: { id: string }[] };
  for (const terminal of terminals) await page.request.post(`/api/terminals/${terminal.id}/close`, { headers: { origin: ORIGIN }, data: {} });
}

function workspace(page: Page) {
  const tabs = page.getByRole('list', { name: 'Sessions', exact: true });
  return {
    tabs,
    rows: tabs.getByRole('listitem'),
    screens: page.locator('[data-session]:not([hidden]) [data-terminal]'),
    menu: page.getByRole('button', { name: 'New session', exact: true }),
    layouts: page.getByRole('group', { name: 'Layout' }),
  };
}

/** Starts a shell: the empty stage's one New terminal action, or the New session menu's Terminal. */
async function startShell(page: Page) {
  const ws = workspace(page);
  if (await ws.menu.isVisible()) {
    await ws.menu.click();
    await page.getByRole('region', { name: 'Kinds of session' }).getByRole('button', { name: /^Terminal/ }).click();
  } else {
    await page.getByRole('button', { name: 'New terminal', exact: true }).click();
  }
}

test('opening the workspace, choosing a layout or showing an empty panel starts nothing', async ({ page }) => {
  const { task } = await seed(page, 'Workspace Atlas', { task: { title: 'Idle workspace task' } });
  await page.goto(`/terminals?task=${task!.id}`);
  const ws = workspace(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Idle workspace task');
  await expect(page.getByText(/No terminal open/).first()).toBeVisible();
  // Grid is a rarer layout, kept in More layouts.
  await ws.layouts.getByRole('button', { name: 'More layouts' }).click();
  await page.getByRole('menuitem', { name: 'Grid' }).click();
  await page.reload();
  await expect(ws.layouts.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true');
  expect(await count(page, task!.id)).toBe(0);

  // With no terminal, the stage holds the one New terminal action; the New session menu
  // (and its list of AI clients) appears once a terminal is open.
  await expect(page.getByRole('button', { name: 'New terminal', exact: true })).toHaveCount(1);
  await expect(ws.menu).toHaveCount(0);
  expect(await count(page, task!.id)).toBe(0);

  // The breadcrumb names the project and task, and opens a searchable list of tasks.
  const picker = page.getByRole('button', { name: /^Choose project and task: Workspace Atlas \/ Idle workspace task/ });
  await picker.click();
  const list = page.getByRole('region', { name: 'Choose project and task' });
  await list.getByRole('textbox', { name: 'Find a project or task' }).fill('idle');
  await expect(list.getByRole('button', { name: 'Idle workspace task' })).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  expect(await count(page, task!.id)).toBe(0);

  const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
  expect(violations.map(item => item.id)).toEqual([]);
});

test('sessions start, rename, pin, stop, close, survive a reload, and appear in the sidebar', async ({ page }) => {
  const { task, project } = await seed(page, 'Workspace Birch', { task: { title: 'Workspace task' } });
  await page.goto(`/terminals?task=${task!.id}`);
  const ws = workspace(page);
  await ws.layouts.getByRole('button', { name: 'Single' }).click();

  await startShell(page);
  await expect(ws.rows).toHaveCount(1);
  await expect(ws.screens.first()).toContainText('FAKE-SHELL');
  // A new terminal takes the keyboard by itself: typing reaches it without a click.
  await expect(ws.screens.first().locator('textarea')).toBeFocused();
  await page.keyboard.type('typed without a click');
  await page.keyboard.press('Enter');
  await expect(ws.screens.first()).toContainText('fake-shell echo: typed without a click');
  await expect(ws.rows.first().getByRole('button', { name: /Test shell 1, Running/ })).toBeVisible();
  await expect.poll(async () => (await ws.screens.first().innerText()).replace(/\s+/g, '')).toContain(`cwd=${project.root}`.replace(/\s+/g, ''));

  // The AI clients are listed as manual: copying shows the command, and nothing starts.
  await ws.menu.click();
  const menu = page.getByRole('region', { name: 'Kinds of session' });
  for (const name of ['Claude Code', 'Codex CLI', 'Gemini CLI']) await expect(menu.getByText(name, { exact: true })).toBeVisible();
  await expect(menu.getByText('Start it yourself')).toHaveCount(3);
  // Not clipped by the tab strip: the menu's own last line is what is drawn at its centre.
  const note = menu.getByText(/does not start AI clients/);
  expect(await note.evaluate(element => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  })).toBe(true);
  await expect(menu.getByRole('button', { name: /Claude Code/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(ws.menu).toBeFocused();
  expect(await count(page, task!.id)).toBe(1);

  // Side by side with one session: the second panel is empty and starts nothing.
  await ws.layouts.getByRole('button', { name: 'Side by side' }).click();
  await expect(page.getByText('Empty panel. Nothing runs here until you open a terminal.')).toBeVisible();
  expect(await count(page, task!.id)).toBe(1);
  await page.getByRole('button', { name: 'New terminal in this panel' }).click();
  await expect(ws.rows).toHaveCount(2);
  await expect(ws.screens).toHaveCount(2);
  await expect(ws.screens.nth(1)).toContainText('FAKE-SHELL');

  // Rename the first.
  // Double-click renames; selecting the tab on the way must not pull focus into the terminal.
  await ws.tabs.getByRole('button', { name: /^Test shell 1,/ }).dblclick();
  const field = ws.tabs.getByRole('textbox', { name: 'New name for Test shell 1' });
  await expect(field).toBeFocused();
  await field.fill('API server');
  await field.press('Enter');
  await expect(ws.rows.first()).toContainText('API server');

  // Pin the second: it moves first, and Alt+1 now focuses it.
  await ws.tabs.getByRole('button', { name: 'Actions for Test shell 2' }).click();
  await page.getByRole('button', { name: 'Pin to the front' }).click();
  await expect(ws.rows.first()).toContainText('Test shell 2');
  await page.keyboard.press('Alt+2');
  await expect(ws.tabs.getByRole('button', { name: /^API server,/ })).toHaveAttribute('aria-current', 'true');
  // The screen takes the keyboard on the next frame; type once it has.
  await expect(page.locator('[data-session]', { hasText: 'API server' }).locator('textarea')).toBeFocused();
  await page.keyboard.type('hello from alt two');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-session]', { hasText: 'API server' }).locator('[data-terminal]')).toContainText('fake-shell echo: hello from alt two');

  // The sidebar lists both, by name, under their task in the project tree.
  const active = page.getByRole('navigation', { name: 'Main' });
  await expect(active.getByRole('link', { name: /API server, Shell running/ })).toBeVisible();
  await expect(active.getByRole('link', { name: /Test shell 2, Shell running/ })).toBeVisible();

  // A refresh returns to the same running terminals, redrawn from the server.
  await page.reload();
  await expect(ws.rows).toHaveCount(2);
  await expect(page.locator('[data-session]', { hasText: 'API server' }).locator('[data-terminal]')).toContainText('fake-shell echo: hello from alt two');
  await expect(page).toHaveURL(/term=term-/);

  // Stop keeps the output; close removes it.
  await ws.tabs.getByRole('button', { name: 'Actions for API server' }).click();
  await page.getByRole('button', { name: /^Stop/ }).click();
  await expect(ws.tabs.getByRole('button', { name: 'API server, Exited · stopped' })).toBeVisible();
  await expect(page.locator('[data-session]', { hasText: 'API server' }).locator('[data-terminal]')).toContainText('Stopped. The output stays');
  await ws.tabs.getByRole('button', { name: 'Actions for API server' }).click();
  await expect(page.getByRole('button', { name: /^Stop/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  await ws.tabs.getByRole('button', { name: 'Close API server' }).click();
  await expect(ws.rows).toHaveCount(1);
  expect(await count(page, task!.id)).toBe(1);

  // Focus mode covers the window (the app sidebar too) and shows one terminal; it is remembered.
  await page.getByRole('button', { name: 'Focus mode' }).click();
  const covers = async () => {
    const box = await page.locator('[data-focus="on"]').boundingBox();
    const size = page.viewportSize()!;
    return box !== null && box.x === 0 && box.y === 0 && box.width === size.width && box.height === size.height;
  };
  await expect.poll(covers).toBe(true);
  await expect(ws.screens).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Leave focus mode' })).toBeVisible();
  await page.getByRole('button', { name: 'Leave focus mode' }).click();
  await expect(page.locator('[data-focus="on"]')).toHaveCount(0);
  // Leaving gives the page its own scrolling back.
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');

  // The conversation is one click away.
  await expect(page.getByRole('link', { name: 'Conversation', exact: true })).toHaveAttribute('href', `/tasks/${task!.id}`);
  await closeAll(page, task!.id);
});

test('the task panel and the workspace show the same terminals', async ({ page }) => {
  const { task } = await seed(page, 'Workspace Cedar', { task: { title: 'Shared terminals' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByRole('button', { name: 'Show terminal' }).click();
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Terminal', exact: true }) });
  await section.getByRole('button', { name: 'New terminal' }).click();
  // xterm draws only while a screen is in view; the panel can sit below the fold.
  await section.locator('[data-terminal]').first().scrollIntoViewIfNeeded();
  await expect(section.locator('[data-terminal]').first()).toContainText('FAKE-SHELL');
  await section.locator('[data-terminal]').first().click();
  await page.keyboard.type('typed under the conversation');
  await page.keyboard.press('Enter');

  await section.getByRole('button', { name: 'More terminal actions' }).click();
  await page.getByRole('menuitem', { name: 'Open in the Terminal workspace' }).click();
  await expect(page).toHaveURL(new RegExp(`/terminals\\?task=${task!.id}`));
  await expect(workspace(page).screens.first()).toContainText('fake-shell echo: typed under the conversation');
  expect(await count(page, task!.id)).toBe(1);
  await closeAll(page, task!.id);
});

test('find in a terminal and clear its screen, sending nothing to the shell', async ({ page }) => {
  const { task } = await seed(page, 'Workspace Find', { task: { title: 'Find task' } });
  await page.goto(`/terminals?task=${task!.id}`);
  const ws = workspace(page);
  await ws.layouts.getByRole('button', { name: 'Single' }).click();
  await startShell(page);
  const screen = ws.screens.first();
  await expect(screen).toContainText('FAKE-SHELL');
  await page.keyboard.type('needle one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('needle two');
  await page.keyboard.press('Enter');
  await expect(screen).toContainText('fake-shell echo: needle two');

  // Ctrl+Shift+F opens Find instead of reaching the shell.
  const inputs: string[] = [];
  page.on('request', request => { if (request.url().includes('/input')) inputs.push(request.postData() ?? ''); });
  await screen.locator('textarea').focus();
  await page.keyboard.press('Control+Shift+F');
  const find = page.getByRole('search', { name: /^Find in / });
  await expect(find).toBeVisible();
  await find.getByRole('searchbox', { name: 'Find in terminal output' }).fill('NEEDLE');
  // Each line appears twice: typed, then echoed.
  await expect(find.getByRole('status')).toHaveText(/^\d+ of 4$/);
  await page.keyboard.press('Enter');
  await expect(find.getByRole('status')).toHaveText(/^\d+ of 4$/);
  await page.keyboard.press('Escape');
  await expect(find).toBeHidden();
  await expect(screen.locator('textarea')).toBeFocused();

  // Clear screen empties this view only; the shell keeps running.
  await ws.tabs.getByRole('button', { name: 'Actions for Test shell 1' }).click();
  await page.getByRole('button', { name: /^Clear screen/ }).click();
  await expect(screen).not.toContainText('needle one');
  // Focus moving to the find box and back sends the terminal's own focus reports
  // (ESC [ I / ESC [ O) when the shell asked for them, as any click elsewhere does; no text.
  const typed = inputs.map(body => (JSON.parse(body) as { data: string }).data).filter(data => data !== '\u001b[I' && data !== '\u001b[O');
  expect(typed, 'Find and Clear typed nothing into the shell').toEqual([]);
  expect(await count(page, task!.id)).toBe(1);
  await closeAll(page, task!.id);
});
