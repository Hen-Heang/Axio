import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DETAILS_KEY, freshRepo, ORIGIN, seed, setClaude, taskView, unlock } from './support';

/*
 * The Personal conversation: a quiet task page, honest states, and Continue on the
 * project page. Synthetic repositories and the manual assistant only; nothing runs a
 * project command.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function manualSession(page: Page, taskId: string, prompt: string, reply?: string): Promise<string> {
  const headers = { origin: ORIGIN };
  const created = await page.request.post('/api/sessions', { headers, data: { taskId, provider: 'manual', templateId: 'investigate', prompt } });
  expect(created.status(), await created.text()).toBe(201);
  const id = ((await created.json()) as { session: { id: string } }).session.id;
  if (reply !== undefined) expect((await page.request.post(`/api/sessions/${id}/reply`, { headers, data: { reply } })).status()).toBe(202);
  return id;
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => violation.id);
}

test('a reply of only "hi" is a response ready: never Completed, never verified, task still open', async ({ page }, info) => {
  const { task } = await seed(page, 'Hi Atlas', { task: { title: 'Check the unit tests', checks: ['npm test passes'] } });
  const id = await manualSession(page, task!.id, 'Check which tests exist and run npm test.', 'hi');
  await page.goto(`/tasks/${task!.id}?session=${id}`);

  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation).toContainText('hi');
  await expect(conversation).toContainText('Response ready');
  await expect(conversation).not.toContainText('Completed');
  // The header keeps the task's own state; the bar above the conversation its own.
  await expect(page.getByRole('heading', { level: 1, name: 'Check the unit tests' }).locator('..')).toContainText('Open');
  await expect(page.getByText('Response ready').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('01-hi-reply.png') });

  // Verify: the check is still unrun; nothing was recorded as evidence.
  await taskView(page, 'Verify');
  await expect(page.getByRole('region', { name: 'Project checks: not run' }).or(page.getByText('Unrun').first())).toBeVisible();
  // Nothing claims a pass ("1 acceptance check has not passed" under Advanced is the opposite).
  await expect(page.getByText(/(?<!not )passed/i)).toHaveCount(0);
});

test('Personal opens a task with the details drawer put away, and a saved choice is kept', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { task } = await seed(page, 'Drawer Atlas', { task: { title: 'Drawer task' } });
  // No saved choice: the Personal default applies.
  await page.evaluate(key => localStorage.removeItem(key), DETAILS_KEY);
  await page.goto(`/tasks/${task!.id}`);
  const drawer = page.getByRole('complementary', { name: 'Task details' });
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('button', { name: 'Show task details' })).toHaveAttribute('aria-expanded', 'false');
  await page.screenshot({ path: info.outputPath('02-personal-task.png') });

  await page.getByRole('button', { name: 'Show task details' }).click();
  await expect(drawer).toBeVisible();
  await page.reload();
  await expect(drawer).toBeVisible();
});

test('the composer asks about the project, sends with an icon; Preview, Code and Changes beside it, four views below 1024 px', async ({ page }) => {
  const { task } = await seed(page, 'Composer Atlas', { task: { title: 'Composer task' } });
  const id = await manualSession(page, task!.id, 'First question.', 'An answer.');
  await page.goto(`/tasks/${task!.id}?session=${id}`);

  const field = page.getByLabel('Ask about this task');
  await expect(field).toHaveAttribute('placeholder', 'Ask about this task...');
  await expect(page.getByText('Next prompt')).toHaveCount(0);
  const send = page.getByRole('button', { name: 'Add to the conversation' });
  await expect(send).toBeDisabled();
  await field.fill('Which tests exist?');
  await expect(send).toBeEnabled();

  // From 1024 px: one place each. Preview, Code and Changes beside the conversation; no view switcher.
  await expect(page.getByRole('region', { name: 'Preview, Code and Changes' }).getByRole('tab')).toHaveText(['Preview', 'Code', 'Changes']);
  await expect(page.getByRole('tablist', { name: 'Workspace view' })).toBeHidden();
  // Narrower, where the right panel does not fit, the four views remain, each with its shortcut.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 1000, height: size.height });
  const tabs = page.getByRole('tablist', { name: 'Workspace view' }).getByRole('tab');
  await expect(tabs).toHaveText(['Agent', 'Changes', 'Tests', 'Terminal']);
  await expect(page.getByRole('tab', { name: 'Terminal' })).toHaveAttribute('aria-keyshortcuts', 'Alt+2');
  await page.setViewportSize(size);

  // The draft survives a reload.
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByLabel('Ask about this task')).toHaveValue('Which tests exist?');
  await page.getByLabel('Ask about this task').fill('');
  expect(await axe(page)).toEqual([]);
});

test('with Claude Code turned off the composer says so and offers Settings; Manual still works', async ({ page }) => {
  await setClaude(page, false);
  const { task } = await seed(page, 'Provider Atlas', { task: { title: 'Provider task' } });
  await page.goto(`/tasks/${task!.id}`);
  await expect(page.getByLabel('Assistant')).toHaveValue('manual');
  await expect(page.getByText('Claude Code is turned off. Turn it on in Settings.')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /Settings/ })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('Continue appears on the project page only with a conversation to come back to', async ({ page }, info) => {
  const { project, task } = await seed(page, 'Resume Atlas', { task: { title: 'Resume task' } });
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole('region', { name: 'Continue' })).toHaveCount(0);

  const id = await manualSession(page, task!.id, 'Look at the payment client.', 'hi');
  await page.goto(`/projects/${project.id}`);
  const card = page.getByRole('region', { name: 'Continue' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Resume task');
  await expect(card).toContainText('Response ready');
  await expect(card).toContainText('Checks not run');
  await page.screenshot({ path: info.outputPath('03-continue.png') });
  await card.getByRole('link', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${task!.id}\\?session=${id}$`));
});

/** A synthetic Node project whose four checks are small scripts; the unit test fails until ok.txt exists. */
async function checksRepo(): Promise<string> {
  const root = await freshRepo('personal-checks');
  const declaration = await readFile(new URL('../../../.ax/project.yaml', import.meta.url), 'utf8');
  await mkdir(join(root, '.ax'), { recursive: true });
  await writeFile(join(root, '.ax', 'project.yaml'), declaration
    .replace('build: npm run build', 'build: node build.mjs')
    .replace('lint: npm run lint', 'lint: node lint.mjs')
    .replace('typecheck: npm run typecheck', 'typecheck: node types.mjs')
    .replace('test: npm test', 'test: node check.mjs')
    .replace(/^(  (?:integration_tests|security):) true$/gm, '$1 false'));
  await writeFile(join(root, '.gitignore'), '.ax/runs/\n');
  await writeFile(join(root, 'package.json'), '{"name":"personal-checks"}');
  // Each check leaves a marker, so the test can see which ones really ran.
  for (const name of ['build', 'lint', 'types']) await writeFile(join(root, `${name}.mjs`), `import { writeFileSync } from 'node:fs';\nwriteFileSync('${name}.ran', '');\nconsole.log('${name} ok');\n`);
  await writeFile(join(root, 'check.mjs'), "import { existsSync } from 'node:fs';\nconsole.log('1 test: ok.txt exists');\nif (!existsSync('ok.txt')) { console.error('FAIL expected ok.txt to exist'); process.exit(1); }\nconsole.log('pass');\n");
  for (const args of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Axio E2E'], ['config', 'user.email', 'axio@example.invalid'], ['config', 'commit.gpgsign', 'false'], ['add', '--', '.'], ['commit', '-q', '-m', 'initial']]) {
    spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  }
  return root;
}

test('one check runs on its own: it fails with its output, Ask AI to fix only drafts, and Run again passes after the fix', async ({ page }, info) => {
  test.setTimeout(90_000);
  const root = await checksRepo();
  const { task } = await seed(page, 'Checks Atlas', { root, task: { title: 'Fix the unit test' } });
  const id = await manualSession(page, task!.id, 'Look at the unit tests.', 'There is one test, in check.mjs.');
  await page.goto(`/tasks/${task!.id}?session=${id}`);
  await taskView(page, 'Verify');

  const checks = page.getByRole('list', { name: 'Project checks' });
  for (const title of ['Build', 'Lint', 'Typecheck', 'Unit tests']) {
    await expect(checks.getByRole('button', { name: `Run: ${title}` })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Run all project checks…' })).toBeVisible();
  // The formal steps are there, put away.
  await expect(page.getByTestId('verify-advanced')).not.toHaveAttribute('open', '');

  await checks.getByRole('button', { name: 'Run: Unit tests' }).click();
  const unit = page.locator('[data-check="unit_tests"]');
  await expect(page.getByTestId('check-state-unit_tests')).toHaveText('Failed', { timeout: 30_000 });
  await expect(unit).toContainText('exit 1');
  await expect(unit.getByLabel('Unit tests output')).toContainText('FAIL expected ok.txt to exist');
  await expect(page.getByTestId('check-state-build')).toHaveText('Not run');
  for (const name of ['build', 'lint', 'types']) expect(existsSync(join(root, `${name}.ran`)), `${name} did not run`).toBe(false);
  await expect(page.getByTestId('verify-next')).toHaveText('Review the failed checks');
  await page.screenshot({ path: info.outputPath('04-check-failed.png'), fullPage: false });

  // Ask AI to fix: the failure goes to the composer as a draft; nothing is sent.
  await unit.getByRole('button', { name: 'Ask AI to fix' }).click();
  await expect(page.getByRole('region', { name: 'AI sessions' })).toBeVisible();
  const composer = page.getByLabel('Ask about this task');
  await expect(composer).toHaveValue(/The "Unit tests" check failed \(exit code 1\) running `node check\.mjs`/);
  await expect(composer).toHaveValue(/Do not change any file until I approve it\./);
  await expect(page.getByRole('list', { name: 'Conversation', exact: true }).getByRole('listitem')).toHaveCount(1);

  // The approved fix (simulated here: the test makes the change a person would approve).
  await writeFile(join(root, 'ok.txt'), 'ok\n');
  await taskView(page, 'Verify');
  await checks.getByRole('button', { name: 'Run again: Unit tests' }).click();
  await expect(page.getByTestId('check-state-unit_tests')).toHaveText('Passed', { timeout: 30_000 });
  await expect(unit).toContainText('exit 0');
  await expect(page.getByRole('list', { name: 'Changed files' })).toContainText('ok.txt');
  await page.screenshot({ path: info.outputPath('05-check-passed.png'), fullPage: false });

  // After a reload the recorded result, the conversation and the draft are all still there.
  await page.reload();
  await expect(page.getByTestId('check-state-unit_tests')).toHaveText('Passed');
  await expect(page.getByTestId('check-state-build')).toHaveText('Not run');
  await taskView(page, 'Agent');
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('There is one test, in check.mjs.');
  await expect(page.getByLabel('Ask about this task')).toHaveValue(/check failed/);
});

test('a manual conversation continues with Claude Code, carrying the earlier turns as visible context', async ({ page }) => {
  await setClaude(page, true);
  const { task } = await seed(page, 'Carry Atlas', { task: { title: 'Carry task' } });
  const id = await manualSession(page, task!.id, 'Which tests exist?', 'hi');
  await page.goto(`/tasks/${task!.id}?session=${id}`);
  await page.getByRole('button', { name: 'More session actions' }).click();
  await page.getByRole('menuitem', { name: 'Continue with Claude Code…' }).click();
  await expect(page.getByLabel('Assistant')).toHaveValue('claude-code');
  await expect(page.getByText('Earlier conversation', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Earlier conversation sent with your message')).toContainText('You: Which tests exist?');
  await page.getByLabel('Ask about this task').fill('Now look at check.mjs.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation).toContainText('Earlier conversation in this task');
  await expect(conversation).toContainText('Now look at check.mjs.');
  await expect(page).not.toHaveURL(new RegExp(`session=${id}$`));
  // Both conversations stay in the task's history.
  await page.getByRole('button', { name: 'Conversation history (2)' }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await setClaude(page, false);
});
