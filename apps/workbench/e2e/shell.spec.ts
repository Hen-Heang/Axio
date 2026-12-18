import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { chooseTheme, openSettingsDialog, ORIGIN, seed, unlock } from './support';

/*
 * The application frame at desktop width: navigation, planned items, and the display
 * preferences a person can change. Narrow widths are covered by the responsive spec.
 */
test.beforeEach(async ({ page }) => {
  await unlock(page);
});

test('the sidebar lists only screens that exist, with New session first', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const sidebar = page.getByRole('complementary', { name: 'Axio' });
  await expect(sidebar.getByRole('link', { name: 'New session' })).toHaveAttribute('href', '/?new=1');
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  // Terminal sits at the bottom with History and Settings, outside the main list.
  await expect(nav.getByRole('link', { name: 'Terminal', exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole('list', { name: 'More' }).getByRole('link', { name: 'Terminal', exact: true })).toBeVisible();
  // Every task is under its project, and all of them on /tasks (Home's View all, Search).
  for (const name of ['Workspace', 'Tasks']) await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Projects', exact: true })).toHaveAttribute('href', '/projects');
  await expect(nav.getByRole('button', { name: 'Add project', exact: true })).toBeVisible();
  // History and Settings sit at the bottom, outside the main list.
  await expect(sidebar.getByRole('link', { name: 'History', exact: true })).toHaveAttribute('href', '/sessions');
  await expect(sidebar.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  // The Prompt Library, the engineering reference and the theme moved to Search, Quick Start and Settings.
  for (const name of ['Prompt Library', 'Engineering', 'AI Sessions']) await expect(sidebar.getByRole('link', { name, exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole('group', { name: 'Theme' })).toHaveCount(0);
  // Tools that have no screen yet are left out of the navigation entirely.
  for (const name of ['Workflows', 'Changes', 'Verification', 'Connections', 'Knowledge']) await expect(sidebar.getByText(name, { exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
});

test('the sidebar collapses to an icon rail and stays collapsed after a reload', async ({ page }) => {
  const sidebar = page.getByRole('complementary', { name: 'Axio' });
  const brand = sidebar.getByRole('link', { name: 'Axio' });
  await expect(brand.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  const collapse = page.getByRole('button', { name: 'Collapse sidebar' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  const expand = page.getByRole('button', { name: 'Expand sidebar' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  expect((await sidebar.boundingBox())!.width).toBeLessThan(80);
  await expect(brand).toBeHidden();
  // Icons keep their names for assistive technology.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' })).toBeVisible();
  // The project tree has no room in the rail; its filter goes with it.
  await expect(sidebar.getByRole('searchbox', { name: 'Filter projects, tasks and sessions' })).toBeHidden();
  // History and Settings keep their icons in the rail.
  await expect(sidebar.getByRole('link', { name: 'History' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Settings' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  expect((await sidebar.boundingBox())!.width).toBeGreaterThan(200);
});

test('the theme is set in Settings → Appearance and survives a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const dialog = await openSettingsDialog(page, 'Appearance');
  const theme = dialog.getByRole('group', { name: 'Theme' });
  await theme.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(theme.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await chooseTheme(page, 'System');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('the task details can be put away, remember their tab and width, and stay away', async ({ page }) => {
  const { task } = await seed(page, 'Context service', { task: { title: 'Context task' } });
  await page.goto(`/tasks/${task!.id}`);
  const panel = page.locator('#task-details');
  await expect(panel).toBeVisible();
  // Overview is the first tab and shows the requirement.
  await expect(panel.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('region', { name: 'Requirement' })).toBeVisible();

  // Arrow keys move between tabs; the choice survives a reload.
  await panel.getByRole('tab', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('tab', { name: 'Review' })).toBeFocused();
  await expect(panel.getByRole('tab', { name: 'Review' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(panel.getByRole('tab', { name: 'Context' })).toHaveAttribute('aria-selected', 'true');
  // Context shows the project.
  await expect(panel.getByRole('tabpanel')).toContainText('Context service');

  // The edge resizes with the keyboard, within bounds, and the width is kept.
  const edge = page.getByRole('separator', { name: 'Resize task details' });
  const before = (await panel.boundingBox())!.width;
  await edge.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeGreaterThan(before + 40);
  await page.keyboard.press('Home');
  await expect(edge).toHaveAttribute('aria-valuenow', '560');
  await page.reload();
  await expect(panel.getByRole('tab', { name: 'Context' })).toHaveAttribute('aria-selected', 'true');
  expect(Math.round((await panel.boundingBox())!.width)).toBe(560);

  await page.getByRole('button', { name: 'Hide task details' }).click();
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Show task details' }).click();
  await expect(panel).toBeVisible();
});

test('the project tree leads back to a task and its session, and remembers what is open', async ({ page }) => {
  const { project, task } = await seed(page, 'Tree service', { task: { title: 'Tree task' } });
  const started = await page.request.post('/api/sessions', {
    headers: { origin: ORIGIN },
    data: { taskId: task!.id, provider: 'manual', templateId: 'investigate', prompt: 'Read the order flow.' },
  });
  expect(started.status(), await started.text()).toBe(201);
  const { session } = (await started.json()) as { session: { id: string } };

  await page.goto('/tasks');
  const tree = page.getByRole('region', { name: 'Projects' });
  const projectToggle = tree.getByRole('button', { name: 'Tasks in Tree service' });
  await expect(projectToggle).toHaveAttribute('aria-expanded', 'false');
  await projectToggle.click();
  await expect(projectToggle).toHaveAttribute('aria-expanded', 'true');
  const tasks = tree.getByRole('list', { name: 'Tasks in Tree service' });
  await tasks.getByRole('button', { name: 'Sessions for Tree task' }).click();
  // Status in words, not only a dot: a manual turn waits for a reply and is not "Running".
  const sessionLink = tasks.getByRole('link', { name: /Investigate.*Awaiting reply/ });
  await expect(sessionLink).toHaveAttribute('href', `/tasks/${task!.id}?session=${session.id}`);

  await page.reload();
  await expect(tree.getByRole('button', { name: 'Tasks in Tree service' })).toHaveAttribute('aria-expanded', 'true');
  await expect(sessionLink).toBeVisible();
  await sessionLink.click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${task!.id}\\?session=${session.id}$`));
  await expect(sessionLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Tree task', level: 1 })).toBeVisible();

  // Filtering opens every match and says when nothing matches.
  const filter = tree.getByRole('searchbox', { name: 'Filter projects, tasks and sessions' });
  await filter.fill('tree task');
  await expect(tree.getByRole('link', { name: 'Tree task' })).toBeVisible();
  await filter.fill('no such thing');
  await expect(tree.getByRole('status')).toHaveText('No matches for “no such thing”.');
  await filter.press('Escape');
  await expect(filter).toHaveValue('');

  // A project's menu starts a session there; Escape closes it and returns to its button.
  const actions = tree.getByRole('button', { name: 'Actions for Tree service' });
  await actions.click();
  const menu = tree.getByRole('menu', { name: 'Actions for Tree service' });
  await expect(menu.getByRole('menuitem', { name: 'New session' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Copy path' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(actions).toBeFocused();
  await actions.click();
  await menu.getByRole('menuitem', { name: 'New session' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?project=${project.id}`);
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue(project.id);
});

test('the command palette finds work and commands, by keyboard, without leaving this machine', async ({ page }) => {
  const { task } = await seed(page, 'Palette service', { task: { title: 'Palette findable task' } });
  const outside: string[] = [];
  page.on('request', request => { if (!request.url().startsWith(ORIGIN)) outside.push(request.url()); });
  await page.goto('/tasks');

  // The Search button opens it; Escape closes it and focus goes back to the button.
  const searchButton = page.getByRole('complementary', { name: 'Axio' }).getByRole('button', { name: 'Search' });
  await searchButton.click();
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  await expect(dialog).toBeVisible();
  const field = dialog.getByRole('combobox', { name: 'Search Axio' });
  await expect(field).toBeFocused();
  await expect(dialog.getByRole('group', { name: 'Commands' })).toBeVisible();
  expect(await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze().then(result => result.violations.map(violation => violation.id))).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(searchButton).toBeFocused();

  // ⌘K / Ctrl+K opens it anywhere; typing narrows it, the arrows move, Enter opens.
  await page.keyboard.press('ControlOrMeta+k');
  await expect(field).toBeFocused();
  await field.fill('palette findable');
  const option = dialog.getByRole('option', { name: /Palette findable task/ });
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(field).toHaveAttribute('aria-activedescendant', (await option.getAttribute('id'))!);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/tasks/${task!.id}$`));
  await expect(dialog).toBeHidden();

  // No results is said plainly.
  await page.keyboard.press('ControlOrMeta+k');
  await field.fill('zzz no such thing');
  await expect(dialog.getByRole('status')).toHaveText('Nothing matches “zzz no such thing”.');

  // A display command applies at once; a template only opens Home with it chosen.
  await field.fill('theme dark');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.keyboard.press('ControlOrMeta+k');
  await field.fill('use template debug');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${ORIGIN}/?template=debug`);
  await expect(page.getByRole('form', { name: 'Start a session' }).getByLabel('Template', { exact: true })).toHaveValue('debug');

  expect(outside, 'no request leaves the app').toEqual([]);
});

test('Settings resets the layout without touching drafts or the theme, and lists the shortcuts', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const { task } = await seed(page, 'Layout service', { task: { title: 'Layout task' } });
  const created = await page.request.post('/api/sessions', { headers: { origin: ORIGIN }, data: { taskId: task!.id, provider: 'manual', templateId: 'investigate', prompt: 'Look.' } });
  const { session } = (await created.json()) as { session: { id: string } };
  expect((await page.request.post(`/api/sessions/${session.id}/reply`, { headers: { origin: ORIGIN }, data: { reply: 'Seen.' } })).status()).toBe(202);

  // Change the layout, the theme and a draft.
  await page.goto(`/tasks/${task!.id}?session=${session.id}`);
  await page.getByLabel('Ask about this task').fill('Draft kept across a reset');
  await page.getByRole('complementary', { name: 'Task details' }).getByRole('tab', { name: 'Review' }).click();
  await page.getByRole('button', { name: 'Hide task details' }).click();
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await chooseTheme(page, 'Dark');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);

  // A deep link opens the page on one section; choosing another keeps the address in step.
  await page.goto('/settings?section=shortcuts');
  await expect(page.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('⌘K / Ctrl+K')).toBeVisible();
  await expect(page.getByText('⌘, / Ctrl+,')).toBeVisible();
  await page.getByRole('tab', { name: 'About' }).click();
  await expect(page).toHaveURL(/section=about/);
  await expect(page.getByRole('tabpanel')).toContainText(/Version \d+\.\d+\.\d+ · Experimental/);
  await expect(page.getByRole('tabpanel')).toContainText('Local only');
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByRole('button', { name: 'Reset layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Layout reset.' })).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-sidebar', 'collapsed');
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();

  // The details drawer is back to the mode's default (put away in Personal), on its first
  // tab once opened; the draft and the dark theme are untouched.
  await page.goto(`/tasks/${task!.id}?session=${session.id}`);
  await expect(page.locator('#task-details')).toBeHidden();
  await page.getByRole('button', { name: 'Show task details' }).click();
  await expect(page.locator('#task-details')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Task details' }).getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Ask about this task')).toHaveValue('Draft kept across a reset');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await chooseTheme(page, 'System');
});
