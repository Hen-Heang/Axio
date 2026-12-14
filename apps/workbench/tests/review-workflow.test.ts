import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * The V0.4 workflow through the real route handlers, against a scratch data home and
 * a scratch Git repository: an approved implementation session records a baseline,
 * the changes are compared with it, the declared gates run after approval of the
 * exact plan, a check is linked to a gate, findings block acceptance, a changed tree
 * makes the evidence stale, and the handoff keeps its sources apart. No model runs;
 * the "implementation" is a file this test writes, as a person's own client would.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-review-')));
const repo = join(base, 'repo');
const token = 'r'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;
// Present in the workbench's environment; the quality command fails if it sees them.
process.env['ANTHROPIC_API_KEY'] = 'sk-must-not-reach-quality-commands';

const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const task = await import('../app/api/tasks/[id]/route');
const sessions = await import('../app/api/sessions/route');
const changes = await import('../app/api/tasks/[id]/changes/route');
const quality = await import('../app/api/tasks/[id]/quality/route');
const review = await import('../app/api/tasks/[id]/review/route');
const handoff = await import('../app/api/tasks/[id]/handoff/route');

test.after(() => rm(base, { recursive: true, force: true }));

const ORIGIN = 'http://127.0.0.1:4317';

function request(method: string, path: string, body?: unknown): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: '127.0.0.1:4317',
      cookie: `ax_workbench=${token}`,
      ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

function git(...args: string[]): string {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

const DECLARATION = `schemaVersion: 1
project:
  name: review-fixture
  mode: single-repo
  profile: harness-tooling
context: {}
commands:
  test: node check.mjs
tools:
  codebase:
    enabled: true
  docs:
    enabled: false
  github:
    enabled: false
  database:
    enabled: false
    mode: metadata-only
permissions:
  direct_main_push: false
  force_push: false
  production_deploy: false
  database_write: false
  secrets_access: false
quality:
  build: false
  lint: false
  typecheck: false
  tests: true
  integration_tests: false
  security: false
  review: true
  eval: false
  human_approval: true
limits:
  max_retries: 0
  max_duration_seconds: 60
`;

// Passes when ok.txt says "yes", and fails if a secret reached it.
const CHECK = `import { readFileSync } from 'node:fs';
if (process.env.ANTHROPIC_API_KEY || process.env.AX_WORKBENCH_TOKEN) { console.error('secret leaked'); process.exit(2); }
let text = '';
try { text = readFileSync('ok.txt', 'utf8').trim(); } catch {}
console.log('ok.txt says', JSON.stringify(text));
process.exit(text === 'yes' ? 0 : 1);
`;

test('approve, implement, compare, verify, review, accept and hand off one task', async () => {
  await mkdir(join(repo, '.ax'), { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'AX Test');
  git('config', 'user.email', 'ax@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  await writeFile(join(repo, 'package.json'), '{"name":"review-fixture","private":true}\n');
  await writeFile(join(repo, '.ax', 'project.yaml'), DECLARATION);
  await writeFile(join(repo, '.gitignore'), '.ax/runs/\n');
  await writeFile(join(repo, 'check.mjs'), CHECK);
  await writeFile(join(repo, 'notes.md'), 'notes\n');
  git('add', '--', 'package.json', '.ax/project.yaml', '.gitignore', 'check.mjs', 'notes.md');
  git('commit', '-q', '-m', 'fixture');
  const head = git('rev-parse', 'HEAD');
  // Changed before anyone approved anything: must not be attributed to the session.
  await writeFile(join(repo, 'notes.md'), 'notes edited before the task\n');

  const added = await projects.POST(request('POST', '/api/projects', { root: repo, name: 'Fixture' }));
  assert.equal(added.status, 201);
  const { project } = await added.json() as { project: { id: string } };
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Make the check pass', acceptanceChecks: ['Tests pass'] }));
  assert.equal(created.status, 201);
  const { task: record } = await created.json() as { task: { id: string } };
  const id = record.id;

  for (const phase of ['load-context', 'investigate', 'plan']) {
    assert.equal((await task.PATCH(request('PATCH', `/api/tasks/${id}`, { phase }), params(id))).status, 200);
  }
  const start = (body: Record<string, unknown>) => sessions.POST(request('POST', '/api/sessions', {
    taskId: id, templateId: null, prompt: 'Make ok.txt say yes.', ...body,
  }));

  // Before the plan is approved, no implementation session.
  assert.equal((await start({ provider: 'manual', intent: 'implement', approved: true })).status, 409);
  assert.equal((await task.PATCH(request('PATCH', `/api/tasks/${id}`, { phase: 'implement' }), params(id))).status, 200);

  // Claude Code is read-only in Axio, so it is refused for implementation.
  const claude = await start({ provider: 'claude-code', intent: 'implement', approved: true });
  assert.equal(claude.status, 400);
  assert.match((await claude.json() as { error: string }).error, /read-only/);
  // Approval must be explicit.
  assert.equal((await start({ provider: 'manual', intent: 'implement' })).status, 400);
  assert.equal((await start({ provider: 'manual', intent: 'implement', approved: 'yes' })).status, 400);

  const approved = await start({ provider: 'manual', intent: 'implement', approved: true });
  assert.equal(approved.status, 201);
  const { session } = await approved.json() as { session: { approval?: { scope: string; baselineFingerprint: string | null } } };
  assert.equal(session.approval?.scope, 'implementation');
  assert.match(session.approval?.baselineFingerprint ?? '', /^[0-9a-f]{64}$/);

  // The person's own client makes the change.
  await writeFile(join(repo, 'ok.txt'), 'yes\n');

  const snapshot = await (await changes.GET(request('GET', `/api/tasks/${id}/changes`), params(id))).json() as {
    changes: { path: string; sinceBaseline: string | null }[]; baseline: { headMoved: boolean } | null;
  };
  assert.equal(snapshot.baseline?.headMoved, false);
  assert.equal(snapshot.changes.find(change => change.path === 'ok.txt')?.sinceBaseline, 'since-baseline');
  assert.equal(snapshot.changes.find(change => change.path === 'notes.md')?.sinceBaseline, 'unchanged-since-baseline');

  // The plan, then a run of exactly that plan.
  const planned = await (await quality.GET(request('GET', `/api/tasks/${id}/quality`), params(id))).json() as {
    plan: { ok: boolean; digest: string; gates: { stage: string; command: string | null; readiness: string }[] };
  };
  assert.ok(planned.plan.ok, JSON.stringify(planned.plan));
  const gate = planned.plan.gates.find(item => item.command === 'node check.mjs');
  assert.ok(gate && gate.readiness === 'ready');
  assert.equal((await quality.POST(request('POST', `/api/tasks/${id}/quality`, { approvedDigest: '0'.repeat(16) }), params(id))).status, 409);
  assert.equal((await quality.POST(request('POST', `/api/tasks/${id}/quality`, {}), params(id))).status, 400);
  const ran = await quality.POST(request('POST', `/api/tasks/${id}/quality`, { approvedDigest: planned.plan.digest }), params(id));
  assert.equal(ran.status, 200);
  const outcome = await ran.json() as { runId: string; finalStatus: string; fingerprint: string | null; output: { stage: string; outcome: string; tail: string }[] };
  // Manual gates (review, human approval) stay unrun, so the pipeline is incomplete even though the test passed.
  assert.equal(outcome.finalStatus, 'incomplete', JSON.stringify(outcome.output));
  assert.equal(outcome.output.find(item => item.stage === gate.stage)?.outcome, 'passed');
  assert.match(outcome.fingerprint ?? '', /^[0-9a-f]{64}$/);
  assert.ok(outcome.output.some(item => item.tail.includes('ok.txt says "yes"')));
  assert.ok((await readdir(join(repo, '.ax', 'runs'))).includes(`${outcome.runId}.json`));

  // Before the check is linked it rests on the person's record, which is unrun.
  const readReview = async () => (await review.GET(request('GET', `/api/tasks/${id}/review`), params(id))).json() as Promise<{
    acceptance: { blockers: string[]; verifiedByEvidence: boolean; checks: { verdict: string; source: string }[] };
    review: { decision: { outcome: string; verifiedByEvidence: boolean } | null };
  }>;
  let state = await readReview();
  assert.deepEqual(state.acceptance.checks.map(item => [item.source, item.verdict]), [['recorded', 'unrun']]);

  const post = (body: Record<string, unknown>) => review.POST(request('POST', `/api/tasks/${id}/review`, body), params(id));
  assert.equal((await post({ action: 'evidence', checkId: 'check-1', stage: gate.stage })).status, 200);
  state = await readReview();
  assert.deepEqual(state.acceptance.checks.map(item => [item.source, item.verdict]), [['evidence', 'passed']]);
  assert.equal(state.acceptance.verifiedByEvidence, true);

  // A blocking finding prevents acceptance until it is resolved.
  assert.equal((await post({ action: 'finding', path: 'ok.txt', line: 1, severity: 'blocking', text: 'Should end without a newline?' })).status, 200);
  assert.equal((await post({ action: 'decision', outcome: 'accepted' })).status, 400);
  assert.equal((await post({ action: 'finding-status', findingId: 'finding-1', status: 'resolved' })).status, 200);

  // Changing the tree after the run makes its evidence stale; restoring it makes it current again.
  await writeFile(join(repo, 'ok.txt'), 'no\n');
  state = await readReview();
  assert.equal(state.acceptance.checks[0]?.verdict, 'stale');
  assert.equal((await post({ action: 'decision', outcome: 'accepted' })).status, 400);
  await writeFile(join(repo, 'ok.txt'), 'yes\n');
  state = await readReview();
  assert.equal(state.acceptance.checks[0]?.verdict, 'passed');

  const accepted = await post({ action: 'decision', outcome: 'accepted', note: 'Checked the diff.' });
  assert.equal(accepted.status, 200);
  state = await readReview();
  assert.equal(state.review.decision?.verifiedByEvidence, true);
  const reread = await (await task.GET(request('GET', `/api/tasks/${id}`), params(id))).json() as { task: { status: string } };
  assert.equal(reread.task.status, 'done');

  const built = await (await handoff.GET(request('GET', `/api/tasks/${id}/handoff`), params(id))).json() as {
    record: { status: string; changedFiles: string[]; validation: string[] }; markdown: string;
  };
  assert.equal(built.record.status, 'complete');
  assert.deepEqual(built.record.changedFiles, ['ok.txt']);
  assert.ok(built.record.validation.some(line => line.startsWith(`Quality run ${outcome.runId}`) && line.includes('matches the current working tree')));
  assert.ok(built.record.validation.some(line => /^Check: Tests pass — passed \(gate /.test(line)));
  assert.match(built.markdown, /^Goal: Make the check pass$/m);

  // Axio wrote nothing to Git: same HEAD, nothing staged.
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.equal(git('diff', '--cached', '--name-only'), '');
});

test('the new review routes refuse a request without the access cookie', async () => {
  const bare = (method: string, path: string, body?: unknown) => new Request(`${ORIGIN}${path}`, {
    method,
    headers: { host: '127.0.0.1:4317', ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (const response of [
    await review.GET(bare('GET', '/api/tasks/task-x/review'), params('task-x')),
    await review.POST(bare('POST', '/api/tasks/task-x/review', { action: 'baseline' }), params('task-x')),
    await quality.GET(bare('GET', '/api/tasks/task-x/quality'), params('task-x')),
    await quality.POST(bare('POST', '/api/tasks/task-x/quality', { approvedDigest: '0'.repeat(16) }), params('task-x')),
    await handoff.GET(bare('GET', '/api/tasks/task-x/handoff'), params('task-x')),
  ]) {
    assert.ok(response.status === 401 || response.status === 403, `status ${response.status}`);
  }
});
