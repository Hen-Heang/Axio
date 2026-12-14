import { expect, test } from '@playwright/test';
import { ORIGIN, TOKEN, unlock } from './support';

test.describe('access', () => {
  test('every page is locked until the launcher link is opened', async ({ page }) => {
    for (const path of ['/', '/projects', '/tasks', '/projects/anything', '/tasks/anything', '/engineering', '/engineering/config', '/engineering/config/invalid/invalid']) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(403);
      await expect(page.getByText('Open Axio with the link its launcher printed.')).toBeVisible();
    }
  });

  test('a wrong secret does not unlock it', async ({ page }) => {
    const response = await page.goto(`/unlock?token=${'f'.repeat(TOKEN.length)}`);
    expect(response?.status()).toBe(403);
    expect(await page.context().cookies()).toEqual([]);
  });

  test('the launcher link sets a strict, script-proof cookie and leaves the address bar clean', async ({ page }) => {
    await unlock(page);
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
    expect(page.url()).not.toContain('token');
    const [cookie] = await page.context().cookies();
    expect(cookie).toMatchObject({ name: 'ax_workbench', httpOnly: true, sameSite: 'Strict' });
    expect(await page.evaluate(() => document.cookie)).not.toContain('ax_workbench');
  });

  test('a write from another origin is refused even with the cookie', async ({ page }) => {
    await unlock(page);
    const crossSite = await page.request.post('/api/projects', { headers: { origin: 'http://evil.example' }, data: { root: 'C:\\' } });
    expect(crossSite.status()).toBe(403);
    const noOrigin = await page.request.post('/api/projects', { data: { root: 'C:\\' } });
    expect(noOrigin.status()).toBe(403);
    const sameOrigin = await page.request.post('/api/projects', { headers: { origin: ORIGIN }, data: { root: 'relative' } });
    expect(sameOrigin.status(), 'the same request from the page itself reaches validation').toBe(400);
  });
});
