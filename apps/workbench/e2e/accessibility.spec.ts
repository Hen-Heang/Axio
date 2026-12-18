import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ENGINEERING_ROUTES } from './engineering-routes';
import { openAddProject, seed, taskDetails, unlock } from './support';

/**
 * Automated accessibility checks on every screen, in both colour schemes, at every
 * width, including the states a person reaches by acting: an open editor, an error,
 * the navigation sheet. axe finds a real subset of problems, not all of them: passing
 * means no automatically detectable WCAG 2.2 A/AA violation, not that the workbench is
 * fully accessible.
 */
async function violations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map(violation => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.map(node => node.target.join(' ')).slice(0, 3),
  }));
}

for (const scheme of ['light', 'dark'] as const) {
  test(`every screen has no detectable violations (${scheme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme });
    await unlock(page);
    const { project, task } = await seed(page, `A11y ${scheme} ${info.project.name}`, {
      task: { title: 'Accessible task', checks: ['First check'] },
    });

    // The task page comes last: the editor check below continues on it.
    for (const path of ['/', '/tasks', '/projects', '/running', '/sessions', '/prompts', '/settings', `/projects/${project.id}`, `/tasks/${task!.id}`]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await violations(page), `${path} (${scheme})`).toEqual([]);
    }

    // The editor is part of the task screen, in the details (an overlay below 1280 px).
    await taskDetails(page, 'Overview');
    expect(await violations(page), `task details (${scheme})`).toEqual([]);
    await page.getByRole('button', { name: 'Edit task' }).click();
    await expect(page.getByLabel('Title')).toBeVisible();
    expect(await violations(page), `task editor (${scheme})`).toEqual([]);

    // So is the error state of a form.
    await page.goto('/projects');
    const dialog = await openAddProject(page);
    await dialog.getByLabel('Project folder').fill('relative');
    await dialog.getByRole('button', { name: 'Add project' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    // Measure the settled state: the button is dimmed while busy and fades back afterwards.
    await expect(dialog.getByRole('button', { name: 'Add project' })).toBeEnabled();
    await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))));
    expect(await violations(page), `error state (${scheme})`).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Below the desktop width, the navigation is a sheet.
    const open = page.getByRole('button', { name: 'Open navigation' });
    if (await open.isVisible()) {
      await open.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      // Measure the open sheet, not its fade-in: half-transparent text is not what a person reads.
      await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)));
      expect(await violations(page), `navigation sheet (${scheme})`).toEqual([]);
    }
  });
}

// The engineering reference: every page, in both schemes, at every width.
for (const scheme of ['light', 'dark'] as const) {
  test(`every engineering page has no detectable violations (${scheme})`, async ({ page }) => {
    // One test visits every page, so its budget grows with the list rather than a fixed 30 s.
    test.setTimeout(10_000 + ENGINEERING_ROUTES.length * 2_500);
    await page.emulateMedia({ colorScheme: scheme });
    await unlock(page);
    for (const path of ENGINEERING_ROUTES) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await violations(page), `${path} (${scheme})`).toEqual([]);
    }
  });
}
