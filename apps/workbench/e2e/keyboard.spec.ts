import { expect, test, type Locator, type Page } from '@playwright/test';
import { freshRepo, lifecycleState, seed, unlock } from './support';

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

// count() does not wait, unlike evaluate(), which would block until the element exists.
// The register form starts open when no project is registered, so its "Register project"
// toggle may be absent, and the path field is absent while the form is closed.
async function isFocused(locator: Locator): Promise<boolean> {
  if ((await locator.count()) === 0) return false;
  return locator.evaluate(el => el === document.activeElement).catch(() => false);
}

async function tabUntil(page: Page, done: () => Promise<boolean>, onEach?: () => Promise<void>) {
  for (let i = 0; i < 60 && !(await done()); i += 1) {
    await onEach?.();
    await page.keyboard.press('Tab');
  }
}

test('the first Tab offers a skip link that moves focus to the page', async ({ page }) => {
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test('a project can be added with the keyboard alone, with focus always visible', async ({ page }) => {
  const root = await freshRepo('keyboard');
  await page.goto('/projects');
  const path = page.getByLabel('Repository path');
  const toggle = page.getByRole('button', { name: 'Register project' });
  // Skip the sidebar, whose project list grows with every test that registers one.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  // Tab forward; if the register form is still closed when its button is reached, open it.
  await tabUntil(
    page,
    () => isFocused(path),
    async () => {
      if (await isFocused(toggle)) await page.keyboard.press('Enter');
    },
  );
  await expect(path).toBeFocused();
  const ring = await path.evaluate(el => getComputedStyle(el).boxShadow);
  expect(ring, 'the focused field shows a ring').not.toBe('none');

  await page.keyboard.type(root);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Name (optional)')).toBeFocused();
  await page.keyboard.type('Keyboard service');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main').getByRole('link', { name: /Keyboard service/ })).toBeVisible();
});

test('a task can be opened, advanced and edited with the keyboard alone', async ({ page }) => {
  const { project } = await seed(page, 'Keys service', { task: { title: 'Keyboard task', checks: ['First'] } });
  await page.goto(`/projects/${project.id}`);
  // The sidebar's project tree lists the task too; this test is about the page.
  const link = page.getByRole('main').getByRole('link', { name: /Keyboard task/ });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Keyboard task', level: 1 })).toBeVisible();

  const next = page.getByRole('button', { name: 'Move to Load context' });
  await next.focus();
  expect(await next.evaluate(el => getComputedStyle(el).boxShadow), 'the focused button shows a ring').not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(lifecycleState(page)).toHaveText('Load context');

  await page.getByRole('button', { name: 'Edit task' }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Phase').focus();
  // Type-to-select, not ArrowDown: on macOS ArrowDown opens a native select's popup
  // instead of changing its value, while typing an option's name selects it everywhere.
  await page.keyboard.type('Investigate');
  await expect(page.getByLabel('Phase')).toHaveValue('investigate');
  await page.getByRole('button', { name: 'Save changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /^Saved / })).toBeVisible();
  await page.reload();
  await expect(lifecycleState(page)).toHaveText('Investigate');
});
