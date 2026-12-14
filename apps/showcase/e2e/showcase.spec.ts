import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ROUTES } from './routes';

async function noSidewaysScroll(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const root = document.documentElement;
    const contained = (element: Element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const overflowX = getComputedStyle(parent).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') return true;
      }
      return false;
    };
    const escapees = [...document.querySelectorAll('body *')]
      .filter(element => element.getBoundingClientRect().right > root.clientWidth + 1 && !contained(element))
      .map(element => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 40)}`)
      .slice(0, 5);
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, escapees };
  });
  expect(result.scrollWidth, `${label} scrolls sideways`).toBeLessThanOrEqual(result.clientWidth + 1);
  expect(result.escapees, `${label} has content outside the viewport`).toEqual([]);
}

test('every page loads, fits, has one main and one heading, and links only within the showcase', async ({ page }) => {
  const origin = new URL(page.context().pages()[0]?.url() || 'http://127.0.0.1').origin;
  const offsite: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== new URL(test.info().project.use.baseURL!).origin) offsite.push(url.href);
  });
  for (const path of ROUTES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main'), path).toHaveCount(1);
    await expect(page.locator('h1'), path).toHaveCount(1);
    await expect(page.locator('h1'), path).not.toBeEmpty();
    await noSidewaysScroll(page, path);
    // Links are built from the showcase's own base path, never Axio's.
    await expect(page.locator('a[href^="/engineering"]'), path).toHaveCount(0);
  }
  expect(offsite, `requests left the site (${origin})`).toEqual([]);
});

test('an unknown address is a 404 page, not an error', async ({ page }) => {
  const response = await page.goto('/reference/nothing-here/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: /not found/i })).toBeVisible();
});

test('the reference navigation reaches every section and marks where you are', async ({ page }) => {
  await page.goto('/reference/');
  const nav = page.getByRole('navigation', { name: 'Reference sections' }).filter({ visible: true });
  // Below 1024 px the sections sit behind a button naming the current section. It closes
  // after navigation; open it only when it is closed.
  const menu = page.getByRole('button', { name: /^Reference sections/ });
  const openMenu = async () => {
    if (await menu.isVisible() && (await menu.getAttribute('aria-expanded')) === 'false') await menu.click();
  };
  await openMenu();
  await nav.getByRole('link', { name: 'Evals', exact: true }).click();
  await expect(page).toHaveURL(/\/reference\/evals\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Evals' })).toBeVisible();
  await openMenu();
  await expect(nav.getByRole('link', { name: 'Evals', exact: true })).toHaveAttribute('aria-current', 'page');

  // A configuration entry links within the showcase and opens its own page.
  await page.goto('/reference/config/');
  const entry = page.locator('a[href^="/reference/config/"]:not([href="/reference/config/"])').filter({ visible: true }).first();
  await entry.click();
  await expect(page).toHaveURL(/\/reference\/config\/[^/]+\/[^/]+\/?$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`every page has no detectable accessibility violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of ROUTES) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const summary = results.violations.map(violation => ({
        id: violation.id, impact: violation.impact, nodes: violation.nodes.map(node => node.target.join(' ')).slice(0, 3),
      }));
      expect(summary, `${path} (${scheme})`).toEqual([]);
    }
  });
}
