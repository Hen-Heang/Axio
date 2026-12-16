import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from '../e2e/support';

/*
 * The Terminal workspace in the browser (`npm run measure:memory`): time to open the
 * page, time to start a shell, session-switching latency, refresh recovery with four
 * terminals, page memory with 1, 2 and 4 terminals and after a flood of output, and
 * after repeatedly opening and closing terminals. The shell is the test fake, so the
 * times are Axio's own (page, stream, xterm.js), not a real shell's start-up;
 * `npm run measure:shells` measures real shells. Times are wall-clock in this browser
 * on this machine, the median of several runs where it says so.
 *
 * Set AX_WORKBENCH_SCREENSHOTS to a folder to also save screenshots there.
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

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(sorted.length / 2)]!);
};

async function shot(page: Page, name: string) {
  const folder = process.env['AX_WORKBENCH_SCREENSHOTS'];
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: join(folder, `${name}.png`) });
}

async function startShell(page: Page) {
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('region', { name: 'Kinds of session' }).getByRole('button', { name: /System shell/ }).click();
}

test('terminal workspace timing and memory', async ({ page }) => {
  test.setTimeout(240_000);
  await unlock(page);
  const { task } = await seed(page, 'Measure Workspace', { task: { title: 'Workspace measurement task' } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const samples: Sample[] = [];
  const times: [string, string][] = [];
  const screens = page.locator('[data-session] [data-terminal]');
  const rows = page.getByRole('list', { name: 'Sessions', exact: true }).getByRole('listitem');

  // Opening the page, with no terminal (median of 5 loads).
  const loads: number[] = [];
  for (let run = 0; run < 5; run += 1) {
    const started = Date.now();
    await page.goto(`/terminals?task=${task!.id}`);
    await expect(page.getByRole('button', { name: 'New session', exact: true })).toBeVisible();
    loads.push(Date.now() - started);
  }
  times.push(['Open the workspace, no terminal (median of 5)', `${median(loads)} ms`]);
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Single' }).click();
  samples.push(await sample(page, cdp, 'Workspace, no terminal'));
  await shot(page, '01-empty');

  // Starting shells: click to first output on screen.
  const starts: number[] = [];
  for (let count = 1; count <= 4; count += 1) {
    const started = Date.now();
    await startShell(page);
    await expect(rows).toHaveCount(count);
    await expect(screens.nth(count - 1)).toContainText('FAKE-SHELL');
    starts.push(Date.now() - started);
    if (count === 1) samples.push(await sample(page, cdp, '1 terminal'));
    if (count === 2) samples.push(await sample(page, cdp, '2 terminals'));
  }
  times.push(['Start a shell: click to first output (median of 4, test shell)', `${median(starts)} ms`]);
  samples.push(await sample(page, cdp, '4 terminals, single layout'));
  await shot(page, '02-single');

  // Switching sessions with Alt+1–4 in the single layout: key press to the chosen screen focused and visible.
  const switches: number[] = [];
  for (let round = 0; round < 5; round += 1) {
    for (let index = 0; index < 4; index += 1) {
      const target = screens.nth(index);
      const started = await page.evaluate(() => performance.now());
      await page.keyboard.press(`Alt+${index + 1}`);
      const ended = await page.evaluate(async position => {
        const host = document.querySelectorAll<HTMLElement>('[data-session] [data-terminal]')[position]!;
        const textarea = host.querySelector('textarea');
        while (!(document.activeElement === textarea && host.offsetParent !== null)) await new Promise(resolve => requestAnimationFrame(resolve));
        return performance.now();
      }, index);
      await expect(target).toBeVisible();
      switches.push(ended - started);
    }
  }
  times.push(['Switch session with Alt+1–4, single layout (median of 20)', `${median(switches)} ms`]);

  for (const [layout, name] of [['Side by side', '03-columns'], ['Main and side', '04-main'], ['Grid', '05-grid']] as const) {
    await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: layout }).click();
    await page.waitForTimeout(300);
    await shot(page, name);
  }
  samples.push(await sample(page, cdp, '4 terminals, grid'));

  // Refresh recovery: reload until all four screens show what they printed.
  for (let index = 0; index < 4; index += 1) {
    await screens.nth(index).click();
    await page.keyboard.type(`marker-${index}`);
    await page.keyboard.press('Enter');
    await expect(screens.nth(index)).toContainText(`fake-shell echo: marker-${index}`);
  }
  const recoveries: number[] = [];
  for (let run = 0; run < 3; run += 1) {
    const started = Date.now();
    await page.reload();
    for (let index = 0; index < 4; index += 1) await expect(screens.nth(index)).toContainText(`fake-shell echo: marker-${index}`);
    recoveries.push(Date.now() - started);
  }
  times.push(['Refresh with 4 terminals until all are redrawn (median of 3)', `${median(recoveries)} ms`]);

  // Large output: 40,000 lines in each terminal.
  for (let index = 0; index < 4; index += 1) {
    await screens.nth(index).click();
    await page.keyboard.type('flood');
    await page.keyboard.press('Enter');
    await expect(screens.nth(index)).toContainText('flood line 39999', { timeout: 60_000 });
  }
  samples.push(await sample(page, cdp, '4 terminals, each printed 40,000 lines'));
  const floodReload = Date.now();
  await page.reload();
  for (let index = 0; index < 4; index += 1) await expect(screens.nth(index)).toContainText('flood line 39999', { timeout: 60_000 });
  times.push(['Refresh with 4 full terminals (512 KB kept each) until redrawn', `${Date.now() - floodReload} ms`]);

  // Close all, then open and close one terminal ten times.
  for (let count = 4; count >= 1; count -= 1) {
    await page.getByRole('list', { name: 'Sessions', exact: true }).getByRole('button', { name: /^Close / }).first().click();
    await expect(rows).toHaveCount(count - 1);
  }
  samples.push(await sample(page, cdp, 'After closing all'));
  for (let cycle = 0; cycle < 10; cycle += 1) {
    await startShell(page);
    await expect(screens.first()).toContainText('FAKE-SHELL');
    await page.getByRole('list', { name: 'Sessions', exact: true }).getByRole('button', { name: /^Close / }).first().click();
    await expect(rows).toHaveCount(0);
  }
  samples.push(await sample(page, cdp, 'After 10 more open/close cycles'));
  const left = await page.request.get(`${ORIGIN}/api/terminals?taskId=${task!.id}`);
  times.push(['Terminals left on the server after closing', String(((await left.json()) as { terminals: unknown[] }).terminals.length)]);

  console.log('\nTerminal workspace timing (Chromium, 1920×1080, test shell)');
  console.log('| Measure | Result |');
  console.log('|---|---:|');
  for (const [label, value] of times) console.log(`| ${label} | ${value} |`);
  console.log('\nTerminal workspace memory in the browser (live heap after GC)');
  console.log('| Scenario | JS heap (MB) | DOM nodes | Event listeners |');
  console.log('|---|---:|---:|---:|');
  for (const item of samples) console.log(`| ${item.label} | ${item.heapMb} | ${item.nodes} | ${item.listeners} |`);
});
