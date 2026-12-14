// Captures the product screenshots the showcase displays, from the real Axio build,
// with synthetic records only. Development tool; it is not part of the website.
//
//   npm run build --workspace @ax-harness/workbench    # build Axio first
//   node apps/showcase/scripts/capture-screens.mjs
//
// Axio is started directly on 127.0.0.1 with a throwaway data home under the system
// temporary directory, so no real project, task or session can appear in a picture. The
// demo repository it registers is a few generated files. Claude Code stays off: the
// conversation is a manual session whose reply was typed by this script, and the pages
// that show it say so. Output: apps/showcase/public/screens/<name>-<light|dark>.jpg.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const PORT = 4331;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const TOKEN = randomBytes(24).toString('hex');
// A short, generic location, because the registered root is shown in the app.
const SCRATCH = '/tmp/axio-demo';
const HOME = join(SCRATCH, 'home');
const workbench = fileURLToPath(new URL('../../workbench/', import.meta.url));
const output = fileURLToPath(new URL('../public/screens/', import.meta.url));

function demoRepository(name, files) {
  const root = join(SCRATCH, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return realpathSync(root);
}

rmSync(SCRATCH, { recursive: true, force: true });
mkdirSync(HOME, { recursive: true });
const api = demoRepository('spring-boot-demo-api', {
  'pom.xml': '<project><modelVersion>4.0.0</modelVersion><groupId>com.example</groupId><artifactId>demo-api</artifactId></project>\n',
  'AGENTS.md': '# Demo API\n\nSynthetic repository for screenshots.\n',
  'src/main/java/com/example/demo/OrderController.java': 'package com.example.demo;\n',
});
const web = demoRepository('nextjs-demo-web', {
  'package.json': '{ "name": "demo-web", "private": true, "dependencies": { "next": "16.4.6" } }\n',
  'app/page.tsx': 'export default function Page() { return null; }\n',
});

const server = spawn('npx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(PORT)], {
  cwd: workbench,
  env: { ...process.env, AX_WORKBENCH_TOKEN: TOKEN, AX_WORKBENCH_HOME: HOME, NEXT_TELEMETRY_DISABLED: '1' },
  stdio: 'ignore',
});

async function waitForServer() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      await fetch(`${ORIGIN}/unlock`);
      return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  throw new Error('Axio did not start');
}

const REPLY = `I read the request handling in OrderController and the DTOs it binds.

Findings:
- POST /orders binds CreateOrderRequest without @Valid, so constraint annotations are never evaluated.
- quantity has no lower bound; a quantity of 0 or less reaches OrderService.
- Validation failures surface as HTTP 500 because no handler maps MethodArgumentNotValidException.

Suggested plan:
1. Add @Valid to the request body and constraints to CreateOrderRequest.
2. Map validation errors to HTTP 400 with a field-level error list.
3. Cover the rejected and accepted paths with controller tests.`;

const RESULT = {
  goal: 'Improve API request validation',
  status: 'partial',
  completed: ['Investigated request binding in OrderController and CreateOrderRequest'],
  changedFiles: [],
  decisions: ['Return HTTP 400 with field-level errors rather than a generic message'],
  blockers: [],
  failedAttempts: [],
  nextSteps: ['Approve the plan', 'Implement the constraints and the error handler'],
  validation: ['Nothing was run; this is an investigation'],
  proposedChecks: [
    'A request with quantity 0 is rejected with HTTP 400',
    'A missing customerId is reported as a field error',
    'A valid request still creates the order',
  ],
};

try {
  await waitForServer();
  rmSync(output, { recursive: true, force: true });
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const page = await context.newPage();
  const headers = { origin: ORIGIN };
  await page.goto(`${ORIGIN}/unlock?token=${TOKEN}`);

  const post = async (path, data) => {
    const response = await page.request.post(`${ORIGIN}${path}`, { headers, data });
    if (!response.ok()) throw new Error(`${path}: ${response.status()} ${await response.text()}`);
    return response.json();
  };
  const { project } = await post('/api/projects', { root: api, name: 'Spring Boot Demo API' });
  const { project: second } = await post('/api/projects', { root: web, name: 'Next.js Demo Web' });
  await post('/api/tasks', { projectId: second.id, title: 'Show empty and error states on the orders page', acceptanceChecks: [] });
  await post('/api/tasks', { projectId: project.id, title: 'Document the error response format', acceptanceChecks: [] });
  const { task } = await post('/api/tasks', {
    projectId: project.id,
    title: 'Improve API request validation',
    description: 'POST /orders accepts invalid payloads and fails with HTTP 500.\nReject invalid input with HTTP 400 and a field-level error list.\nOut of scope: authentication changes.',
    acceptanceChecks: ['Existing order tests still pass'],
  });
  for (const phase of ['load-context', 'investigate']) {
    const moved = await page.request.patch(`${ORIGIN}/api/tasks/${task.id}`, { headers, data: { phase } });
    if (!moved.ok()) throw new Error(`phase ${phase}: ${moved.status()}`);
  }

  // A manual session: the prompt is copied out, a reply pasted back, then a structured result.
  await page.goto(`${ORIGIN}/tasks/${task.id}`);
  await page.getByRole('radio', { name: /Manual/ }).check();
  await page.getByRole('button', { name: 'Start manual session' }).click();
  await page.getByLabel('Paste the reply').fill(REPLY);
  await page.getByRole('button', { name: 'Record reply' }).click();
  await page.getByRole('list', { name: 'Conversation' }).getByText('Findings:').waitFor();
  await page.getByText('Paste a structured result').click();
  await page.getByLabel('Result JSON').fill(JSON.stringify(RESULT));
  await page.getByRole('button', { name: 'Record result' }).click();
  await page.getByRole('region', { name: 'Result' }).getByText('Improve API request validation').first().waitFor();
  const sessionUrl = page.url();

  const shots = [
    { name: 'home', url: `${ORIGIN}/` },
    { name: 'task', url: `${ORIGIN}/tasks/${task.id}` },
    { name: 'conversation', url: sessionUrl, locate: p => p.getByRole('list', { name: 'Conversation' }) },
    { name: 'result', url: sessionUrl, locate: p => p.getByRole('region', { name: 'Result' }) },
    { name: 'prompts', url: `${ORIGIN}/prompts` },
    { name: 'reference', url: `${ORIGIN}/engineering/architecture` },
  ];
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const shot of shots) {
      await page.goto(shot.url);
      await page.waitForLoadState('networkidle');
      const path = join(output, `${shot.name}-${scheme}.jpg`);
      if (shot.locate) {
        const target = shot.locate(page);
        await target.scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, -96));
      }
      await page.screenshot({ path, type: 'jpeg', quality: 82 });
      console.log(`wrote ${path}`);
    }
  }
  await browser.close();
} finally {
  server.kill('SIGTERM');
  rmSync(SCRATCH, { recursive: true, force: true });
}
