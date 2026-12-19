import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { freshRepo, noSidewaysScroll, ORIGIN, seed, unlock } from './support';

/*
 * Milestone E: every Personal surface this milestone touched, at the brief's widths, with
 * real content (a group, changed and staged files, found test reports): nothing scrolls
 * sideways, nothing pokes out, and axe finds no WCAG 2.2 AA violation. Screenshots are
 * saved for review.
 */

const WIDTHS = [[1920, 1080], [1440, 900], [1366, 768], [1280, 800], [1170, 900], [1024, 768], [958, 800]] as const;
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

async function repository(label: string): Promise<string> {
  const root = await freshRepo(label);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'e2e@example.invalid');
  await writeFile(join(root, 'settings.gradle'), "include 'orders'\n");
  await mkdir(join(root, 'orders', 'build', 'test-results', 'test'), { recursive: true });
  await writeFile(join(root, '.gitignore'), 'build/\n');
  git(root, 'add', '--', '.gitignore', 'pom.xml', 'settings.gradle');
  git(root, 'commit', '-q', '-m', 'initial');
  await writeFile(join(root, 'orders', 'build', 'test-results', 'test', 'TEST-com.example.order.service.OrderCancellationServiceTest.xml'), [
    '<?xml version="1.0"?>',
    '<testsuite name="com.example.order.service.OrderCancellationServiceTest" tests="2" time="0.4">',
    '  <testcase classname="com.example.order.service.OrderCancellationServiceTest" name="cancellingAShippedOrderIsRefusedWithAClearMessageForTheCustomer" time="0.1"/>',
    '  <testcase classname="com.example.order.service.OrderCancellationServiceTest" name="refundsTheFullAmount" time="0.3"><failure message="expected 10000 but was 9000 — a long failure message that has to wrap on a narrow window">trace</failure></testcase>',
    '</testsuite>',
  ].join('\n'));
  await mkdir(join(root, 'src', 'main', 'java', 'com', 'example', 'order', 'service'), { recursive: true });
  await writeFile(join(root, 'src', 'main', 'java', 'com', 'example', 'order', 'service', 'OrderCancellationService.java'), 'class OrderCancellationService {}\n');
  await writeFile(join(root, 'README.md'), 'notes\n');
  git(root, 'add', '--', 'README.md');
  return root;
}

test('Personal surfaces fit every width in the brief and pass axe', async ({ page }, info) => {
  test.setTimeout(240_000);
  await unlock(page);
  const api = await seed(page, 'Order service API with a deliberately long display name', { root: await repository('widths-api'), task: { title: 'Cancel an order before it ships, with a title long enough to wrap' } });
  const web = await seed(page, 'Order web', { root: await repository('widths-web') });
  const created = await page.request.post('/api/groups', { headers: { origin: ORIGIN }, data: { name: 'Order platform', members: [{ projectId: web.project.id, role: 'frontend' }, { projectId: api.project.id, role: 'backend' }] } });
  expect(created.status(), await created.text()).toBe(201);
  const { group } = await created.json() as { group: { id: string } };
  const taskId = api.task!.id;

  const screens: [string, string, (page: Page) => Promise<void>][] = [
    ['home', '/', async () => { await expect(page.getByRole('form', { name: 'Start a session' })).toBeVisible(); }],
    ['group', `/groups/${group.id}`, async () => {
      await expect(page.getByRole('list', { name: 'Repositories in this group' })).toBeVisible();
      await page.getByTestId('test-explorer').getByRole('button', { name: 'Find test reports' }).click();
      await expect(page.getByTestId('test-explorer').locator('[data-test-repository]')).toHaveCount(2);
    }],
    ['project', `/projects/${api.project.id}`, async () => { await expect(page.getByTestId('git-commit')).toContainText('Staged'); }],
    ['task-changes', `/tasks/${taskId}?view=changes`, async () => { await expect(page.getByTestId('git-commit')).toContainText('README.md'); }],
    ['task-tests', `/tasks/${taskId}?view=verify`, async () => {
      await page.getByTestId('test-explorer').getByRole('button', { name: 'Find test reports' }).click();
      await expect(page.getByTestId('test-explorer')).toContainText('1 failed');
    }],
    // The terminal at full size: the Terminal view below 1024 px, the maximized bottom panel above.
    ['task-terminal', `/tasks/${taskId}?view=terminal`, async () => { await expect(page.locator('#workspace-view-terminal')).toBeVisible(); await expect(page.getByRole('region', { name: 'AI sessions' })).toBeHidden(); }],
  ];

  const failures: string[] = [];
  for (const [width, height] of WIDTHS) {
    await page.setViewportSize({ width, height });
    for (const [label, path, ready] of screens) {
      await page.goto(path);
      await ready(page);
      await noSidewaysScroll(page, `${label} at ${width}x${height}`);
      const violations = await axe(page);
      if (violations.length) failures.push(`${label} at ${width}x${height}: ${violations.join(' | ')}`);
      await page.screenshot({ path: info.outputPath(`${width}x${height}-${label}.png`) });
    }
  }
  expect(failures).toEqual([]);
});
