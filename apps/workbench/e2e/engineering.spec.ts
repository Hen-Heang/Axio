import { expect, test } from '@playwright/test';
import { unlock } from './support';

// Every reference view, the reference section it belongs to, and the section's tabs when
// it has more than one page.
const references: { suffix: string; section: string; tabs?: string[] }[] = [
  { suffix: '', section: 'Overview' },
  { suffix: '/architecture', section: 'Architecture', tabs: ['Architecture', 'Workflow'] },
  { suffix: '/workflow', section: 'Architecture', tabs: ['Architecture', 'Workflow'] },
  { suffix: '/agents', section: 'Agents' },
  { suffix: '/skills', section: 'Skills' },
  { suffix: '/profiles', section: 'Profiles' },
  { suffix: '/policies', section: 'Policies & Tools', tabs: ['Policies', 'MCP & tools'] },
  { suffix: '/tools', section: 'Policies & Tools', tabs: ['Policies', 'MCP & tools'] },
  { suffix: '/quality', section: 'Quality', tabs: ['Quality gates', 'Evals', 'Example runs'] },
  { suffix: '/evals', section: 'Quality', tabs: ['Quality gates', 'Evals', 'Example runs'] },
  { suffix: '/runs', section: 'Quality', tabs: ['Quality gates', 'Evals', 'Example runs'] },
  { suffix: '/adoption', section: 'Adoption' },
  { suffix: '/config', section: 'Configuration' },
  { suffix: '/docs', section: 'Docs' },
];

test('the local engineering reference preserves every former console view', async ({ page }) => {
  await unlock(page);
  // The reference has its own section navigation; the sidebar leaves it to Search and Settings → About.
  const nav = page.getByRole('navigation', { name: 'Engineering' });
  for (const { suffix, section, tabs } of references) {
    const path = '/engineering' + suffix;
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    await expect(page.locator('main')).toHaveCount(1);
    await expect(nav.getByRole('link', { name: section, exact: true }), path).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-current="page"]'), path).toHaveCount(1);
    const pages = page.getByRole('navigation', { name: `${section} pages` });
    if (tabs) {
      await expect(pages.getByRole('link'), path).toHaveText(tabs);
      await expect(pages.locator('[aria-current="page"]'), path).toHaveCount(1);
    } else {
      await expect(pages, path).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), path).toBe(true);
  }
});

test('the engineering reference is reached from Search and from Settings, not the sidebar', async ({ page }) => {
  await unlock(page);
  await page.goto('/tasks');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Engineering|Quality/ })).toHaveCount(0);

  // Search: one entry per reference page.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search Axio' }).fill('quality gates');
  await page.getByRole('option', { name: /Quality: Quality gates/ }).click();
  await expect(page).toHaveURL(/\/engineering\/quality$/);
  await page.getByRole('navigation', { name: 'Quality pages' }).getByRole('link', { name: 'Evals' }).click();
  await expect(page).toHaveURL(/\/engineering\/evals$/);
  const sections = page.getByRole('navigation', { name: 'Engineering' });
  await expect(sections.getByRole('link', { name: 'Quality', exact: true })).toHaveAttribute('aria-current', 'page');
  await sections.getByRole('link', { name: 'Agents', exact: true }).click();
  await expect(page).toHaveURL(/\/engineering\/agents$/);

  // Settings → About opens it too, and closes Settings on the way.
  await page.goto('/tasks');
  await page.locator('body').press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('tab', { name: 'About' }).click();
  await dialog.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/engineering$/);
  await expect(dialog).toBeHidden();
});

test('adoption lives at /engineering/adoption, not under a second "projects" address', async ({ page }) => {
  await unlock(page);
  expect((await page.goto('/engineering/projects'))?.status()).toBe(404);
});

test('configuration details stay inside the protected engineering namespace', async ({ page }) => {
  await unlock(page);
  await page.goto('/engineering/config');
  const entry = page.locator('a[href^="/engineering/config/"]').first();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/engineering\/config\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const missing = await page.goto('/engineering/config/invalid/invalid');
  expect(missing?.status()).toBe(404);
});

test('a definition list expands with the keyboard alone', async ({ page }) => {
  await unlock(page);
  await page.goto('/engineering/agents');
  const summary = page.locator('details summary').first();
  await summary.focus();
  expect(await summary.evaluate(el => getComputedStyle(el).boxShadow), 'the focused summary shows a ring').not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('details').first()).toHaveAttribute('open', '');
});

test('the adoption simulator shows its only stack without a picker', async ({ page }) => {
  await unlock(page);
  await page.goto('/engineering/adoption');
  // One stack profile is simulated, and a choice of one is not offered as a choice.
  await expect(page.getByRole('group', { name: 'Choose a stack' })).toHaveCount(0);
  await expect(page.locator('section[aria-labelledby="simulator"] code', { hasText: 'nextjs-react' })).toBeVisible();
});
