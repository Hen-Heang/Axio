import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { seed, unlock } from '../e2e/support';

/*
 * Browser memory of the task terminals: none, one, four in a grid, four after each
 * printed 40,000 lines, and after closing them all. The shell is the test fake (no real
 * shell runs); `npm run measure:shells` measures real shells. Each figure is read
 * through the Chrome DevTools Protocol after a forced garbage collection.
 */

interface Sample { label: string; heapMb: number; nodes: number; listeners: number }

async function sample(page: Page, cdp: CDPSession, label: string): Promise<Sample> {
  await page.waitForTimeout(1_000);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const value = (name: string) => metrics.find(metric => metric.name === name)?.value ?? NaN;
  return { label, heapMb: Math.round(value('JSHeapUsedSize') / 1024 / 102.4) / 10, nodes: value('Nodes'), listeners: value('JSEventListeners') };
}

test('task terminal memory in the browser', async ({ page }) => {
  await unlock(page);
  const { task } = await seed(page, 'Memory Terminals', { task: { title: 'Terminal memory task' } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const samples: Sample[] = [];

  await page.goto(`/tasks/${task!.id}`);
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Terminal', exact: true }) });
  const screens = section.locator('[data-terminal]');
  await expect(section.getByText(/No terminal open/)).toBeVisible();
  samples.push(await sample(page, cdp, 'Task page, no terminal'));

  await section.getByRole('button', { name: 'New terminal' }).click();
  await expect(screens.first()).toContainText('FAKE-SHELL');
  samples.push(await sample(page, cdp, '1 terminal'));

  for (let count = 2; count <= 4; count += 1) {
    await section.getByRole('button', { name: 'New terminal' }).click();
    await expect(screens).toHaveCount(count);
    await expect(screens.nth(count - 1)).toContainText('FAKE-SHELL');
  }
  await section.getByRole('group', { name: 'Terminal layout' }).getByRole('button', { name: 'Grid' }).click();
  samples.push(await sample(page, cdp, '4 terminals, grid'));

  for (let index = 0; index < 4; index += 1) {
    await screens.nth(index).click();
    await page.keyboard.type('flood');
    await page.keyboard.press('Enter');
    await expect(screens.nth(index)).toContainText('flood line 39999', { timeout: 60_000 });
  }
  samples.push(await sample(page, cdp, '4 terminals, each printed 40,000 lines'));

  for (let count = 4; count >= 1; count -= 1) {
    await section.getByRole('button', { name: /^Stop and close / }).first().click();
    await expect(screens).toHaveCount(count - 1);
  }
  samples.push(await sample(page, cdp, 'After closing all'));

  console.log('\nTerminal memory in the browser (Chromium, live heap after GC, 1920×1080, test shell)');
  console.log('| Scenario | JS heap (MB) | DOM nodes | Event listeners |');
  console.log('|---|---:|---:|---:|');
  for (const item of samples) console.log(`| ${item.label} | ${item.heapMb} | ${item.nodes} | ${item.listeners} |`);
});
