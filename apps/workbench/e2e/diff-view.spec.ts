import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { freshRepo, noSidewaysScroll, seed, unlock } from './support';

/*
 * The visual diff in the Code view and the commit panel, against a synthetic repository:
 * unified and side by side, line numbers, words for +/- markers, stepping between
 * changes, hidden unchanged lines, "Open in Code", the file viewer's line jump, wrap and
 * recently viewed files. Everything is read-only.
 */

const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

async function axe(page: Page, include?: string) {
  const builder = new AxeBuilder({ page });
  if (include) builder.include(include);
  const result = await builder.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

const original = Array.from({ length: 40 }, (_, index) => `    int value${index + 1} = ${index + 1}; // line ${index + 1}`);

async function repository(label: string): Promise<string> {
  const root = await freshRepo(label);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'e2e@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'src', 'Order.java'), ['public class Order {', ...original, '}', ''].join('\n'));
  await writeFile(join(root, 'README.md'), '# Orders\n');
  git(root, 'add', '--', 'src/Order.java', 'README.md');
  git(root, 'commit', '-q', '-m', 'initial');
  // Two separate changes, far enough apart to be two hunks with hidden lines between.
  const changed = [...original];
  changed[2] = '    int value3 = 300; // changed';
  changed[34] = '    String note = "late change";';
  await writeFile(join(root, 'src', 'Order.java'), ['public class Order {', ...changed, '}', ''].join('\n'));
  await writeFile(join(root, 'notes.md'), '# Notes\n\nA new file.\n');
  return root;
}

test('the Changes diff: unified and side by side, markers in words, stepping, hidden lines and Open in Code', async ({ page }) => {
  await unlock(page);
  const root = await repository('diff-view');
  const { task } = await seed(page, 'Diff shop', { root, task: { title: 'Read the diff' } });
  await page.setViewportSize({ width: 958, height: 900 });
  await page.goto(`/tasks/${task!.id}?view=code`);

  await expect(page.getByTestId('changes-summary')).toContainText(/\d+ files · \d+ untracked · all working-tree changes/);
  await expect(page.getByText('Earlier changes may be included.')).toBeVisible();
  const files = page.getByRole('list', { name: 'Changed files' });
  await files.getByRole('button', { name: /src\/Order\.java/ }).click();

  const diff = page.getByRole('region', { name: 'Unstaged diff', exact: true });
  await expect(diff).toContainText('Modified');
  await expect(diff).toContainText('+2');
  await expect(diff).toContainText('−2');
  // A screen reader hears what each marker means, not only a colour.
  await expect(diff.getByText('Added, new line 4:')).toHaveCount(1);
  await expect(diff.getByText('Removed, old line 4:')).toHaveCount(1);
  // Syntax colours apply to the Java source.
  await expect(diff.locator('.ax-tok-keyword').first()).toBeVisible();

  // Step between the two changes with the buttons and with ] / [.
  await diff.getByRole('button', { name: 'Next change' }).click();
  await expect(page.locator(':focus')).toHaveAttribute('data-change', '0');
  await page.keyboard.press(']');
  await expect(page.locator(':focus')).toHaveAttribute('data-change', '1');
  await page.keyboard.press('[');
  await expect(page.locator(':focus')).toHaveAttribute('data-change', '0');

  // Lines git left out between the hunks can be shown from the working-tree file.
  const body = diff.getByRole('region', { name: /src\/Order\.java changes/ });
  await expect(body).not.toContainText('value20 = 20');
  await diff.getByRole('button', { name: /Show \d+ hidden lines/ }).first().click();
  await expect(body).toContainText('value20 = 20');

  // Side by side is remembered.
  await diff.getByRole('button', { name: 'Side by side' }).click();
  await expect(diff.getByRole('button', { name: 'Side by side' })).toHaveAttribute('aria-pressed', 'true');
  await expect(body).toContainText('value3 = 300');
  await noSidewaysScroll(page, 'side by side at 958px');
  expect(await axe(page), 'diff view').toEqual([]);
  // The syntax and change colours keep contrast in the dark theme too (the diff only: the
  // rest of the page is checked in dark by accessibility.spec).
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  expect(await axe(page, '[data-testid="diff-view"]'), 'diff view, dark').toEqual([]);
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.reload();
  await files.getByRole('button', { name: /src\/Order\.java/ }).click();
  await expect(page.getByRole('region', { name: 'Unstaged diff', exact: true }).getByRole('button', { name: 'Side by side' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('region', { name: 'Unstaged diff', exact: true }).getByRole('button', { name: 'Unified' }).click();

  // The untracked file says so.
  await files.getByRole('button', { name: /notes\.md/ }).click();
  const untracked = page.getByRole('region', { name: 'Untracked diff', exact: true });
  await expect(untracked).toContainText('Untracked');
  await expect(untracked).toContainText('+# Notes');

  // Open in Code shows the file in Files at the first changed line.
  await files.getByRole('button', { name: /src\/Order\.java/ }).click();
  await page.getByRole('region', { name: 'Unstaged diff', exact: true }).getByRole('button', { name: 'Open src/Order.java in Code' }).click();
  const parts = page.getByRole('group', { name: 'Code view content' });
  await expect(parts.getByRole('button', { name: 'Files' })).toHaveAttribute('aria-pressed', 'true');
  const viewer = page.getByRole('region', { name: 'src/Order.java' });
  await expect(viewer).toContainText('value3 = 300');
  await expect(viewer.locator('[aria-current="location"]')).toHaveAttribute('data-line', '4');
  await expect(page).toHaveURL(/path=src%2FOrder\.java&line=4/);

  // Nothing was staged or changed by reading.
  expect(git(root, 'diff', '--cached', '--name-only')).toBe('');
  await noSidewaysScroll(page, 'files at 958px');
});

test('the file viewer: a link opens a line, wrap and copy controls, and recently viewed files', async ({ page }) => {
  await unlock(page);
  const root = await repository('diff-files');
  const { task } = await seed(page, 'Viewer shop', { root, task: { title: 'Read a file' } });
  await page.goto(`/tasks/${task!.id}?view=code&path=src%2FOrder.java&line=30`);

  const viewer = page.getByRole('region', { name: 'src/Order.java' });
  await expect(viewer.locator('[aria-current="location"]')).toHaveAttribute('data-line', '30');
  await expect(viewer.locator('[aria-current="location"]')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Copy contents of src/Order.java' })).toBeVisible();

  const wrap = page.getByRole('button', { name: 'Wrap lines' });
  await expect(wrap).toHaveAttribute('aria-pressed', 'false');
  await wrap.click();
  await expect(viewer).toHaveAttribute('data-wrap', 'on');

  await page.getByLabel('Go to line').fill('5');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(viewer.locator('[aria-current="location"]')).toHaveAttribute('data-line', '5');

  const tree = page.getByRole('list', { name: 'Project files' });
  await tree.getByRole('button', { name: 'README.md' }).click();
  await expect(page.getByRole('region', { name: 'README.md' })).toContainText('# Orders');
  const recent = page.getByRole('list', { name: 'Recently viewed files' });
  await expect(recent.getByRole('button')).toHaveText(['README.md', 'src/Order.java']);
  expect(await axe(page), 'file viewer').toEqual([]);
});

test('the commit panel shows a chosen file’s diff, read-only; credential-like files have none', async ({ page }) => {
  await unlock(page);
  const root = await repository('diff-commit');
  await writeFile(join(root, '.env.local'), 'SECRET=synthetic\n');
  const { project, task } = await seed(page, 'Commit diff', { root, task: { title: 'Look before staging' } });
  await page.goto(`/tasks/${task!.id}?view=changes`);
  const panel = page.getByTestId('git-commit');
  await expect(panel).toContainText('On main');
  await expect(panel.getByRole('button', { name: 'Show diff of .env.local' })).toHaveCount(0);

  await panel.getByRole('button', { name: 'Show diff of src/Order.java' }).click();
  const shown = panel.getByTestId('commit-diff');
  await expect(shown.getByRole('region', { name: 'Unstaged diff', exact: true })).toContainText('value3 = 300');
  expect(git(root, 'diff', '--cached', '--name-only')).toBe('');

  // Staging keeps the diff open and shows it as staged.
  await panel.getByLabel('Select src/Order.java').check();
  await panel.getByRole('button', { name: 'Stage selected' }).click();
  await expect(shown.getByRole('region', { name: 'Staged diff', exact: true })).toContainText('value3 = 300');

  // The route reads Personal projects only, and never a credential-like path.
  const url = `/api/projects/${project.id}/git`;
  expect((await page.request.get(`${url}?path=.env.local`)).status()).toBe(404);
  expect(await (await page.request.get(`${url}?path=.env.local`)).text()).not.toContain('synthetic');
  expect((await page.request.get(`${url}?path=README.md`)).status()).toBe(404);
});
