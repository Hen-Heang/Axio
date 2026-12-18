import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { matchRepository, similarNames, type MatchInput, type RepoCandidate } from '../lib/work/matching';
import { WorkbenchStore } from '../lib/server/store';
import { RepositoryService } from '../lib/server/repos/repositories';
import { WorkService } from '../lib/server/work/service';
import { WorkStore } from '../lib/server/work/work-store';

/* Repository matching. Synthetic names and paths only (acme-* are examples from the brief). */

function candidate(name: string, extra: Partial<RepoCandidate> = {}): RepoCandidate {
  const key = extra.projectId ? `project:${extra.projectId}` : `repo:${name}`;
  return { key, projectId: null, repositoryId: name, name, root: `E:\\Work\\${name}`, remote: null, identity: `path:e:\\work\\${name}`, branch: 'main', branches: ['main'], modules: [], ...extra };
}

function input(candidates: RepoCandidate[], extra: Partial<MatchInput> = {}): MatchInput {
  return { externalId: 'TRD-000000-001', project: { name: 'ACME Operations', repository: 'acme-orders' }, confirmed: null, projectMapping: null, candidates, ...extra };
}

const ROOT = candidate('acme-root', { projectId: 'p-root', modules: ['acme-core', 'acme-orders', 'acme-api'], remote: 'git.example.com/team/acme-root', identity: 'git.example.com/team/acme-root' });
const UCM = candidate('acme-billing', { projectId: 'p-ucm' });

test('an exact confirmed TRD mapping is Confirmed while its folder and identity are unchanged', () => {
  const result = matchRepository(input([ROOT, UCM], { confirmed: { projectId: 'p-root', module: 'acme-orders', identity: ROOT.identity } }));
  assert.equal(result.state, 'confirmed');
  assert.equal(result.candidates[0]!.module, 'acme-orders');
});

test('an existing project mapping is suggested first, with its module and a plain reason', () => {
  const result = matchRepository(input([UCM, ROOT], { projectMapping: { projectId: 'p-root', module: 'acme-orders', identity: ROOT.identity }, project: { name: 'ACME' } }));
  assert.equal(result.state, 'suggested');
  assert.equal(result.candidates[0]!.candidate.name, 'acme-root');
  assert.equal(result.candidates[0]!.module, 'acme-orders');
  assert.match(result.candidates[0]!.reasons[0]!, /Previously connected/);
});

test('a requested module is matched inside a multi-module repository, not as its own repository', () => {
  const result = matchRepository(input([UCM, ROOT]));
  assert.equal(result.state, 'suggested');
  assert.equal(result.candidates[0]!.candidate.name, 'acme-root');
  assert.equal(result.candidates[0]!.module, 'acme-orders');
  assert.ok(result.candidates[0]!.reasons.some(reason => reason === 'Contains the requested module acme-orders.'));
});

test('two clones of the same repository are Ambiguous, never picked arbitrarily', () => {
  const clone = { ...ROOT, key: 'project:p-root-2', projectId: 'p-root-2', root: 'D:\\Other\\acme-root' };
  const result = matchRepository(input([ROOT, clone]));
  assert.equal(result.state, 'ambiguous');
  assert.equal(result.candidates.length, 2);
});

test('a changed repository identity is a Conflict that asks for confirmation again', () => {
  const result = matchRepository(input([ROOT], { confirmed: { projectId: 'p-root', module: null, identity: 'git.example.com/team/something-else' } }));
  assert.equal(result.state, 'conflict');
  assert.match(result.problem ?? '', /Confirm it again/);
});

test('a moved or removed repository is Missing', () => {
  assert.equal(matchRepository(input([{ ...ROOT, missing: true }], { confirmed: { projectId: 'p-root', module: null } })).state, 'missing');
  assert.equal(matchRepository(input([UCM], { confirmed: { projectId: 'p-root', module: null } })).state, 'missing');
});

test('a project mapping whose repository identity changed is not reused', () => {
  const result = matchRepository(input([ROOT], { project: { name: 'Unrelated' }, projectMapping: { projectId: 'p-root', module: null, identity: 'git.example.com/team/old' } }));
  assert.equal(result.state, 'not-connected');
});

test('similar names alone are never a suggestion', () => {
  assert.equal(similarNames('acme-orders', 'acme-orders-2'), true);
  assert.equal(similarNames('acme-api', 'saas-api'), false);
  const result = matchRepository(input([candidate('acme-ordersations-batch')], { project: { name: 'acme-ordersations' } }));
  assert.equal(result.state, 'ambiguous');
  assert.match(result.candidates[0]!.reasons[0]!, /not proof/);
});

test('a local branch naming the TRD is a reason; the branch alone does not override a module match', () => {
  const branchy = candidate('scratch', { branches: ['main', 'feature/trd-000000-001-login'] });
  const result = matchRepository(input([branchy, ROOT]));
  assert.equal(result.candidates[0]!.candidate.name, 'acme-root');
  assert.ok(result.candidates.some(entry => entry.reasons.some(reason => /local branch references this TRD/.test(reason))));
});

test('a rejected suggestion is not offered again; with nothing left the TRD is Not connected', () => {
  const result = matchRepository(input([ROOT], { rejected: ['project:p-root'] }));
  assert.equal(result.state, 'not-connected');
});

test('an external project with several local repositories offers the best explained candidates, at most three', () => {
  const many = ['acme-orders', 'acme-orders-copy', 'acme-orders-old', 'acme-orders-x'].map(name => candidate(name));
  const result = matchRepository(input(many, { project: { repository: 'acme-orders' } }));
  assert.equal(result.state, 'suggested', 'the exact name ranks above similar ones');
  assert.equal(result.candidates[0]!.candidate.name, 'acme-orders');
  assert.ok(result.candidates.length <= 3);
});

test('a remote named by the TRD matches only the same remote, credentials ignored', () => {
  const result = matchRepository(input([ROOT, UCM], { project: { repository: 'https://bot:token@git.example.com/team/acme-root.git' } }));
  assert.equal(result.candidates[0]!.candidate.name, 'acme-root');
  assert.match(result.candidates[0]!.reasons[0]!, /Git remote matches/);
});

test('a remote in another group with the same last name is not a remote match', () => {
  const result = matchRepository(input([ROOT], { project: { repository: 'https://git.example.com/other-team/acme-root.git' } }));
  assert.ok(result.candidates.every(entry => entry.reasons.every(reason => !/Git remote matches/.test(reason))));
  const bare = matchRepository(input([ROOT], { project: { repository: 'acme-root' } }));
  assert.match(bare.candidates[0]!.reasons.join(' '), /Git remote matches/);
});

// ---- through the service: confirm, override, re-sync, Personal isolation ----

const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-match-')));
test.after(() => rm(base, { recursive: true, force: true }));

async function gitFolder(root: string, settings?: string, remote?: string) {
  await mkdir(join(root, '.git', 'refs', 'heads'), { recursive: true });
  await writeFile(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  if (remote) await writeFile(join(root, '.git', 'config'), `[remote "origin"]\n\turl = ${remote}\n`);
  if (settings) await writeFile(join(root, 'settings.gradle'), settings);
  for (const folder of ['acme-orders', 'acme-api']) {
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, folder, 'build.gradle'), '');
  }
}

test('service: suggest from a Work scan folder, confirm (registers it as Work), override, and keep it across a refresh', async () => {
  const home = join(base, 'home-1');
  const records = new WorkbenchStore(home);
  const repos = new RepositoryService(home, records);
  const work = new WorkService(new WorkStore(home), records);
  work.repositories = repos;
  const workScan = join(base, 'work');
  const personalScan = join(base, 'personal');
  await gitFolder(join(workScan, 'acme-root'), "include 'acme-orders', 'acme-api'\n", 'https://git.example.com/team/acme-root.git');
  await gitFolder(join(personalScan, 'acme-orders'));
  await repos.addScanFolder(workScan, 'work');
  await repos.addScanFolder(personalScan, 'personal');
  await repos.discover('work');
  await repos.discover('personal');

  const imported = await work.importManual({ json: JSON.stringify({ trdNumber: 'TRD-000000-010', title: '합성 TRD', repository: 'acme-orders', projectName: 'ACME', acceptanceCriteria: [{ acNumber: 'AC-01', content: 'x' }] }) });
  assert.ok(imported.ok);
  const key = imported.value.key;
  let match = await work.match(imported.value);
  assert.equal(match.state, 'suggested');
  assert.equal(match.candidates[0]!.candidate.name, 'acme-root', 'the Personal folder named acme-orders must never be offered for a TRD');
  assert.equal(match.candidates[0]!.module, 'acme-orders');

  // Confirm for this TRD only: the discovered repository is registered and marked Work.
  const confirmed = await work.map(key, { repositoryId: match.candidates[0]!.candidate.repositoryId, module: 'acme-orders', remember: false });
  assert.ok(confirmed.ok, confirmed.ok ? '' : confirmed.error);
  assert.equal(confirmed.value.local.repositoryIdentity, 'git.example.com/team/acme-root');
  assert.ok((await work.workProjects()).has(confirmed.value.local.projectId!));
  match = await work.match(confirmed.value);
  assert.equal(match.state, 'confirmed');
  assert.equal(Object.keys((await work.work.getMappings()).mappings).length, 0, '"this TRD only" must not remember a project mapping');

  // Manual override: another module.
  const override = await work.map(key, { projectId: confirmed.value.local.projectId, module: 'acme-api', remember: false });
  assert.ok(override.ok);
  assert.equal(override.value.local.module, 'acme-api');

  // Importing again (a refresh) keeps the mapping; no duplicate project is registered.
  const again = await work.importManual({ json: JSON.stringify({ trdNumber: 'TRD-000000-010', title: '합성 TRD', repository: 'acme-orders', projectName: 'ACME', acceptanceCriteria: [{ acNumber: 'AC-01', content: 'x' }] }) });
  assert.ok(again.ok);
  assert.equal(again.value.local.projectId, confirmed.value.local.projectId);
  assert.equal((await records.listProjects()).projects.length, 1);
  assert.equal((await work.match(again.value)).state, 'confirmed');

  // The folder moves away: Missing, never silently re-pointed.
  await rename(join(workScan, 'acme-root'), join(workScan, 'acme-root-moved'));
  assert.equal((await work.match((await work.get(key))!)).state, 'missing');
});

test('an exact Git remote match beats a remembered choice whose own remote is a different repository', () => {
  // The mirror was confirmed once for this external project; the TRD names the original repository.
  const mirror = candidate('acme-mirror', { projectId: 'p-mirror', modules: ['acme-api', 'acme-core'], remote: 'mirror.example.com/42/acme-mirror', identity: 'path:e:\\work\\acme-mirror' });
  const original = candidate('acme-orders', { projectId: 'p-orders', remote: 'git.example.com/acme/acme-orders', identity: 'git.example.com/acme/acme-orders' });
  const project = { id: 'acme/acme-orders', name: 'acme/acme-orders', repository: 'https://git.example.com/acme/acme-orders' };
  const result = matchRepository(input([mirror, original], { project, projectMapping: { projectId: 'p-mirror', module: null } }));
  assert.equal(result.state, 'suggested');
  assert.equal(result.candidates[0]!.candidate.name, 'acme-orders');
  assert.ok(!result.candidates.some(entry => entry.candidate.name === 'acme-mirror'), 'the contradicted memory still counted');
  // Without a remote to contradict it, the memory still suggests the mirror.
  const noRemote = matchRepository(input([{ ...mirror, remote: null }], { project, projectMapping: { projectId: 'p-mirror', module: null } }));
  assert.equal(noRemote.candidates[0]?.candidate.name, 'acme-mirror');
  assert.match(noRemote.candidates[0]!.reasons[0]!, /Previously connected/);
});

test('the Gradle root project name is read as data, shown beside the folder name and used as a name', async () => {
  const { gradleRootName } = await import('../lib/server/repos/metadata');
  const { repositoryLabel } = await import('../lib/work/matching');
  assert.equal(gradleRootName("rootProject.name = 'acme-root'\ninclude 'acme-api'\n"), 'acme-root');
  assert.equal(gradleRootName('rootProject.name = "acme-root"'), 'acme-root');
  assert.equal(gradleRootName("// rootProject.name = 'old'\nrootProject.name = 'acme-root'"), 'acme-root');
  assert.equal(gradleRootName('rootProject.name = file(".").name'), null, 'a computed name is not evaluated');
  assert.equal(gradleRootName("include 'acme-api'"), null);
  assert.equal(repositoryLabel('acme', 'acme-root'), 'acme · acme-root');
  assert.equal(repositoryLabel('acme-root', 'acme_root'), 'acme-root');
  assert.equal(repositoryLabel('acme', null), 'acme');
  // A TRD naming the build's name finds the folder that declares it.
  const folder = candidate('acme', { projectId: 'p-acme', aliases: ['acme-root'], buildName: 'acme-root' });
  const result = matchRepository(input([folder, UCM], { project: { name: 'acme-root' } }));
  assert.equal(result.state, 'suggested');
  assert.equal(result.candidates[0]!.candidate.name, 'acme');
  assert.match(result.candidates[0]!.reasons[0]!, /name matches acme-root/);
});

test('connecting a TRD to another repository unlinks the task of the old one, and keeps it for the same one', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'ax-remap-')));
  test.after(() => rm(home, { recursive: true, force: true }));
  const records = new WorkbenchStore(join(home, 'data'));
  const work = new WorkService(new WorkStore(join(home, 'data')), records);
  const roots = [join(home, 'acme-old'), join(home, 'acme-root')];
  for (const root of roots) await mkdir(root, { recursive: true });
  const [old, current] = await Promise.all(roots.map(async root => {
    const added = await records.addProject({ root });
    assert.ok(added.ok);
    await work.setProjectScope(added.value.id, true);
    return added.value;
  }));
  const imported = await work.importManual({ json: JSON.stringify({ trdNumber: 'TRD-000000-401', title: 'Synthetic', acceptanceCriteria: [{ acNumber: 'AC-01', content: 'x' }] }) });
  assert.ok(imported.ok);
  const key = imported.value.key;
  assert.ok((await work.map(key, { projectId: old!.id })).ok);
  const opened = await work.open(key);
  assert.ok(opened.ok);
  // Mapped again to the same repository: the task stays linked.
  assert.equal((await work.map(key, { projectId: old!.id })).ok && (await work.get(key))!.local.taskId, opened.value.taskId);
  const moved = await work.map(key, { projectId: current!.id });
  assert.ok(moved.ok);
  assert.equal(moved.value.local.taskId, null);
  assert.ok((await records.getTask(opened.value.taskId)).ok, 'the old task was deleted');
  const reopened = await work.open(key);
  assert.ok(reopened.ok);
  assert.equal(reopened.value.created, true);
  assert.equal((await records.getTask(reopened.value.taskId)).ok && (await records.getTask(reopened.value.taskId) as { ok: true; value: { projectId: string } }).value.projectId, current!.id);
});
