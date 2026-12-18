import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, SCRATCH, openSettingsDialog, seed, taskDetails, unlock } from './support';

/*
 * Work mode in the browser, with the Demo source and a manual import only. Synthetic
 * data throughout: no WE-ADP server is contacted, so this does not show that the live
 * integration works.
 */
const SHOTS = process.env['AXIO_SHOTS'] ?? join(SCRATCH, 'shots');
const SIZES = [[1920, 1080], [1440, 900], [1366, 768], [1170, 900], [1024, 768], [958, 800]] as const;

async function noSidewaysScroll(page: Page, label: string) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(fits, `${label} scrolls sideways`).toBe(true);
}

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations.filter(violation => violation.impact === 'serious' || violation.impact === 'critical');
  expect(serious.map(violation => `${violation.id}: ${violation.nodes.map(node => `${node.target.join(' ')} ${node.html.slice(0, 120)}`).join(', ')}`), label).toEqual([]);
}

test('Work mode: connect demo, My TRDs, import, map, verify, open workspace, switch back to Personal', async ({ page }) => {
  test.setTimeout(120_000);
  await unlock(page);
  await page.request.put('/api/work/connection', { headers: { origin: ORIGIN }, data: { source: 'none' } });
  // Registered in Personal mode first, so the test can move it to Work explicitly.
  const company = await seed(page, 'olv-root');
  await mkdir(join(company.project.root, 'olv-api'), { recursive: true });
  await writeFile(join(company.project.root, 'olv-api', 'pom.xml'), '<project/>');
  await seed(page, 'h-space', { task: { title: 'Personal only task' } });

  // Switch to Work: disconnected empty state with both actions.
  await page.goto('/');
  await page.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Work' }).click();
  await expect(page.getByRole('heading', { name: 'My TRDs' })).toBeVisible();
  await expect(page.getByText('Connect WE-ADP to load your assigned TRDs.')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'work-disconnected.png') });

  // Manual import through the dialog; Escape closes it and focus returns.
  const importButton = page.getByRole('button', { name: 'Import manually' });
  await importButton.click();
  const dialog = page.getByRole('dialog', { name: 'Import a TRD' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(importButton).toBeFocused();
  await importButton.click();
  await dialog.getByLabel('TRD number').fill('TRD-000000-900');
  await dialog.getByLabel('Title').fill('수동 가져오기 예시');
  await dialog.getByLabel('Acceptance criteria').fill('AC-01 Manual criterion one\nAC-02 Manual criterion two');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(page).toHaveURL(/\/work\/manual--trd-000000-900$/);
  await expect(page.getByRole('heading', { name: '수동 가져오기 예시' })).toBeVisible();

  // Settings → Connections: choose Demo data.
  const settings = await openSettingsDialog(page, 'Connections');
  await settings.getByLabel('Source').selectOption('demo');
  await expect(settings.getByText(/Demo data\. Not connected to WE-ADP\./)).toBeVisible();
  await page.keyboard.press('Escape');

  // My TRDs: refresh, search, filter.
  await page.goto('/');
  await page.getByRole('button', { name: 'Refresh TRDs' }).click();
  const table = page.getByRole('table', { name: 'Assigned TRDs' });
  await expect(table.getByRole('row')).toHaveCount(5); // header + 3 demo + 1 manual, all open (Active)
  await expect(page.getByText('Demo data').first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search TRDs' }).fill('DEMO-000000-003');
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Search TRDs' }).fill('');
  // Review: DEMO-000000-003 came back with a revision round; DEMO-000000-004 is DONE with its review pending.
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^Review/ }).click();
  await expect(table.getByRole('row')).toHaveCount(3);
  // Overlapping counts are explained where they overlap.
  await expect(page.getByTestId('filter-overlap')).toContainText('Review overlaps Active and Completed');
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^Completed/ }).click();
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText('DEMO-000000-004');
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^All/ }).click();
  await page.screenshot({ path: join(SHOTS, 'my-trds.png') });
  await axe(page, 'My TRDs');

  // Open a TRD, read its detail, map the repository.
  await table.getByRole('link', { name: 'DEMO-000000-001' }).click();
  // Opening a TRD that has only its list row loads its details by itself (read-only).
  await expect(page.getByRole('region', { name: 'Acceptance criteria' })).toBeVisible();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  // A TRD opens on its overview: the requirement, rendered as text, with its criteria.
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  // No Work repository yet: the one primary action is to connect one.
  await expect(page.getByTestId('next-action')).toHaveText('Connect repository');
  await expect(page.getByRole('region', { name: 'Acceptance criteria' }).getByRole('listitem')).toHaveCount(5);
  // AI context: Standard preset by default, copy only, five actions.
  await page.getByRole('tab', { name: 'Workspace' }).click();
  await expect(page.getByRole('button', { name: /^Standard/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Axio sends nothing/)).toBeVisible();
  for (const action of ['Understand', 'Plan', 'Implement', 'Verify', 'Summarize']) {
    await expect(page.getByRole('group', { name: 'AI actions' }).getByRole('button', { name: action, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: /^Quick/ }).click();
  await expect(page.getByLabel('Context preview')).not.toContainText('Acceptance criteria');
  await page.getByRole('tab', { name: 'Verify' }).click();
  await expect(page.getByRole('list', { name: 'Acceptance criteria' }).getByRole('listitem')).toHaveCount(5);
  // Connect repository: nothing matches, so the compact panel offers to find one.
  await expect(page.getByTestId('repository-panel')).toContainText('No repository connected.');
  await page.getByTestId('repository-panel').getByRole('button', { name: 'Find repository' }).click();
  // Only Work repositories are offered; there are none yet.
  const connect = page.getByTestId('connect-repository');
  await expect(connect.getByRole('combobox', { name: 'Local repository' })).toBeDisabled();
  await expect(connect.getByRole('option', { name: /olv-root/ })).toHaveCount(0);
  // Using a Personal repository is a separate, explained action.
  await connect.getByRole('button', { name: 'Use a Personal repository…' }).click();
  await expect(connect.getByText(/moves to Work/)).toBeVisible();
  await connect.getByRole('combobox', { name: 'Personal repository' }).selectOption(company.project.id);
  await expect(connect.getByRole('button', { name: 'Confirm mapping' })).toBeDisabled();
  await connect.getByRole('checkbox', { name: 'Move it to Work' }).check();
  await connect.getByRole('button', { name: 'Confirm mapping' }).click();
  await expect(page.getByRole('main').getByText(/olv-root$/)).toBeVisible();
  // Now a Work repository: choose its module from the folders it holds.
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(connect.getByRole('combobox', { name: 'Local repository' })).toHaveValue(company.project.id);
  await connect.getByLabel(/Module/).fill('olv-api');
  await connect.getByRole('button', { name: 'Confirm mapping' }).click();
  await expect(page.getByText(/olv-root \/ olv-api/)).toBeVisible();

  // Verify: an AI claim cannot pass; a build alone cannot pass; human evidence can.
  await page.getByRole('tab', { name: 'Verify' }).click();
  await page.getByRole('list', { name: 'Acceptance criteria' }).getByRole('button', { name: /AC-01/ }).click();
  await page.getByRole('button', { name: 'Record result for AC-01' }).click();
  await page.getByLabel('Category').selectOption('gradle-build');
  await page.getByLabel('Evidence', { exact: true }).fill('./gradlew build OK');
  await page.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'shows the code compiles' })).toBeVisible();
  await page.getByLabel('Category').selectOption('');
  await page.getByLabel('Evidence kind').selectOption('ai');
  await page.getByLabel('Evidence', { exact: true }).fill('Claude says it works');
  await page.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'An AI statement does not count' })).toBeVisible();
  await page.getByLabel('Evidence kind').selectOption('human');
  await page.getByLabel('Evidence', { exact: true }).fill('Download asked for the second factor');
  await page.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByText('1 of 5 verified')).toBeVisible();
  await expect(page.getByText('Review readiness: Not ready')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'trd-verify.png'), fullPage: true });
  await axe(page, 'TRD page');

  // Summary in Korean from recorded evidence only.
  await page.getByRole('tab', { name: 'Report' }).click();
  await expect(page.getByLabel('Format')).toHaveValue('quick');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByLabel('Summary draft')).toHaveValue(/완료 조건 5건 중 1건 확인했습니다/);
  await page.getByLabel('Format').selectOption('detailed');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByLabel('Summary draft')).toHaveValue(/AC-01 확인 완료/);

  // Issues: a suggested grouping, edited and confirmed by the person. Every criterion is grouped.
  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.getByTestId('suggest-issues').click();
  const editor = page.getByTestId('issue-editor');
  await expect(editor).toContainText('5 of 5 criteria grouped');
  await editor.getByRole('combobox', { name: 'Issue for AC-05' }).selectOption('new');
  await editor.getByRole('textbox', { name: 'Issue name' }).last().fill('Regression');
  await editor.getByTestId('confirm-issues').click();
  const issues = page.getByTestId('issues');
  await expect(issues).toBeVisible();
  await expect(issues.locator('[data-current]')).toHaveCount(1);
  await expect(issues).toContainText('Regression');
  // Marking an issue done verifies nothing: the criteria count is unchanged.
  const firstProgress = issues.getByRole('combobox', { name: /^Progress of/ }).first();
  await firstProgress.selectOption('done');
  await expect(firstProgress).toHaveValue('done');
  await expect(page.getByRole('tab', { name: /Verify/ })).toContainText('1/5');
  await page.screenshot({ path: join(SHOTS, 'trd-issues.png'), fullPage: true });
  await axe(page, 'TRD issues');

  // Every requested size: no sideways scroll on the TRD page and My TRDs.
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.getByRole('tab', { name: 'Verify' }).click();
    await noSidewaysScroll(page, `TRD page at ${width}x${height}`);
    if (width === 1366 || width === 958) await page.screenshot({ path: join(SHOTS, `trd-${width}x${height}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Open the workspace: an ordinary task in the mapped project. Opening again reuses it.
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await expect(page).toHaveURL(/\/tasks\/task-[0-9a-f]+/);
  const taskUrl = page.url();
  await page.goBack();
  await page.getByRole('button', { name: 'Resume workspace' }).click();
  await expect(page).toHaveURL(taskUrl);
  // The workspace keeps its TRD in view in the header: number and local progress.
  const bar = page.getByTestId('trd-bar');
  await expect(bar.getByRole('link', { name: 'DEMO-000000-001' })).toBeVisible();
  await expect(page.getByRole('main').locator('header').filter({ has: page.getByRole('heading', { level: 1 }) })).toContainText('1/5 verified');
  // A TRD task's details read Task / Checks / Details; the next step comes from evidence.
  await taskDetails(page, 'Task');
  await expect(page.getByTestId('drawer-next')).toContainText('Next:');
  await expect(page.getByTestId('drawer-requirement')).not.toHaveAttribute('open', '');
  // Issues are managed in the drawer too: moving to the next issue keeps the workspace.
  const drawerIssues = page.getByTestId('drawer-issues');
  await drawerIssues.locator('summary').click();
  await expect(drawerIssues.getByTestId('issues')).toContainText('Regression');
  const before = await page.getByRole('heading', { name: /^Issue: / }).textContent();
  await drawerIssues.getByTestId('next-issue').click();
  await expect(page.getByRole('heading', { name: /^Issue: / })).not.toHaveText(before ?? '');
  await expect(page).toHaveURL(taskUrl);
  // The current issue is prepared for a new conversation, with a preview, and can be left out.
  const issueContext = page.getByTestId('issue-context');
  await expect(issueContext).toBeVisible();
  await issueContext.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByLabel('Issue context sent with your message')).toContainText('acceptance criteria only');
  await page.screenshot({ path: join(SHOTS, 'task-workspace-issue.png') });
  // The AI actions (copy-only) are in Details, collapsed by default.
  await taskDetails(page, 'Details');
  await page.getByTestId('drawer-context').locator('summary').click();
  const actions = page.getByRole('group', { name: 'AI actions' });
  await expect(actions.getByRole('button', { name: 'Implement', exact: true })).toBeVisible();

  // My TRDs: the linked TRD resumes its workspace in one click; its requirements stay one link away.
  await page.goto('/');
  const linked = page.getByRole('row').filter({ hasText: 'DEMO-000000-001' });
  await expect(linked.locator('[data-resumes="workspace"]')).toHaveAttribute('href', new URL(taskUrl).pathname);
  await expect(linked.locator('[data-next-action]:visible')).toHaveCount(1);
  await page.screenshot({ path: join(SHOTS, 'my-trds-after.png') });
  await linked.locator('[data-resumes="workspace"]').click();
  await expect(page).toHaveURL(taskUrl);

  // Back to Personal: the composer, and no company project or TRD task in the sidebar.
  await page.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Personal' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('h-space')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('olv-root')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText(/DEMO-000000-001/)).toHaveCount(0);
  await page.screenshot({ path: join(SHOTS, 'personal-home.png') });

  await page.request.put('/api/work/connection', { headers: { origin: ORIGIN }, data: { source: 'none' } });
});
