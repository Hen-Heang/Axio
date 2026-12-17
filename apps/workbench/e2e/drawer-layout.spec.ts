import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * The task page fills the window and never grows it: opening the task details (a
 * column from 1280 px, an overlay below) scrolls inside the details, and the composer
 * stays inside the viewport. Run at every supported width. Synthetic data only.
 */

async function measure(page: Page) {
  return page.evaluate(() => {
    const send = [...document.querySelectorAll('button')].find(button => /^(Add to the conversation|Send|Start manual session)$/.test((button.getAttribute('aria-label') ?? button.textContent ?? '').trim()) && button.offsetParent !== null);
    return {
      viewport: window.innerHeight,
      document: document.documentElement.scrollHeight,
      composerBottom: send ? Math.round(send.getBoundingClientRect().bottom) : null,
    };
  });
}

async function expectFits(page: Page, label: string) {
  const size = await measure(page);
  expect(size.composerBottom, `${label}: the composer is shown`).not.toBeNull();
  expect(size.document, `${label}: the document is no taller than the window`).toBeLessThanOrEqual(size.viewport);
  expect(size.composerBottom!, `${label}: the composer ends inside the window`).toBeLessThanOrEqual(size.viewport);
}

test('opening the task details never makes the page taller than the window', async ({ page }) => {
  await unlock(page);
  // A long requirement and many checks, so the details are much taller than the window.
  const long = Array.from({ length: 40 }, (_, index) => `Demo requirement line ${index + 1}: keep the invoice state rules intact.`).join('\n');
  const { task } = await seed(page, 'Drawer layout demo', {
    task: { title: 'Demo drawer layout task', checks: Array.from({ length: 12 }, (_, index) => `Demo check ${index + 1}`) },
  });
  const headers = { origin: ORIGIN };
  expect((await page.request.patch(`/api/tasks/${task!.id}`, { headers, data: { description: long } })).status()).toBe(200);
  // A session with a reply, so the conversation composer is the one measured.
  const created = await page.request.post('/api/sessions', { headers, data: { taskId: task!.id, provider: 'manual', templateId: 'investigate', prompt: 'Read the demo module.' } });
  expect(created.status(), await created.text()).toBe(201);
  const { session } = (await created.json()) as { session: { id: string } };
  expect((await page.request.post(`/api/sessions/${session.id}/reply`, { headers, data: { reply: 'Demo reply.' } })).status()).toBe(202);

  await page.goto(`/tasks/${task!.id}?session=${session.id}`);
  const details = page.getByRole('complementary', { name: 'Task details' });
  if (await details.isVisible()) await page.getByRole('button', { name: 'Hide task details' }).click();
  await expect(details).toBeHidden();
  await expectFits(page, 'details closed');

  await page.getByRole('button', { name: 'Show task details' }).click();
  await expect(details).toBeVisible();
  await expect(details.getByRole('region', { name: 'Requirement' })).toBeVisible();
  await expectFits(page, 'details open');

  // The details scroll on their own: their panel is taller than it is shown.
  const panel = details.getByRole('tabpanel');
  expect(await panel.evaluate(element => element.scrollHeight > element.clientHeight), 'the details scroll inside').toBe(true);

  // Every details tab, and a reload with the details open, keep the same bounds.
  for (const name of ['Review', 'Context', 'Overview']) {
    await details.getByRole('tab', { name, exact: true }).click();
    await expectFits(page, `details open, ${name}`);
  }
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    await page.reload();
    await expect(details).toBeVisible();
    await expectFits(page, 'details open after a reload');
  }
});
