import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, openSettingsDialog, seed, unlock } from './support';

/*
 * The main screens at every window size the person uses: the page never scrolls
 * sideways or grows taller than the window where it is meant to fill it, and the
 * composer stays on screen. Synthetic data only (a Personal project and the Work Demo
 * source); no WE-ADP server is contacted. With AXIO_SHOTS set, each screen is saved.
 */
const SHOTS = process.env['AXIO_SHOTS'];
const SIZES = [[1920, 1080], [1920, 855], [1440, 900], [1366, 768], [1280, 800], [1170, 900], [1024, 768], [958, 800]] as const;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function bounds(page: Page) {
  return page.evaluate(() => {
    const send = [...document.querySelectorAll('button')].find(button => /^(Add to the conversation|Send|Start manual session)$/.test((button.getAttribute('aria-label') ?? button.textContent ?? '').trim()) && button.offsetParent !== null);
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      taller: document.documentElement.scrollHeight - window.innerHeight,
      composerBottom: send ? Math.round(send.getBoundingClientRect().bottom) : null,
      height: window.innerHeight,
      // Which elements reach below the window, when the page is taller than it.
      below: document.documentElement.scrollHeight > window.innerHeight
        ? [...document.querySelectorAll('body *')].filter(element => {
            if (element.getBoundingClientRect().bottom <= window.innerHeight + 1 || getComputedStyle(element).position === 'fixed') return false;
            // The outermost element that reaches below: its parent ends inside the window.
            const parent = element.parentElement;
            return !parent || parent === document.body || parent.getBoundingClientRect().bottom <= window.innerHeight + 1;
          }).slice(0, 3).map(element => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 60)}`)
        : [],
    };
  });
}

test('main screens fit every supported window', async ({ page }) => {
  test.setTimeout(300_000);
  await unlock(page);
  const headers = { origin: ORIGIN };

  // Personal: a task with a manual session that has a reply, so the conversation composer shows.
  const { task, project } = await seed(page, 'Billing web', { task: { title: 'Fix invoice rounding for partial refunds', checks: ['Rounding matches the ledger', 'Refund total never exceeds the charge'] } });
  const created = await page.request.post('/api/sessions', { headers, data: { taskId: task!.id, provider: 'manual', templateId: 'investigate', prompt: 'Read the refund module.' } });
  expect(created.status(), await created.text()).toBe(201);
  const { session } = (await created.json()) as { session: { id: string } };
  expect((await page.request.post(`/api/sessions/${session.id}/reply`, { headers, data: { reply: 'The refund total is rounded per line, then summed.\n\n```java\nBigDecimal total = lines.stream().map(Line::amount).reduce(BigDecimal.ZERO, BigDecimal::add);\n```' } })).status()).toBe(202);

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.goto(`/tasks/${task!.id}?session=${session.id}`);
    await expect(page.getByRole('heading', { name: 'Fix invoice rounding for partial refunds' }).first()).toBeVisible();
    const size = await bounds(page);
    expect.soft(size.sideways, `task ${width}x${height}: no sideways scroll`).toBeLessThanOrEqual(1);
    expect.soft(size.taller, `task ${width}x${height}: no taller than the window (${size.below.join(' | ')})`).toBeLessThanOrEqual(0);
    expect.soft(size.composerBottom, `task ${width}x${height}: composer shown`).not.toBeNull();
    if (size.composerBottom !== null) expect.soft(size.composerBottom, `task ${width}x${height}: composer inside the window`).toBeLessThanOrEqual(size.height);
    await shot(page, `task-${width}x${height}`);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  // No .ax/project.yaml: Verify suggests the project's own commands instead of only "Unavailable".
  await writeFile(join(project.root, 'package.json'), JSON.stringify({ name: 'billing-web-demo', scripts: { test: 'node --test' } }));
  await page.goto(`/tasks/${task!.id}?view=verify`);
  const fallback = page.getByTestId('checks-fallback');
  // Detected checks run from Verify itself; the missing declaration is only a diagnostic.
  await expect(fallback.getByTestId('verify-checks')).toContainText('Project checks detected');
  await expect(fallback.getByTestId('verify-checks')).toContainText('npm run test');
  await expect(fallback).toContainText('counts for a criterion only when you attach it as evidence');
  await expect(fallback.getByTestId('checks-diagnostics')).toBeVisible();
  await shot(page, 'verify-fallback-1440x900');

  await page.goto('/');
  await shot(page, 'personal-home-1440x900');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await shot(page, 'command-palette-1440x900');
  await page.keyboard.press('Escape');

  const settings = await openSettingsDialog(page, 'General');
  await shot(page, 'settings-1440x900');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  // Work: the Demo source only.
  await page.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Work' }).click();
  await expect(page.getByRole('heading', { name: 'My TRDs' })).toBeVisible();
  const connections = await openSettingsDialog(page, 'Connections');
  await connections.getByLabel('Source').selectOption('demo');
  await expect(connections.getByText(/Demo data\. Not connected to WE-ADP\./)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/');
  await page.getByRole('button', { name: 'Refresh TRDs' }).click();
  const table = page.getByRole('table', { name: 'Assigned TRDs' });
  await expect(table.getByRole('row').nth(1)).toBeVisible();

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(table.getByRole('row').nth(1)).toBeVisible();
    const size = await bounds(page);
    expect.soft(size.sideways, `My TRDs ${width}x${height}: no sideways scroll`).toBeLessThanOrEqual(1);
    if (width === 1920 && height === 1080 || width === 1440 || width === 1024) await shot(page, `my-trds-${width}x${height}`);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  // Opening the TRD loads it; the quick look then shows its requirement and criteria.
  await table.getByRole('link', { name: 'DEMO-000000-001' }).click();
  await expect(page.getByRole('region', { name: 'Acceptance criteria' }).first()).toBeVisible();
  await page.goto('/');
  // Space on a focused title previews the TRD; Escape closes it and focus returns.
  const firstTitle = table.getByRole('row').filter({ hasText: 'DEMO-000000-001' }).locator('a[data-trd-title]');
  await firstTitle.focus();
  await page.keyboard.press('Space');
  const preview = page.getByTestId('trd-preview');
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('region', { name: 'Acceptance criteria' })).toBeVisible();
  await shot(page, 'trd-preview-1440x900');
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await expect(firstTitle).toBeFocused();

  // The search is kept when coming back to My TRDs.
  await page.getByRole('searchbox', { name: 'Search TRDs' }).fill('DEMO-000000-003');
  await page.goto('/sessions');
  await page.goto('/');
  await expect(page.getByRole('searchbox', { name: 'Search TRDs' })).toHaveValue('DEMO-000000-003');
  await page.getByRole('searchbox', { name: 'Search TRDs' }).fill('');

  // The palette finds TRDs by ID in Work mode and offers the switch to Personal.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('DEMO-000000-002');
  await expect(page.getByRole('option', { name: /DEMO-000000-002/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  await table.getByRole('link', { name: 'DEMO-000000-001' }).click();
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
  await shot(page, 'trd-overview-1440x900');
  await page.getByRole('tab', { name: /Verify/ }).click();
  await shot(page, 'trd-verify-1440x900');
  expect.soft((await bounds(page)).sideways, 'TRD page: no sideways scroll').toBeLessThanOrEqual(1);
});
