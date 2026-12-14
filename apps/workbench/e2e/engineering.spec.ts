import { expect, test } from '@playwright/test';
import { unlock } from './support';

// Every reference view, the sidebar section it belongs to, and the section's tabs when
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
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const { suffix, section, tabs } of references) {
    const path = '/engineering' + suffix;
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Engineering' }), path).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: section, exact: true }), path).toHaveAttribute('aria-current', 'page');
    // The rail's single Engineering icon is current too, but hidden while the sidebar is expanded.
    await expect(nav.locator('[aria-current="page"]:visible'), path).toHaveCount(1);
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

test('the engineering group starts closed in the workspace, opens on request and on its own pages', async ({ page }) => {
  await unlock(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const group = page.getByRole('button', { name: 'Engineering' });
  await page.goto('/tasks');
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'Quality', exact: true })).toBeHidden();

  await group.click();
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  await nav.getByRole('link', { name: 'Quality', exact: true }).click();
  await expect(page).toHaveURL(/\/engineering\/quality$/);
  await page.getByRole('navigation', { name: 'Quality pages' }).getByRole('link', { name: 'Evals' }).click();
  await expect(page).toHaveURL(/\/engineering\/evals$/);
  await expect(nav.getByRole('link', { name: 'Quality', exact: true })).toHaveAttribute('aria-current', 'page');

  // The group can be closed while reading, and the choice holds when leaving.
  await group.click();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await nav.getByRole('link', { name: 'Tasks' }).click();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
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
