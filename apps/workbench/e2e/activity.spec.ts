import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { seed, setClaude, unlock } from './support';

/*
 * What Claude did during a turn, from a synthetic stream. The client is the fake in
 * tests/fixtures (FAKE:ACTIVITY): a read and a search that succeed, a read that fails,
 * a search left running for a few seconds, then an edit the read-only mode denied.
 * Every path and value is demo data; no real client and no paid request runs.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
  await setClaude(page, true);
});

test.afterEach(async ({ page }) => {
  await setClaude(page, false);
});

test('tool activity shows running, done and failed steps, folds when the turn ends, and keeps the raw output', async ({ page }) => {
  const { task } = await seed(page, 'Activity demo service', { task: { title: 'Demo activity task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Ask anything about this project').fill('FAKE:ACTIVITY look at the demo invoice module');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  const steps = conversation.locator('details').filter({ has: page.locator('summary', { hasText: /\d+ steps?/ }) });

  // While the turn runs: the steps are open, the pending search spins, the finished
  // ones are marked done, and the failed read says why.
  await expect(conversation).toContainText('Looking at the demo invoice module.');
  await expect(steps.getByLabel('running')).toBeVisible();
  await expect(steps).toHaveAttribute('open', '');
  await expect(steps.getByLabel('done')).toHaveCount(2);
  await expect(steps.getByLabel('failed')).toHaveCount(1);
  await expect(steps).toContainText('Failed: File does not exist: demo/invoice/Missing.java');
  await expect(steps.locator('summary')).toContainText('4 steps');
  await expect(steps.locator('summary')).toContainText('1 failed');
  await expect(steps.locator('summary')).toContainText('Finds files matching');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();

  // When it ends: the reply is the main text, the steps fold to one line, and every
  // step has its mark.
  await expect(conversation).toContainText('Demo finding: cancelInvoice has no test for an already-paid invoice.');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await expect(steps).not.toHaveAttribute('open', '');
  await expect(steps.getByLabel('running')).toHaveCount(0);
  await expect(steps.locator('summary')).toContainText('4 steps');
  await expect(steps.locator('summary')).toContainText('1 failed');

  // Expand and collapse.
  await steps.locator('summary').click();
  await expect(steps).toHaveAttribute('open', '');
  await expect(steps.getByLabel('done')).toHaveCount(3);
  await expect(steps.getByLabel('failed')).toHaveCount(1);
  await expect(steps.getByText('Failed: File does not exist: demo/invoice/Missing.java')).toBeVisible();
  await expect(steps).toContainText('Searches for');
  await expect(steps).toContainText('cancelInvoice');
  await steps.locator('summary').click();
  await expect(steps).not.toHaveAttribute('open', '');
  await expect(steps.getByText('Failed: File does not exist: demo/invoice/Missing.java')).toBeHidden();

  // The denied edit is reported as denied, and nothing was retried.
  await expect(conversation).toContainText('Not allowed in read-only mode');
  await expect(conversation).toContainText('Nothing was retried.');

  // The raw stream stays one click away, as recorded.
  await conversation.getByText('Raw output, turn 1').click();
  const raw = conversation.getByLabel('Raw output of turn 1');
  await expect(raw).toBeVisible();
  await expect(raw).toContainText('"tool_use"');
  await expect(raw).toContainText('"is_error":true');

  // A reload shows the same, folded, from the record.
  await page.reload();
  await expect(steps).not.toHaveAttribute('open', '');
  await expect(steps.locator('summary')).toContainText('1 failed');

  const scan = await new AxeBuilder({ page }).include('[aria-label="Conversation"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(scan.violations.map(violation => violation.id)).toEqual([]);
});
