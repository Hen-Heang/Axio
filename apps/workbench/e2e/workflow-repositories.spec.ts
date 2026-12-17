import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, SCRATCH, unlock } from './support';

/*
 * Runs after work.spec.ts (alphabetical order), which expects an empty Work store.
 * V2.6 in the browser: discover repositories in a Work scan folder, get a suggested
 * repository for a TRD with its reasons, confirm it, verify a criterion, and see that a
 * changed requirement asks for fresh evidence. Synthetic folders and TRDs only; no git
 * command runs and no WE-ADP server is contacted.
 */

const SHOTS = process.env['AXIO_SHOTS'] ?? join(SCRATCH, 'shots');
const SIZES = [[1920, 1080], [1920, 855], [1440, 900], [1366, 768], [1170, 900], [1024, 768], [958, 800]] as const;
const headers = { origin: ORIGIN };

async function fakeRepository(root: string, settings: string, branches: string[] = ['main']) {
  await mkdir(join(root, '.git', 'refs', 'heads'), { recursive: true });
  await writeFile(join(root, '.git', 'HEAD'), `ref: refs/heads/${branches[0]}\n`);
  await writeFile(join(root, '.git', 'config'), '[remote "origin"]\n\turl = https://bot:not-a-real-token@git.example.com/team/acme-root.git\n');
  for (const branch of branches) {
    await mkdir(join(root, '.git', 'refs', 'heads', ...branch.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(root, '.git', 'refs', 'heads', ...branch.split('/')), `${'0'.repeat(40)}\n`);
  }
  await writeFile(join(root, 'settings.gradle'), settings);
  for (const folder of ['acme-core', 'acme-orders']) {
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, folder, 'build.gradle'), '');
  }
}

async function trd(page: Page, criterion: string) {
  const response = await page.request.post('/api/work/import', { headers, data: { json: JSON.stringify({ trdNumber: 'TRD-000000-950', title: '저장소 매칭 예시', projectName: 'ACME', repository: 'acme-orders', acceptanceCriteria: [{ acNumber: 'AC-01', content: criterion }] }) } });
  expect(response.status(), await response.text()).toBeLessThan(300);
}

async function noSidewaysScroll(page: Page, label: string) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(fits, `${label} scrolls sideways`).toBe(true);
}

test('discover, suggest with reasons, confirm, verify, and re-verify after a requirement change', async ({ page }) => {
  test.setTimeout(120_000);
  await unlock(page);
  await page.request.put('/api/work/connection', { headers, data: { source: 'none' } });
  const scan = join(SCRATCH, 'work-scan', '회사 프로젝트');
  await fakeRepository(join(scan, 'acme-platform'), "include 'acme-core', 'acme-orders'\n", ['main', 'feature/TRD-000000-950-matching']);

  await page.goto('/');
  await page.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Work' }).click();
  await expect(page.getByRole('heading', { name: 'My TRDs' })).toBeVisible();
  // The scan folder is added through the API (the folder browser's clicks are covered in add-project.spec).
  const added = await page.request.post('/api/repositories', { headers, data: { action: 'add-folder', path: scan } });
  expect(added.status(), await added.text()).toBe(200);

  // Projects → Discover: the scan finds the repository and says how far it looked.
  await page.goto('/projects');
  await page.getByRole('toolbar', { name: 'Repositories' }).getByRole('button', { name: 'Discover' }).click();
  const panel = page.getByTestId('discover-panel');
  await expect(panel.getByRole('list', { name: 'Scan folders' })).toContainText('회사 프로젝트');
  await panel.getByRole('button', { name: 'Discover repositories' }).click();
  await expect(panel.getByRole('status')).toContainText('Found 1 repository');
  const views = page.getByRole('group', { name: 'Show repositories' });
  await views.getByRole('button', { name: /^Available/ }).click();
  await expect(views.getByRole('button', { name: /^Available/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(views.getByRole('button', { name: /^Needs attention/ })).toHaveAttribute('aria-pressed', 'false');
  const available = page.getByRole('list', { name: 'Available repositories' });
  await expect(available.locator('[data-repository="acme-platform"]')).toContainText('Modules: acme-core, acme-orders');
  // The stored remote never shows a credential.
  await expect(page.getByText('not-a-real-token')).toHaveCount(0);
  await page.screenshot({ path: join(SHOTS, 'v26-projects-discover.png') });
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);

  // A TRD naming module acme-orders: the suggestion explains itself and waits for Confirm.
  await trd(page, 'Login is required');
  await page.goto('/work/manual--trd-000000-950');
  const suggestion = page.getByTestId('repository-panel');
  await expect(suggestion).toHaveAttribute('data-state', 'suggested');
  await expect(suggestion).toContainText('acme-platform / acme-orders');
  await expect(suggestion).toContainText('Contains the requested module acme-orders.');
  await expect(suggestion).toContainText('A local branch references this TRD');
  await expect(suggestion.getByRole('radio', { name: 'Use for this TRD only' })).toBeChecked();
  await expect(page.getByTestId('next-action')).toHaveText('Confirm repository');
  await page.screenshot({ path: join(SHOTS, 'v26-suggested.png') });
  await suggestion.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('repository-panel')).toHaveCount(0);
  await expect(page.getByText(/acme-platform \/ acme-orders/)).toBeVisible();
  await expect(page.getByTestId('next-action')).toHaveText('Open workspace');

  // Verify AC-01 with human evidence.
  await page.getByRole('tab', { name: 'Verify' }).click();
  await page.getByRole('list', { name: 'Acceptance criteria' }).getByRole('button', { name: /AC-01/ }).click();
  await page.getByRole('button', { name: 'Record result for AC-01' }).click();
  await page.getByLabel('Evidence kind').selectOption('human');
  await page.getByLabel('Evidence', { exact: true }).fill('Opened the page signed out and saw the login form');
  await page.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByText('1 of 1 verified')).toBeVisible();

  // The requirement changes: the old evidence is history and Passed needs new evidence.
  await trd(page, 'Login and a second factor are required');
  await page.goto('/work/manual--trd-000000-950?view=verify');
  await expect(page.getByText('Requirement changed. Verify again.').first()).toBeVisible();
  await expect(page.getByText('0 of 1 verified')).toBeVisible();
  await page.getByRole('list', { name: 'Acceptance criteria' }).getByRole('button', { name: /AC-01/ }).click();
  const changed = page.getByTestId('requirement-changed');
  await changed.getByRole('button', { name: 'View previous requirement' }).click();
  await expect(changed).toContainText('Login is required');
  await expect(page.locator('[data-historical]')).toContainText('Opened the page signed out');
  await page.getByRole('button', { name: 'Record result for AC-01' }).click();
  await expect(page.getByRole('button', { name: 'Save result' })).toBeDisabled();
  // A direct submission without new evidence is refused by the server too.
  const forged = await page.request.put('/api/work/trds/manual--trd-000000-950/results', { headers, data: { criterionId: 'AC-01', state: 'passed' } });
  expect(forged.status()).toBe(400);
  expect(await forged.text()).toContain('Requirement changed');
  await page.getByLabel('Evidence kind').selectOption('human');
  await page.getByLabel('Evidence', { exact: true }).fill('Signed in, was asked for the second factor');
  await page.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByText('1 of 1 verified')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'v26-reverified.png'), fullPage: true });

  // My TRDs shows the repository as connected, and the Needs repository view is empty for it.
  await page.goto('/');
  await expect(page.locator('[data-repository-state="connected"]:visible').first()).toBeVisible();
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^Needs repository/ }).click();
  await expect(page.getByRole('link', { name: '저장소 매칭 예시' })).toHaveCount(0);

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.goto('/work/manual--trd-000000-950');
    await noSidewaysScroll(page, `TRD page at ${width}x${height}`);
    await page.goto('/projects');
    await noSidewaysScroll(page, `Projects at ${width}x${height}`);
    if (width === 1920 && height === 855) await page.screenshot({ path: join(SHOTS, 'v26-projects-1920x855.png') });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Personal' }).click();
});
