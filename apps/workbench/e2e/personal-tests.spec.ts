import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { freshRepo, seed, shownTestsTab, taskView, unlock } from './support';

/*
 * Milestone D: a Personal task's Verify view reads "Tests" (links stay ?view=verify), and
 * its test explorer reads JUnit reports a build already wrote, grouped by repository and
 * module, failures first. Nothing runs to produce them.
 */

const junit = (suite: string, cases: string) => `<?xml version="1.0"?>\n<testsuite name="${suite}" tests="2" time="0.4">\n${cases}\n</testsuite>\n`;

test('a Personal task names the view Tests and explores found reports without running anything', async ({ page }, info) => {
  await unlock(page);
  const root = await freshRepo('tests-explorer');
  await writeFile(join(root, 'settings.gradle'), "include 'orders'\n");
  await mkdir(join(root, 'orders', 'build', 'test-results', 'test'), { recursive: true });
  await writeFile(join(root, 'orders', 'build', 'test-results', 'test', 'TEST-com.example.OrderTest.xml'), junit('com.example.OrderTest', [
    '  <testcase classname="com.example.OrderTest" name="savesOrder" time="0.1"/>',
    '  <testcase classname="com.example.OrderTest" name="roundsTotal" time="0.3"><failure message="expected 10 but was 9">trace</failure></testcase>',
  ].join('\n')));
  const { task } = await seed(page, 'Tests shop', { root, task: { title: 'Fix rounding' } });

  // An old link still opens Tests: from 1024 px the bottom panel's Tests tab, with the
  // address rewritten in place (Back is unchanged); the tab never reads Verify.
  await page.goto(`/tasks/${task!.id}?view=verify`);
  await expect(shownTestsTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Verify', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/view=verify/);
  await taskView(page, 'Agent');
  await taskView(page, 'Tests');
  await expect(shownTestsTab(page)).toHaveAttribute('aria-selected', 'true');

  const explorer = page.getByTestId('test-explorer');
  await expect(explorer.getByRole('list', { name: 'Test reports by repository' })).toHaveCount(0);
  await explorer.getByRole('button', { name: 'Find test reports' }).click();
  const repository = explorer.locator('[data-test-repository]');
  await expect(repository).toContainText('Tests shop');
  await expect(repository).toContainText('1 failed · 1 passed');
  await expect(repository).toContainText('Module :orders');
  await expect(repository).toContainText('Revision unknown');
  const tests = explorer.getByRole('list', { name: 'Tests in com.example.OrderTest' });
  await expect(tests.getByRole('listitem').first()).toContainText('Failed');
  await expect(tests.getByRole('listitem').first()).toContainText('expected 10 but was 9');
  await expect(explorer).not.toContainText(/\bcurrent\b/i);

  await explorer.getByLabel('Show tests').selectOption('passed');
  await expect(tests.getByRole('listitem')).toHaveCount(1);
  await expect(tests).not.toContainText('Failed');
  expect((await new AxeBuilder({ page }).include('[data-testid="test-explorer"]').analyze()).violations).toEqual([]);
  await page.screenshot({ path: info.outputPath('01-tests-explorer.png'), fullPage: true });
});
