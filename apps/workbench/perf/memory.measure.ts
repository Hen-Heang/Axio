import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from '../e2e/support';

/*
 * Browser memory of the task workspace with one session and with two side by side,
 * and after repeated view switches. Each figure is read through the Chrome DevTools
 * Protocol after a forced garbage collection, so it is the live heap, not garbage.
 * The page's own process only: the Next.js server and the AI client are not included.
 */

interface Sample { label: string; heapMb: number; nodes: number; listeners: number }

async function sample(page: Page, cdp: CDPSession, label: string): Promise<Sample> {
  await page.waitForLoadState('networkidle');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const value = (name: string) => metrics.find(metric => metric.name === name)?.value ?? NaN;
  return { label, heapMb: Math.round(value('JSHeapUsedSize') / 1024 / 102.4) / 10, nodes: value('Nodes'), listeners: value('JSEventListeners') };
}

async function manualSession(page: Page, taskId: string, turns: number): Promise<string> {
  const headers = { origin: ORIGIN };
  const created = await page.request.post('/api/sessions', { headers, data: { taskId, provider: 'manual', templateId: 'investigate', prompt: 'Investigate the change.' } });
  const id = ((await created.json()) as { session: { id: string } }).session.id;
  for (let turn = 0; turn < turns; turn += 1) {
    if (turn > 0) await page.request.post(`/api/sessions/${id}/messages`, { headers, data: { text: `Follow-up ${turn}: narrow the scope.` } });
    await page.request.post(`/api/sessions/${id}/reply`, { headers, data: { reply: `Reply ${turn + 1}: ${'A synthetic finding about the order service. '.repeat(20)}` } });
  }
  return id;
}

test('task workspace memory with one and two sessions', async ({ page }) => {
  await unlock(page);
  const { task: atlas } = await seed(page, 'Memory Atlas', { task: { title: 'Atlas memory task' } });
  const { task: birch } = await seed(page, 'Memory Birch', { task: { title: 'Birch memory task' } });
  const main = await manualSession(page, atlas!.id, 6);
  const other = await manualSession(page, birch!.id, 6);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const samples: Sample[] = [];

  await page.goto(`/tasks/${atlas!.id}?session=${main}`);
  await page.getByRole('button', { name: 'Hide task panel' }).click();
  samples.push(await sample(page, cdp, 'One session (Agent)'));

  await page.goto(`/tasks/${atlas!.id}?session=${main}&beside=${other}`);
  await expect(page.getByRole('region', { name: 'Session beside' })).toBeVisible();
  samples.push(await sample(page, cdp, 'Two sessions side by side (Agent)'));

  const tabs = page.getByRole('tablist', { name: 'Workspace view' });
  for (let round = 0; round < 20; round += 1) {
    for (const name of ['Code', 'Review', 'Agent']) await tabs.getByRole('tab', { name }).click();
  }
  await expect(tabs.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
  samples.push(await sample(page, cdp, 'Two sessions after 60 view switches'));
  await page.getByRole('button', { name: 'Show task panel' }).click();

  console.log('\nBrowser memory (Chromium, live heap after GC, 1920×1080, synthetic data)');
  console.log('| Scenario | JS heap (MB) | DOM nodes | Event listeners |');
  console.log('|---|---:|---:|---:|');
  for (const item of samples) console.log(`| ${item.label} | ${item.heapMb} | ${item.nodes} | ${item.listeners} |`);
});
