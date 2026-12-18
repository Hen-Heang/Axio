import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { freshRepo, seed, unlock } from './support';

/*
 * Add project: one dialog, reached in one action from the sidebar, Home's project
 * picker, the command palette and the Projects page. Adding saves the path only; a
 * draft and the current page stay as they were.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

const dialogOf = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Add project' });

test('the sidebar + opens Add project in one click, and Escape returns focus to it', async ({ page }) => {
  await page.goto('/tasks');
  const plus = page.getByRole('complementary', { name: 'Axio' }).getByRole('button', { name: 'Add project', exact: true });
  await expect(plus).toHaveAttribute('title', 'Add project');
  await plus.click();
  const dialog = dialogOf(page);
  await expect(dialog.getByLabel('Project folder')).toBeFocused();
  await expect(page).toHaveURL(/\/tasks$/);

  // Tab stays inside the dialog.
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(plus).toBeFocused();
});

test('an invalid path is refused inline and nothing is added', async ({ page }) => {
  await page.goto('/projects');
  const before = ((await (await page.request.get('/api/projects')).json()) as { projects: unknown[] }).projects.length;
  await page.getByRole('main').getByRole('button', { name: 'Add project' }).click();
  const dialog = dialogOf(page);
  const path = dialog.getByLabel('Project folder');
  await dialog.getByRole('button', { name: 'Add project' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter the folder’s full path.');
  await path.fill('relative\\folder');
  await path.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText(/Use an absolute path/);
  await expect(path).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  const after = ((await (await page.request.get('/api/projects')).json()) as { projects: unknown[] }).projects.length;
  expect(after).toBe(before);
});

test('Home’s project picker adds a project, chooses it, and keeps the draft', async ({ page }) => {
  await seed(page, 'Picker existing');
  const root = await freshRepo('picker-new');
  await page.goto('/');
  const composer = page.getByRole('form', { name: 'Start a session' });
  const draft = composer.getByLabel('What do you want to build today?');
  await draft.fill('Keep this draft\nwhile adding a project');
  await composer.getByLabel('Project', { exact: true }).selectOption({ label: '+ Add project…' });

  const dialog = dialogOf(page);
  const path = dialog.getByLabel('Project folder');
  await expect(path).toBeFocused();
  // Windows' "Copy as path" puts quotes around the path; they are accepted.
  await path.fill(`"${root}"`);
  await expect(dialog.getByLabel('Name (optional)')).toHaveValue(basename(root));
  await dialog.getByRole('button', { name: 'Add project' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Added ${basename(root)}`)).toBeVisible();

  const projects = ((await (await page.request.get('/api/projects')).json()) as { projects: { id: string; root: string; name: string }[] }).projects;
  const added = projects.find(project => project.name === basename(root))!;
  await expect(composer.getByLabel('Project', { exact: true })).toHaveValue(added.id);
  await expect(draft).toHaveValue('Keep this draft\nwhile adding a project');
  // The sidebar lists it without a reload.
  await expect(page.getByRole('complementary', { name: 'Axio' }).getByRole('link', { name: basename(root), exact: true })).toBeVisible();
  // And the same folder again is refused, plainly.
  await composer.getByLabel('Project', { exact: true }).selectOption({ label: '+ Add project…' });
  await dialog.getByLabel('Project folder').fill(root);
  await dialog.getByRole('button', { name: 'Add project' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(`That folder is already added as “${basename(root)}”.`);
  await page.keyboard.press('Escape');
  await draft.fill('');
});

test('the command palette opens Add project, and Alt+N opens a focused composer', async ({ page }) => {
  await seed(page, 'Palette add');
  await page.goto('/sessions');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox');
  await search.fill('add project');
  await page.keyboard.press('Enter');
  const dialog = dialogOf(page);
  await expect(dialog.getByLabel('Project folder')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.keyboard.press('Alt+n');
  await expect(page).toHaveURL(/\/\?new=1$/);
  await expect(page.getByLabel('What do you want to build today?')).toBeFocused();
});

test('Browse walks folders by name and fills the path; nothing is added until Add project', async ({ page }) => {
  const root = await freshRepo('browse-pick');
  await page.goto('/projects');
  await page.getByRole('main').getByRole('button', { name: 'Add project' }).click();
  const dialog = dialogOf(page);

  // With nothing typed, Browse starts at home and the drives.
  await dialog.getByRole('button', { name: 'Browse…' }).click();
  const browser = dialog.getByRole('group', { name: 'Home and drives' });
  await expect(browser.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(browser.getByRole('button', { name: 'Open a folder to choose it' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Browse…' }).click();

  // With a folder typed, Browse starts there; a click opens a folder, Up goes back.
  await dialog.getByLabel('Project folder').fill(dirname(root));
  await dialog.getByRole('button', { name: 'Browse…' }).click();
  const list = dialog.getByRole('list', { name: `Folders in ${dirname(root)}` });
  await list.getByRole('button', { name: new RegExp(`^${basename(root)}`) }).click();
  await expect(dialog.getByRole('list', { name: `Folders in ${root}` })).toBeVisible();
  await expect(dialog.getByRole('list', { name: `Folders in ${root}` }).getByRole('button', { name: /^src/ })).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map(violation => violation.id), 'the folder browser').toEqual([]);
  await dialog.getByRole('button', { name: 'Up one folder' }).click();
  await expect(list).toBeVisible();
  await list.getByRole('button', { name: new RegExp(`^${basename(root)}`) }).click();
  await dialog.getByRole('button', { name: 'Choose this folder' }).click();

  await expect(dialog.getByLabel('Project folder')).toHaveValue(root);
  await expect(dialog.getByLabel('Project folder')).toBeFocused();
  await expect(dialog.getByLabel('Name (optional)')).toHaveValue(basename(root));
  const listed = async () => ((await (await page.request.get('/api/projects')).json()) as { projects: { root: string }[] }).projects.some(project => project.root === root);
  expect(await listed(), 'browsing adds nothing').toBe(false);
  await dialog.getByRole('button', { name: 'Add project' }).click();
  await expect(dialog).toBeHidden();
  expect(await listed()).toBe(true);
});

test('Remove from Axio asks first, then takes the project off the list and leaves its folder and task', async ({ page }) => {
  const { project, task } = await seed(page, 'Remove me', { task: { title: 'Task that stays' } });
  await page.goto('/projects');
  const row = page.locator(`[data-repository="Remove me"]`);
  await row.getByRole('button', { name: 'Remove Remove me from Axio' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remove Remove me from Axio?' });
  await expect(dialog).toContainText('The folder and its files stay on this computer');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Remove Remove me from Axio' }).click();
  await dialog.getByRole('button', { name: 'Remove from Axio' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  expect(existsSync(join(project.root, 'pom.xml'))).toBe(true);
  const projects = ((await (await page.request.get('/api/projects')).json()) as { projects: { id: string }[] }).projects;
  expect(projects.some(entry => entry.id === project.id)).toBe(false);
  expect((await page.request.get(`/api/tasks/${task!.id}`)).status()).toBe(200);
});
