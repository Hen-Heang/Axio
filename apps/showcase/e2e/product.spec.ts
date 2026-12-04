import { expect, test, type Page } from '@playwright/test';
import { ROUTES } from './routes';

/*
 * The product pages: navigation, the demo, copying commands, the theme, metadata and
 * links. Everything runs against the exported files, as a visitor would see them.
 */
const SITE = 'https://ax-engineering-harness.henheang.site';

async function openMenuIfNarrow(page: Page) {
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible() && (await menu.getAttribute('aria-expanded')) === 'false') await menu.click();
}

function siteNav(page: Page) {
  return page.getByRole('navigation', { name: /^Site( menu)?$/ }).filter({ visible: true });
}

test('the site navigation reaches every product page and marks the current one', async ({ page }) => {
  await page.goto('/');
  for (const [label, path, heading] of [
    ['Features', '/features/', 'What Axio does, and where it stops'],
    ['Demo', '/demo/', 'Walk through one task'],
    ['Get started', '/getting-started/', 'Getting Started with AX Harness'],
    ['Roadmap', '/roadmap/', 'What exists, what is experimental, what is planned'],
    ['Reference', '/reference/', 'AX Engineering Harness'],
  ] as const) {
    await openMenuIfNarrow(page);
    await siteNav(page).getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    // The menu closes after choosing a page.
    await expect(page.getByRole('navigation', { name: 'Site menu' })).toBeHidden();
    await openMenuIfNarrow(page);
    await expect(siteNav(page).getByRole('link', { name: label, exact: true })).toHaveAttribute('aria-current', 'page');
    await page.goto('/');
  }
});

test('the home page actions lead to getting started, the demo and the repository', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('From requirements to reliable software.');
  await expect(page.getByRole('main').getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '/getting-started/');
  await expect(page.getByRole('main').getByRole('link', { name: 'Explore demo' })).toHaveAttribute('href', '/demo/');
  await expect(page.getByRole('main').getByRole('link', { name: 'View on GitHub' })).toHaveAttribute('href', 'https://github.com/Hen-Heang/ax-engineering-harness');
});

test('docs navigation, anchors and code blocks work across layouts', async ({ page }) => {
  await page.goto('/getting-started/');
  await page.getByRole('link', { name: 'Run your first Git workflow' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Daily Git workflow with AX Harness');

  const menu = page.locator('summary', { hasText: 'Documentation menu' });
  const docs = page.getByRole('navigation', { name: 'Documentation' });
  if (await menu.isVisible()) {
    await expect(docs).toBeHidden();
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(docs).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(docs).toBeHidden();
    await menu.click();
  }
  await expect(docs.getByRole('link', { name: 'Daily Git workflow' })).toHaveAttribute('aria-current', 'page');
  await docs.getByRole('link', { name: 'Spring Boot and MyBatis' }).click();
  await expect(page).toHaveURL(/#spring-example$/);
  await expect(page.locator('#spring-example h2')).toBeInViewport();

  const outline = page.getByRole('navigation', { name: 'On this page' });
  if (await outline.isVisible()) {
    await outline.getByRole('link', { name: 'Verify the behavior' }).click();
    await expect(page).toHaveURL(/#verify$/);
  }

  const terminal = page.getByRole('region', { name: 'Create the disposable transaction repository' });
  await terminal.focus();
  await expect(terminal).toBeFocused();
  expect(await terminal.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
  await terminal.press('End');
  await expect(terminal).toBeFocused();
  await docs.getByRole('link', { name: 'CLI commands' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('CLI commands');
});

test('the previous and next links walk the docs guides in sidebar order', async ({ page }) => {
  const order = [
    ['/getting-started/', 'Getting Started with AX Harness'],
    ['/getting-started/adopt/', 'Adopt an existing project'],
    ['/getting-started/foundations/', 'Engineering foundations'],
    ['/getting-started/follow-request/', 'Follow one request'],
    ['/getting-started/debugging/', 'Debug systematically'],
    ['/getting-started/codebase/', 'Learn a new codebase'],
    ['/getting-started/work-prompts/', 'Prompt library for work'],
    ['/getting-started/daily-git/', 'Daily Git workflow with AX Harness'],
    ['/getting-started/own-decisions/', 'Keep the decisions'],
    ['/getting-started/task-brief/', 'Write a task brief'],
    ['/getting-started/review/', 'Review an AI change'],
    ['/getting-started/trace-feature/', 'Trace a feature before changing it'],
    ['/getting-started/commands/', 'CLI commands'],
  ] as const;
  await page.goto(order[0][0]);
  const pager = page.getByRole('navigation', { name: 'Previous and next pages' });
  await expect(pager.getByText('Previous')).toHaveCount(0);
  for (const [path, heading] of order.slice(1)) {
    await pager.getByRole('link', { name: /^Next/ }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
  }
  await expect(pager.getByText('Next')).toHaveCount(0);
  await pager.getByRole('link', { name: /^Previous/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trace a feature before changing it');
});

test('the product preview tabs switch screenshots by mouse and keyboard', async ({ page }) => {
  await page.goto('/');
  const tabs = page.getByRole('tablist', { name: 'Axio screens' });
  await expect(tabs.getByRole('tab')).toHaveCount(6);
  await tabs.getByRole('tab', { name: 'Prompt Library' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Prompt Library' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'AI conversation' })).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'AI conversation' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('tabpanel', { name: 'Engineering reference' })).toBeVisible();
  // Every screenshot the page references exists.
  for (const src of await page.locator('img[src^="/screens/"]').evaluateAll(images => images.map(image => image.getAttribute('src')!))) {
    expect((await page.request.get(src)).status(), src).toBe(200);
  }
});

test('screenshots enlarge with keyboard access and close on Escape', async ({ page }) => {
  await page.goto('/features/');
  const enlarge = page.getByRole('button', { name: /Enlarge screenshot:/ }).first();
  await enlarge.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(dialog.getByText(/Synthetic task data/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(enlarge).toBeFocused();
});

test('the demo walks through every step, changes with the template, and resets', async ({ page }) => {
  await page.goto('/demo/');
  await expect(page.getByText('Interactive demonstration — synthetic data.')).toBeVisible();
  const heading = page.locator('#demo-step-title');
  await expect(heading).toHaveText('Select the project');
  await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled();

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(heading).toHaveText('Read the task');
  await expect(heading).toBeFocused();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('radio', { name: /Debug/ }).check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Prompt preview' })).toContainText('Follow the "Debug" procedure');
  await expect(page.getByRole('region', { name: 'Prompt preview' })).toContainText('Task: Improve API request validation');

  // Jump straight to a step from the list.
  await page.getByRole('navigation', { name: 'Demo steps' }).getByRole('button', { name: 'Choose acceptance checks' }).click();
  await expect(heading).toHaveText('Choose acceptance checks');
  await page.getByRole('checkbox', { name: 'A request with quantity 0 is rejected with HTTP 400' }).check();
  await page.getByRole('button', { name: 'Add selected to task' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'added' })).toHaveText('1 added to the task, each unrun.');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(heading).toHaveText('Decide the next step');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  await expect(page.getByText(/and 2 acceptance checks/)).toBeVisible();

  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(heading).toHaveText('Select the project');
  await page.getByRole('navigation', { name: 'Demo steps' }).getByRole('button', { name: 'Preview the prompt' }).click();
  await expect(page.getByRole('region', { name: 'Prompt preview' })).toContainText('Follow the "Investigate" procedure');
  await page.getByRole('navigation', { name: 'Demo steps' }).getByRole('button', { name: 'Read the task' }).click();
  await expect(page.getByText('A request with quantity 0 is rejected with HTTP 400')).toHaveCount(0);
});

test('copy buttons put the exact commands on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/getting-started/');
  await page.getByRole('button', { name: 'Copy: Commands to install and start Axio' }).click();
  await expect(page.getByRole('button', { name: 'Copy: Commands to install and start Axio' })).toContainText('Copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replace(/\r\n/g, '\n')).toBe('git clone https://github.com/Hen-Heang/ax-engineering-harness.git\ncd ax-engineering-harness\nnpm ci\nnpm run axio');
});

test('the theme follows the system until chosen, persists, and applies before first paint', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveClass(/dark/);
  const theme = page.getByRole('group', { name: 'Theme' }).filter({ visible: true });
  if (!(await theme.count())) await openMenuIfNarrow(page);
  await page.getByRole('group', { name: 'Theme' }).filter({ visible: true }).getByRole('button', { name: 'Light' }).click();
  await expect(html).not.toHaveClass(/dark/);

  // After a reload, the stored choice is in place before any script of the app runs.
  await page.reload({ waitUntil: 'commit' });
  await page.waitForSelector('body', { state: 'attached' });
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false);
  await page.waitForLoadState('networkidle');
  await expect(html).not.toHaveClass(/dark/);

  if (!(await page.getByRole('group', { name: 'Theme' }).filter({ visible: true }).count())) await openMenuIfNarrow(page);
  const group = page.getByRole('group', { name: 'Theme' }).filter({ visible: true });
  await expect(group.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
  await group.getByRole('button', { name: 'System' }).click();
  await expect(html).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).not.toHaveClass(/dark/);
});

test('a saved Dark choice can return to System and follow a light operating-system theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('axweft-showcase-theme', 'dark'));
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveClass(/dark/);

  const group = page.getByRole('group', { name: 'Theme' }).filter({ visible: true });
  if (!(await group.count())) await openMenuIfNarrow(page);
  const visibleGroup = page.getByRole('group', { name: 'Theme' }).filter({ visible: true });
  await visibleGroup.getByRole('button', { name: 'System' }).click();
  await expect(visibleGroup.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).not.toHaveClass(/dark/);
});

test('theme controls remain usable when browser storage is unavailable', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('Storage unavailable', 'SecurityError'); },
    });
  });
  await page.goto('/');
  const html = page.locator('html');
  const group = page.getByRole('group', { name: 'Theme' }).filter({ visible: true });
  if (!(await group.count())) await openMenuIfNarrow(page);
  const visibleGroup = page.getByRole('group', { name: 'Theme' }).filter({ visible: true });
  await visibleGroup.getByRole('button', { name: 'Dark' }).click();
  await expect(html).toHaveClass(/dark/);
  await visibleGroup.getByRole('button', { name: 'System' }).click();
  await expect(html).not.toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveClass(/dark/);
});

test('every page has its own title, a description and a canonical address on the production domain', async ({ page }) => {
  const titles = new Set<string>();
  for (const path of ROUTES) {
    await page.goto(path);
    const title = await page.title();
    expect(titles.has(title), `${path} repeats the title "${title}"`).toBe(false);
    titles.add(title);
    expect(await page.locator('meta[name="description"]').getAttribute('content'), path).toBeTruthy();
    expect(await page.locator('link[rel="canonical"]').getAttribute('href'), path).toBe(`${SITE}${path}`);
    expect(await page.locator('meta[property="og:image"]').getAttribute('content'), path).toBe(`${SITE}/og.png`);
  }
  expect((await page.request.get('/og.png')).status()).toBe(200);
  expect((await page.request.get('/icon.svg')).status()).toBe(200);
  const robots = await (await page.request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  for (const path of ROUTES) expect(sitemap, path).toContain(`<loc>${SITE}${path}</loc>`);
});

test('every internal link and in-page anchor resolves', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'links are the same at every width');
  const checked = new Map<string, number>();
  for (const path of ROUTES) {
    await page.goto(path);
    const hrefs = await page.locator('a[href]').evaluateAll(links => links.map(link => link.getAttribute('href')!));
    for (const href of hrefs) {
      if (href.startsWith('#')) {
        expect(await page.locator(`[id="${href.slice(1)}"]`).count(), `${path} → ${href}`).toBe(1);
        continue;
      }
      if (!href.startsWith('/')) continue;
      const [target, hash] = href.split('#') as [string, string | undefined];
      if (!checked.has(target)) checked.set(target, (await page.request.get(target)).status());
      expect(checked.get(target), `${path} → ${href}`).toBe(200);
      if (hash) {
        const html = await (await page.request.get(target)).text();
        expect(html, `${path} → ${href}`).toContain(`id="${hash}"`);
      }
    }
  }
});

test('nothing private is published', async ({ page }) => {
  for (const path of ['/api/', '/engineering/', '/.env', '/.env.local', '/.git/', '/.git/config', '/.vercel/project.json', '/features/missing/']) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
});
