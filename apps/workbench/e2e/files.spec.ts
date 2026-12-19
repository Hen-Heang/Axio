import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { freshRepo, seed, unlock } from './support';

/*
 * The Code view's read-only file explorer, against a synthetic Git repository: the
 * tree, the filter, a file's text with line numbers, and what is never listed.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

async function gitRepo(label: string): Promise<string> {
  const root = await freshRepo(label);
  const git = (...args: string[]) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  };
  git('init', '-q', '-b', 'main');
  await mkdir(join(root, 'src', 'main', 'java', 'demo'), { recursive: true });
  await writeFile(join(root, 'src', 'main', 'java', 'demo', 'App.java'), 'package demo;\n\npublic class App {\n  public static void main(String[] args) {}\n}\n');
  await writeFile(join(root, 'README.md'), '# Demo\n');
  await writeFile(join(root, '.gitignore'), 'target/\n');
  await mkdir(join(root, 'target'));
  await writeFile(join(root, 'target', 'App.class'), 'compiled\n');
  await writeFile(join(root, '.env'), 'SECRET=never-shown\n');
  return root;
}

test('Files lists the project, opens a file read-only, and never lists ignored or secret files', async ({ page }) => {
  const root = await gitRepo('files-atlas');
  const { task } = await seed(page, 'Files Atlas', { root, task: { title: 'Read the code' } });
  await page.goto(`/tasks/${task!.id}?view=code`);

  // The unified Personal workspace: ?view=code opens the right panel's Code tab (the files).
  const side = page.getByRole('region', { name: 'Preview, Code and Changes' });
  const codeTab = side.getByRole('tab', { name: 'Code', exact: true });
  const changesTab = side.getByRole('tab', { name: 'Changes', exact: true });
  await expect(codeTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tablist', { name: 'Workspace view' })).toBeHidden();

  const tree = page.getByRole('list', { name: 'Project files' });
  await expect(tree.getByRole('button', { name: 'README.md' })).toBeVisible();
  await expect(tree.getByRole('button', { name: '.env' })).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'target' })).toHaveCount(0);

  // Folders open one level at a time.
  const src = tree.getByRole('button', { name: 'src', exact: true });
  await expect(src).toHaveAttribute('aria-expanded', 'false');
  await src.click();
  await expect(src).toHaveAttribute('aria-expanded', 'true');
  for (const folder of ['main', 'java', 'demo']) await tree.getByRole('button', { name: folder, exact: true }).click();
  await tree.getByRole('button', { name: 'App.java' }).click();

  const viewer = page.getByRole('region', { name: 'src/main/java/demo/App.java' });
  await expect(viewer).toContainText('public class App {');
  await expect(page.getByText(/5 lines/)).toBeVisible();
  // Read-only: nothing in the viewer can be edited.
  await expect(viewer.locator('textarea, [contenteditable="true"], input')).toHaveCount(0);

  // The filter finds by path, and a secret is not found either.
  const filter = page.getByLabel('Find a file');
  await filter.fill('readme');
  await expect(tree.getByRole('button', { name: 'README.md' })).toBeVisible();
  await filter.fill('.env');
  await expect(tree.getByText('No paths match this search.')).toBeVisible();
  await filter.fill('');

  // Switching to Changes and back to Code keeps the open file.
  await changesTab.click();
  await expect(viewer).toBeHidden();
  await codeTab.click();
  await expect(viewer).toContainText('public class App {');

  expect(await axe(page)).toEqual([]);

  // The route refuses what the tree does not list.
  const secret = await page.request.get(`/api/tasks/${task!.id}/files?path=.env`);
  expect(secret.status()).toBe(404);
  expect(await secret.text()).not.toContain('never-shown');
});

test('a project that is not a Git repository says so', async ({ page }) => {
  const { task } = await seed(page, 'Files Birch', { task: { title: 'No Git here' } });
  await page.goto(`/tasks/${task!.id}?view=code`);
  await expect(page.getByRole('region', { name: 'Preview, Code and Changes' }).getByRole('tab', { name: 'Code', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert').filter({ hasText: 'not a Git repository' })).toBeVisible();
});
