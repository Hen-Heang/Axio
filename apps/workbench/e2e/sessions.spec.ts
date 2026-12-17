import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectLifecycle, ORIGIN, seed, setClaude, taskDetails, unlock } from './support';

/*
 * The slice A scenario in a browser: capture a task, investigate it with an AI
 * session, follow up, ask for the structured result, take its proposed checks, and
 * approve the plan. The client is the fake in tests/fixtures, which prints Claude
 * Code's documented stream-json; no model or subscription is involved.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.target.join(' ')).slice(0, 3) }));
}

test('while Claude Code is off, only a manual session can start', async ({ page }) => {
  await setClaude(page, false);
  const { task } = await seed(page, 'Off service', { task: { title: 'Off task' } });
  await page.goto(`/tasks/${task!.id}`);
  const assistant = page.getByLabel('Assistant');
  await expect(assistant).toHaveValue('manual');
  await expect(assistant.locator('option', { hasText: 'Claude Code' })).toBeDisabled();
  await expect(page.getByText('Claude Code is turned off. Turn it on in Settings.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start manual session' })).toBeVisible();
});

test('settings explain the terms question and switch Claude Code on and off', async ({ page }) => {
  await setClaude(page, false);
  await page.goto('/settings?section=providers');
  await expect(page.getByText(/Installed, version 9.9.9/)).toBeVisible();
  await expect(page.getByText(/does not say either way/)).toBeVisible();
  await page.getByRole('button', { name: 'Turn Claude Code on' }).click();
  await expect(page.getByRole('button', { name: 'Turn Claude Code off' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Turn Claude Code off' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('Home can create just the task from pasted text and opens it', async ({ page }) => {
  await seed(page, 'Capture service');
  await page.goto('/');
  await page.getByLabel('What are you working on?').fill('Add order cancellation\nPENDING and PAID orders can be cancelled.\nRefunds are out of scope.');
  await page.getByLabel('Project', { exact: true }).selectOption({ label: 'Capture service' });
  // Create task only sits behind Advanced options.
  await page.getByRole('button', { name: 'Advanced options' }).click();
  await page.getByRole('button', { name: 'Create task only' }).click();
  await expect(page).toHaveURL(/\/tasks\/task-[0-9a-f]{10}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Add order cancellation' })).toBeVisible();
  const requirement = page.getByRole('region', { name: 'Requirement' });
  await expect(requirement).toContainText('PENDING and PAID orders can be cancelled.');
  await expect(requirement).toContainText('Refunds are out of scope.');

  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Continue working' })).toContainText('Add order cancellation');
  await expect(page.getByLabel('What are you working on?'), 'the draft is cleared once used').toHaveValue('');
});

test('Home starts a session from a draft, previews its prompt, and creates nothing until then', async ({ page }) => {
  await setClaude(page, false);
  const { project } = await seed(page, 'Composer service');
  const count = async () => ((await (await page.request.get('/api/tasks')).json()) as { tasks: unknown[] }).tasks.length;
  const before = await count();

  await page.goto(`/?project=${project.id}`);
  const composer = page.getByRole('form', { name: 'Start a session' });
  await expect(composer.getByLabel('Project', { exact: true })).toHaveValue(project.id);
  await composer.getByLabel('What are you working on?').fill('Validate order quantities\nReject a quantity of zero with HTTP 400.');

  // Quick Start shows only the essentials; the prompt and the kind of work are behind Advanced options.
  await expect(composer.getByLabel('Prompt to send')).toBeHidden();
  await expect(composer.getByLabel('Template', { exact: true })).toBeHidden();
  const advanced = composer.getByRole('button', { name: 'Advanced options' });
  await expect(advanced).toHaveAttribute('aria-expanded', 'false');
  // The prompt is filled from the draft and the project, and can be read before sending.
  await advanced.click();
  await expect(advanced).toHaveAttribute('aria-expanded', 'true');
  const prompt = composer.getByLabel('Prompt to send');
  await expect(prompt).toHaveValue(/Validate order quantities/);
  await expect(prompt).toHaveValue(/Reject a quantity of zero with HTTP 400\./);
  await expect(prompt).toHaveValue(/Composer service/);

  // An intent picks a template and nothing else; implementation is not offered here.
  await expect(composer.getByRole('radio', { name: 'Implement' })).toBeDisabled();
  await composer.locator('label').filter({ hasText: /^Plan$/ }).click();
  await expect(composer.getByRole('radio', { name: 'Plan', exact: true })).toBeChecked();
  await expect(composer.getByLabel('Template', { exact: true })).toHaveValue('plan-feature');
  await expect(prompt).toHaveValue(/plan/i);
  await prompt.fill(`${await prompt.inputValue()}\nKeep the change small.`);
  await expect(composer).toContainText('Prompt edited by you');

  // Leaving the draft creates nothing, and the text is still there on return.
  await page.goto('/tasks');
  await page.goto('/');
  await expect(composer.getByLabel('What are you working on?')).toHaveValue('Validate order quantities\nReject a quantity of zero with HTTP 400.');
  expect(await count()).toBe(before);

  // Claude Code is off, so the session is manual; starting opens the conversation.
  await expect(composer.getByLabel('Assistant')).toHaveValue('manual');
  await composer.getByRole('button', { name: 'Start manual session' }).click();
  await expect(page).toHaveURL(/\/tasks\/task-[0-9a-f]{10}\?session=session-[0-9a-f]{10}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Validate order quantities' })).toBeVisible();
  await expect(page.getByText('Waiting for you to paste the reply.')).toBeVisible();
  expect(await count()).toBe(before + 1);

  // Home now lists it as waiting for the person, with a direct way into the session, and
  // not a second time under Continue working.
  await page.goto('/');
  const attention = page.getByRole('list', { name: 'Needs attention' });
  await expect(attention).toContainText('Validate order quantities');
  await expect(attention).toContainText('Awaiting your pasted reply');
  await expect(attention.getByRole('link', { name: /Validate order quantities/ })).toHaveAttribute('href', /\?session=session-/);
  await expect(page.getByRole('list', { name: 'Continue working' }).getByText('Validate order quantities')).toHaveCount(0);
  await expect(page.getByLabel('What are you working on?')).toHaveValue('');
  expect(await axe(page), 'home with a composer and feeds').toEqual([]);
});

test('the scenario: investigate, follow up, result, take checks, approve the plan', async ({ page }) => {
  await setClaude(page, true);
  const { task } = await seed(page, 'Orders service', { task: { title: 'Add order cancellation' } });
  await page.goto(`/tasks/${task!.id}`);

  // Understand attaches the investigate procedure, filled from the task; the exact text is previewed.
  await page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Understand' }).click();
  await page.getByRole('button', { name: 'Preview what is sent' }).click();
  const sent = page.getByLabel('What is sent before your message');
  await expect(sent).toContainText('Task: Add order cancellation');
  await expect(sent).toContainText('Follow the "Investigate" procedure');
  await expect(page.getByLabel('Assistant')).toHaveValue('claude-code');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation).toContainText('OrderService has PENDING → PAID → SHIPPED');
  await expect(conversation.getByText('1 step', { exact: true })).toBeVisible();
  await expect(conversation).toContainText('· Reads');
  // A finished turn is a response, never "Completed": nothing here says the task is done.
  await expect(conversation).toContainText('Response ready');
  await expect(conversation).not.toContainText('Completed');
  await expect(page).toHaveURL(/\?session=session-[0-9a-f]{10}$/);

  // Follow-up in the same conversation.
  await page.getByLabel('Ask anything about this project').fill('Refunds are out of scope.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(conversation).toContainText('Understood: refunds stay out of scope');
  await expect(conversation.getByText('turn 2', { exact: true })).toBeVisible();

  // The raw output of a turn opens on request.
  await conversation.getByText('Raw output, turn 1').click();
  await expect(page.getByLabel('Raw output of turn 1')).toContainText('"subtype":"init"');

  // The structured result (More → Generate summary) is the assistant's claims, and says so.
  await page.getByRole('button', { name: 'More session actions' }).click();
  await page.getByRole('menuitem', { name: 'Generate summary' }).click();
  const result = page.getByRole('region', { name: 'Result' });
  await expect(result).toContainText('Unverified claims');
  await expect(result).toContainText('Add order cancellation');
  await expect(result).toContainText('Refunds are out of scope');
  await result.getByLabel('PENDING and PAID orders can be cancelled').check();
  await result.getByLabel('SHIPPED orders cannot be cancelled').check();
  await result.getByRole('button', { name: 'Add selected to task' }).click();
  await expect(result).toContainText('Added 2 checks to the task, each unrun.');

  // Everything survives a reload, and the taken checks start unrun.
  await page.reload();
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('Understood: refunds stay out of scope');
  await taskDetails(page, 'Overview');
  const checks = page.getByRole('region', { name: 'Acceptance checks' });
  await expect(checks.getByRole('listitem').first()).toContainText('PENDING and PAID orders can be cancelled');
  await expect(checks.getByRole('listitem').first()).toContainText('Unrun');
  await expect(page.getByRole('region', { name: 'Result' })).toContainText('Cancelling twice fails with a clear error');
  expect(await axe(page), 'task page with a session').toEqual([]);

  // Walk the lifecycle to Plan, then approve it. No phase can be skipped.
  await taskDetails(page, 'Context');
  for (const step of ['Load task context', 'Start investigating', 'Write the plan']) {
    await page.getByRole('button', { name: step }).click();
    await expect(page.getByRole('button', { name: step })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Approve plan' }).click();
  await expectLifecycle(page, 'Implement', 5);
  // The task form opens on the new phase rather than a stale one.
  await taskDetails(page, 'Overview');
  await page.getByRole('button', { name: 'Edit task' }).click();
  await expect(page.getByLabel('Phase')).toHaveValue('implement');

  // The session is listed with its task.
  await page.goto('/sessions');
  await expect(page.getByRole('main').getByRole('link', { name: /Add order cancellation/ })).toContainText('Claude Code');
  await expect(page.getByRole('main').getByRole('link', { name: /Add order cancellation/ })).toContainText('has a result (unverified)');
  expect(await axe(page), 'sessions page').toEqual([]);
});

test('a running turn can be stopped, and a stopped session cannot continue', async ({ page }) => {
  await setClaude(page, true);
  const { task } = await seed(page, 'Stop service', { task: { title: 'Slow task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Ask anything about this project').fill('FAKE:SLOW investigate');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation).toContainText('Reading the order service first.');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(conversation).toContainText('Stopped by you.');
  await expect(page.getByText('This session was stopped. Start a new session to continue.')).toBeVisible();
  await expect(page.getByLabel('Ask anything about this project')).toHaveCount(0);
});

test('a failing client is shown as failed, with its own message', async ({ page }) => {
  await setClaude(page, true);
  const { task } = await seed(page, 'Fail service', { task: { title: 'Failing task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Ask anything about this project').fill('FAKE:FAIL investigate');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation).toContainText('Failed');
  await expect(conversation).toContainText('Fake failure while investigating.');
  // The failure is the session's state, and no result was produced.
  await expect(page.getByRole('region', { name: 'AI sessions' })).toContainText('Last turn failed');
  await expect(page.getByRole('region', { name: 'Result' })).toHaveCount(0);
});

test('a client that is not signed in cannot be continued', async ({ page }) => {
  await setClaude(page, true);
  const { task } = await seed(page, 'Login service', { task: { title: 'Login task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Ask anything about this project').fill('FAKE:NOLOGIN');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('Please run /login');
  // The conversation cannot continue, and the composer says why.
  await expect(page.getByLabel('Ask anything about this project')).toBeDisabled();
  await expect(page.getByLabel('Ask anything about this project')).toHaveAttribute('placeholder', /cannot be continued\. Start a new conversation/);
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
});

test('a manual session: copy out, paste the reply and the result back', async ({ page }) => {
  const { task } = await seed(page, 'Manual service', { task: { title: 'Manual task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Assistant').selectOption('manual');
  await page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Understand' }).click();
  await page.getByRole('button', { name: 'Start manual session' }).click();
  await expect(page.getByText('Waiting for you to paste the reply.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeVisible();
  await page.getByLabel('Paste the reply').fill('The service has three states.');
  await page.getByRole('button', { name: 'Record reply' }).click();
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('The service has three states.');

  await page.getByRole('button', { name: 'More session actions' }).click();
  await page.getByRole('menuitem', { name: 'Paste a structured result…' }).click();
  await page.getByLabel('Result JSON').fill('{"goal":"x"}');
  await page.getByRole('button', { name: 'Record result' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('does not have the expected fields');

  await page.getByLabel('Result JSON').fill(JSON.stringify({
    goal: 'Manual goal', status: 'partial', completed: [], changedFiles: [], decisions: [], blockers: [], failedAttempts: [],
    nextSteps: ['Plan it'], validation: ['Nothing run'], proposedChecks: ['A manual check'],
  }));
  await page.getByRole('button', { name: 'Record result' }).click();
  await expect(page.getByRole('region', { name: 'Result' })).toContainText('Manual goal');

  // In the evidence (Details → Review), the result stays the assistant's claim and creates no gate result.
  await taskDetails(page, 'Review');
  const claims = page.getByRole('region', { name: 'What the assistant reported' });
  await expect(claims).toContainText('Reported by the assistant · unverified');
  await expect(claims).toContainText('Nothing run');
  await expect(claims).toContainText(/Source: Structured result of a manual session/);
  await expect(page.getByRole('region', { name: 'Project checks: not run' })).toContainText('every one is unrun');
});

test('a reply renders as Markdown, and its HTML and links stay inert', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { task } = await seed(page, 'Markdown service', { task: { title: 'Markdown task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Assistant').selectOption('manual');
  await page.getByLabel('Ask anything about this project').fill('Review the order endpoint.');
  await page.getByRole('button', { name: 'Start manual session' }).click();
  const reply = [
    '## Findings',
    '',
    'POST /orders binds `CreateOrderRequest` **without** @Valid. See [the guide](javascript:alert(1)).',
    '',
    '1. Add @Valid',
    '2. Map errors to HTTP 400',
    '',
    '```java',
    'public ResponseEntity<Order> create(@Valid @RequestBody CreateOrderRequest body) {}',
    '```',
    '',
    '| Check | State |',
    '| --- | --- |',
    '| build | unrun |',
    '',
    '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>',
  ].join('\n');
  await page.getByLabel('Paste the reply').fill(reply);
  await page.getByRole('button', { name: 'Record reply' }).click();

  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation.getByText('Findings', { exact: true })).toBeVisible();
  await expect(conversation.locator('code', { hasText: 'CreateOrderRequest' }).first()).toBeVisible();
  await expect(conversation.locator('strong', { hasText: 'without' })).toBeVisible();
  await expect(conversation.locator('ol > li')).toHaveText(['Add @Valid', 'Map errors to HTTP 400']);
  await expect(conversation.getByRole('columnheader', { name: 'Check' })).toBeVisible();
  await expect(conversation.getByRole('cell', { name: 'unrun' })).toBeVisible();

  // The code block keeps its text exactly and copies it.
  const code = conversation.getByLabel('java code', { exact: true });
  await expect(code).toHaveText('public ResponseEntity<Order> create(@Valid @RequestBody CreateOrderRequest body) {}');
  await conversation.getByRole('button', { name: 'Copy java code' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('public ResponseEntity<Order> create(@Valid @RequestBody CreateOrderRequest body) {}');

  // The link target is shown, never followed; HTML is text, never elements.
  await expect(conversation.getByRole('link')).toHaveCount(0);
  await expect(conversation).toContainText('(javascript:alert(1)');
  await expect(conversation.locator('img, script')).toHaveCount(0);
  await expect(conversation).toContainText('<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>');
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  const scan = await new AxeBuilder({ page }).include('[aria-label="Conversation"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(scan.violations.map(violation => violation.id)).toEqual([]);
});

test('a personal template can be written, saved and used', async ({ page }) => {
  await page.goto('/prompts');
  await expect(page.getByRole('heading', { name: 'Investigate', level: 2 })).toBeVisible();
  await page.getByLabel('Template source').fill('---\nid: e2e-template\ntitle: E2E template\nphase: investigate\n---\nGoal: {{task.title}}\nUnknown: {{env.SECRET}}');
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Unknown variable');
  await page.getByLabel('Template source').fill('---\nid: e2e-template\ntitle: E2E template\nphase: investigate\n---\nGoal: {{task.title}}');
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.getByText('Saved “E2E template” as e2e-template.')).toBeVisible();
  await expect(page.getByText('E2E template', { exact: true })).toBeVisible();
  expect(await axe(page), 'prompts page').toEqual([]);

  // Used from the library: Home opens with it chosen, and it fills from the draft task.
  await seed(page, 'Template service');
  await page.goto('/prompts');
  await page.getByText('E2E template', { exact: true }).click();
  await page.getByRole('listitem').filter({ hasText: 'e2e-template' }).getByRole('link', { name: 'Use in a new session' }).click();
  await expect(page).toHaveURL(/\/\?template=e2e-template$/);
  const composer = page.getByRole('form', { name: 'Start a session' });
  await expect(composer.getByLabel('Template', { exact: true })).toHaveValue('e2e-template');
  await composer.getByLabel('Project', { exact: true }).selectOption({ label: 'Template service' });
  await composer.getByLabel('What are you working on?').fill('Templated task');
  await expect(composer.getByLabel('Prompt to send')).toHaveValue('Goal: Templated task');
});

test('unsent text is kept per session across reloads and pages, and cleared when sent', async ({ page }) => {
  const { task } = await seed(page, 'Draft service', { task: { title: 'Draft task' } });
  const headers = { origin: ORIGIN };
  const start = async () => {
    const created = await page.request.post('/api/sessions', { headers, data: { taskId: task!.id, provider: 'manual', templateId: 'investigate', prompt: 'Read it.' } });
    expect(created.status(), await created.text()).toBe(201);
    const { session } = (await created.json()) as { session: { id: string } };
    expect((await page.request.post(`/api/sessions/${session.id}/reply`, { headers, data: { reply: 'Read.' } })).status()).toBe(202);
    return session.id;
  };
  const first = await start();
  const second = await start();

  await page.goto(`/tasks/${task!.id}?session=${first}`);
  const composer = page.getByLabel('Ask anything about this project');
  await composer.fill('Half-written follow-up');
  await page.reload();
  await expect(composer).toHaveValue('Half-written follow-up');

  // Another session has its own, empty draft; coming back restores the first.
  await page.goto(`/tasks/${task!.id}?session=${second}`);
  await expect(composer).toHaveValue('');
  await page.goto('/prompts');
  await page.goto(`/tasks/${task!.id}?session=${first}`);
  await expect(composer).toHaveValue('Half-written follow-up');

  // ⌘/Ctrl+Enter sends it, and the draft is gone.
  await composer.press('ControlOrMeta+Enter');
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('Half-written follow-up');
  // The new turn waits for its reply; once it is recorded, the prompt field is empty again.
  await page.getByLabel('Paste the reply').fill('Done.');
  await page.getByRole('button', { name: 'Record reply' }).click();
  await expect(composer).toBeVisible();
  await page.reload();
  await expect(composer).toHaveValue('');
});

test('the Prompt Library searches, filters, previews against a task, and starts a session with a template', async ({ page }) => {
  await setClaude(page, false);
  const { task } = await seed(page, 'Library service', { task: { title: 'Library task' } });
  await page.goto('/prompts');
  const search = page.getByRole('searchbox', { name: 'Search templates' });
  await search.fill('security');
  await expect(page.getByText(/^\d+ of \d+ templates match\.$/)).toBeVisible();
  await expect(page.getByText('Security review', { exact: true })).toBeVisible();
  await expect(page.getByText('Plan feature', { exact: true })).toHaveCount(0);
  await search.fill('no template is called this');
  await expect(page.getByText('No template matches. Clear the search or the filters.')).toBeVisible();
  await search.fill('');
  await page.getByLabel('Filter by phase').selectOption({ label: 'Plan' });
  await expect(page.getByText('Plan feature', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plan', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Investigate', level: 2 })).toHaveCount(0);

  // A template shows what it fills and its version, and renders against a real task.
  await page.getByText('Plan feature', { exact: true }).click();
  const item = page.getByRole('listitem').filter({ hasText: 'plan-feature' });
  await expect(item).toContainText('task.title');
  await expect(item).toContainText(/Version\s*[0-9a-f]{8}/);
  await item.getByLabel('Preview with a task').selectOption({ label: 'Library task · Library service' });
  await expect(item.getByLabel('Plan feature rendered for the chosen task')).toContainText('Library task');

  // Use it: Home opens with this template chosen and the Plan kind of work.
  await item.getByRole('link', { name: 'Use in a new session' }).click();
  await expect(page).toHaveURL(/\/\?template=plan-feature$/);
  const composer = page.getByRole('form', { name: 'Start a session' });
  // A template chosen in the library opens Advanced options, so the choice is visible.
  await expect(composer.getByRole('button', { name: 'Advanced options' })).toHaveAttribute('aria-expanded', 'true');
  await expect(composer.getByLabel('Template', { exact: true })).toHaveValue('plan-feature');
  await expect(composer.getByRole('radio', { name: 'Plan' })).toBeChecked();

  // The composer's browser finds and chooses a template too, and marks the suggested one.
  await composer.getByRole('button', { name: 'Browse templates' }).click();
  await composer.getByRole('searchbox', { name: 'Search templates' }).fill('debug');
  await composer.getByRole('radio', { name: /^Debug/ }).check();
  await expect(composer.getByLabel('Template', { exact: true })).toHaveValue('debug');
  await composer.getByRole('searchbox', { name: 'Search templates' }).fill('');
  // A radio is named by its template's title; the suggestion and the values it fills describe it.
  await expect(composer.getByRole('radio', { name: 'Plan feature', exact: true })).toHaveAccessibleDescription(/Suggested\. Fills .*task\.title/);
  await page.keyboard.press('Escape');
  await expect(composer.getByRole('button', { name: 'Browse templates' })).toBeFocused();
  expect(await axe(page), 'home with the template browser').toEqual([]);
});

test('split view keeps two sessions side by side, each with its own conversation and composer', async ({ page }) => {
  const headers = { origin: ORIGIN };
  const manual = async (taskId: string, prompt: string) => {
    const created = await page.request.post('/api/sessions', { headers, data: { taskId, provider: 'manual', templateId: 'investigate', prompt } });
    expect(created.status(), await created.text()).toBe(201);
    return ((await created.json()) as { session: { id: string } }).session.id;
  };
  const { task: work } = await seed(page, 'Split service', { task: { title: 'Split main task' } });
  const { task: review } = await seed(page, 'Split review service', { task: { title: 'Split review task' } });
  const main = await manual(work!.id, 'Implement the change.');
  expect((await page.request.post(`/api/sessions/${main}/reply`, { headers, data: { reply: 'Main reply recorded.' } })).status()).toBe(202);
  const other = await manual(review!.id, 'Review the change independently.');

  await page.goto(`/tasks/${work!.id}?session=${main}`);
  await page.getByRole('button', { name: 'More session actions' }).click();
  await page.getByRole('menuitem', { name: /Split review task/ }).click();
  await expect(page).toHaveURL(new RegExp(`\\?session=${main}&beside=${other}$`));

  // With the task panel open there is no room for both at 1440 px, and the page says so.
  await expect(page.getByText(/there is not room to show both here/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'open it on its own' })).toHaveAttribute('href', `/tasks/${review!.id}?session=${other}`);
  await page.getByRole('button', { name: 'Hide task details' }).click();

  const besidePane = page.getByRole('region', { name: 'Session beside' });
  await expect(besidePane).toBeVisible();
  await expect(besidePane.getByRole('heading', { name: 'Beside: Split review task' })).toBeVisible();
  const mainPane = page.getByRole('region', { name: 'AI sessions' });
  const mainList = mainPane.getByRole('list', { name: 'Conversation', exact: true });
  const besideList = besidePane.getByRole('list', { name: 'Conversation beside' });
  await expect(mainList).toContainText('Main reply recorded.');
  await expect(besideList).toContainText('Review the change independently.');
  const mainBox = (await mainList.boundingBox())!;
  const besideBox = (await besideList.boundingBox())!;
  expect(besideBox.x, 'the panes sit side by side').toBeGreaterThan(mainBox.x + mainBox.width - 1);

  // Each pane has its own composer and draft; acting in one leaves the other alone.
  await mainPane.getByLabel('Ask anything about this project').fill('A draft in the main pane');
  await besidePane.getByLabel('Paste the reply').fill('Review: one blocking finding.');
  await besidePane.getByRole('button', { name: 'Record reply' }).click();
  await expect(besideList).toContainText('Review: one blocking finding.');
  await expect(mainPane.getByLabel('Ask anything about this project')).toHaveValue('A draft in the main pane');
  await expect(mainList).not.toContainText('Review: one blocking finding.');
  expect(await axe(page), 'task page in split view').toEqual([]);

  // Closing the second session leaves the main one as it was.
  await besidePane.getByRole('button', { name: 'Close this session' }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${work!.id}\\?session=${main}$`));
  await expect(besidePane).toHaveCount(0);
  await expect(mainPane.getByLabel('Ask anything about this project')).toHaveValue('A draft in the main pane');

  // A session that does not exist is not shown.
  await page.goto(`/tasks/${work!.id}?session=${main}&beside=session-0000000000`);
  await expect(page.getByRole('region', { name: 'Session beside' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show task details' }).click();
});
