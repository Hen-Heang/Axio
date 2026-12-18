import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { freshRepo, ORIGIN, seed, unlock } from './support';

/*
 * Milestone D: stage, unstage and commit in a Personal repository, only chosen files,
 * only after a confirmation naming the repository, branch and staged files. Nothing is
 * pushed, discarded or reset, and Work refuses every route.
 */

const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const headers = { origin: ORIGIN };

async function repository(label: string): Promise<string> {
  const root = await freshRepo(label);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'e2e@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(root, 'app.js'), 'export const a = 1;\n');
  git(root, 'add', '--', 'app.js', 'pom.xml');
  git(root, 'commit', '-q', '-m', 'initial');
  return root;
}

async function setMode(page: Page, mode: 'work' | 'personal') {
  await page.context().addCookies([{ name: 'axio_mode', value: mode, url: ORIGIN }]);
}

test('stage chosen files, confirm, and commit exactly what is staged; nothing is pushed', async ({ page }, info) => {
  await unlock(page);
  const root = await repository('git-commit');
  const { project, task } = await seed(page, 'Commit shop', { root, task: { title: 'Bump a' } });
  await writeFile(join(root, 'app.js'), 'export const a = 2;\n');
  await writeFile(join(root, 'notes.md'), 'draft\n');
  await writeFile(join(root, '.env.local'), 'SECRET=synthetic\n');
  const head = git(root, 'rev-parse', 'HEAD');

  await page.goto(`/tasks/${task!.id}?view=changes`);
  const panel = page.getByTestId('git-commit');
  await expect(panel).toContainText('On main');
  const notStaged = panel.getByRole('list', { name: 'Not staged files', exact: true });
  await expect(notStaged).toContainText('app.js');
  await expect(notStaged).toContainText('notes.md');
  // A credential-like file cannot be chosen at all.
  await expect(panel.getByLabel('Select .env.local')).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Stage selected' })).toBeDisabled();

  await panel.getByLabel('Select app.js').check();
  await panel.getByRole('button', { name: 'Stage selected' }).click();
  await expect(panel.getByRole('list', { name: 'Staged files', exact: true })).toContainText('app.js');
  expect(git(root, 'diff', '--cached', '--name-only')).toBe('app.js');

  await panel.getByLabel('Commit message').fill('Bump a to 2');
  await panel.getByRole('button', { name: 'Review commit…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Commit these files?' });
  await expect(dialog).toContainText('Commit shop');
  await expect(dialog).toContainText(root);
  await expect(dialog).toContainText('main');
  await expect(dialog.getByRole('list', { name: 'Staged files', exact: true }).getByRole('listitem')).toHaveText(['app.js']);
  expect((await new AxeBuilder({ page }).include('[data-testid="commit-confirm"]').analyze()).violations).toEqual([]);
  await page.screenshot({ path: info.outputPath('01-confirm.png') });

  // Cancelling commits nothing.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);

  await panel.getByRole('button', { name: 'Review commit…' }).click();
  await page.getByRole('dialog', { name: 'Commit these files?' }).getByRole('button', { name: 'Commit 1 file' }).click();
  await expect(panel.getByRole('status')).toContainText(/Committed [0-9a-f]{7} on main \(1 file\)\. Not pushed\./);
  expect(git(root, 'log', '-1', '--format=%s')).toBe('Bump a to 2');
  expect(git(root, 'show', '--name-only', '--format=', 'HEAD')).toBe('app.js');
  // Unstaged work is untouched, and nothing else moved.
  expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('draft\n');
  expect(git(root, 'status', '--porcelain', '--untracked-files=all').split('\n').sort()).toEqual(['?? .env.local', '?? notes.md']);
  expect(git(root, 'remote')).toBe('');

  // Unstage takes a file out of the index only.
  await panel.getByLabel('Select notes.md').check();
  await panel.getByRole('button', { name: 'Stage selected' }).click();
  await panel.getByRole('list', { name: 'Staged files', exact: true }).getByLabel('Select notes.md').check();
  await panel.getByRole('button', { name: 'Unstage selected' }).click();
  await expect(panel.getByRole('list', { name: 'Not staged files', exact: true })).toContainText('notes.md');
  expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('draft\n');
  expect(project.id).toBeTruthy();
});

test('the API refuses bulk or stale commits, and Work refuses every Git route', async ({ page }) => {
  await unlock(page);
  const root = await repository('git-guard');
  const { project } = await seed(page, 'Git guard', { root });
  const url = `/api/projects/${project.id}/git`;
  await writeFile(join(root, 'app.js'), 'export const a = 3;\n');
  await writeFile(join(root, 'other.js'), 'x\n');

  expect((await page.request.post(url, { headers, data: { op: 'stage', paths: ['.'] } })).status()).toBe(409);
  expect((await page.request.post(url, { headers, data: { op: 'stage', paths: [] } })).status()).toBe(400);
  expect((await page.request.post(url, { headers, data: { op: 'push' } })).status()).toBe(400);
  expect((await page.request.post(url, { headers, data: { op: 'stage', paths: ['app.js'] } })).status()).toBe(200);
  const { changes } = await (await page.request.get(url)).json() as { changes: { head: string; staged: string[] } };
  expect(changes.staged).toEqual(['app.js']);
  // Staged outside Axio after the review: refused, the index kept.
  git(root, 'add', '--', 'other.js');
  const stale = await page.request.post(url, { headers, data: { op: 'commit', message: 'x', staged: ['app.js'], head: changes.head } });
  expect(stale.status()).toBe(409);
  expect(git(root, 'diff', '--cached', '--name-only')).toBe('app.js\nother.js');
  // Without the token's origin the request never reaches Git.
  expect((await page.request.post(url, { headers: { origin: 'http://evil.example' }, data: { op: 'stage', paths: ['app.js'] } })).status()).toBe(403);

  // A Work project, and Work mode, are refused.
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: project.id, work: true } })).status()).toBe(200);
  const asWork = await page.request.get(url);
  expect(asWork.status()).toBe(409);
  await setMode(page, 'work');
  for (const response of [await page.request.get(url), await page.request.post(url, { headers, data: { op: 'stage', paths: ['app.js'] } })]) {
    expect(response.status()).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe('other-mode');
  }
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByTestId('git-commit')).toHaveCount(0);
  await setMode(page, 'personal');
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: project.id, work: false } })).status()).toBe(200);
  expect(git(root, 'diff', '--cached', '--name-only')).toBe('app.js\nother.js');
});
