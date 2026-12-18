import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WorkbenchStore } from '../lib/server/store';
import { discoverRepositories, isInside, normalizeFolder, sameFolder, scanFolderRefusal } from '../lib/server/repos/discover';
import { gitDirectories, gradleModules, mavenModules, readRepositoryMetadata, remoteFromConfig, sanitizeRemote } from '../lib/server/repos/metadata';
import { RepositoryService } from '../lib/server/repos/repositories';
import { WorkService } from '../lib/server/work/service';
import { WorkStore } from '../lib/server/work/work-store';

/*
 * Local repository discovery and metadata. Every repository here is a synthetic folder
 * with a hand-written `.git` directory: no git command runs, and nothing outside the
 * temporary folder is read.
 */

const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-repos-')));
test.after(() => rm(base, { recursive: true, force: true }));
let counter = 0;

async function fakeRepo(root: string, options: { branch?: string; remote?: string; branches?: string[]; settings?: string; pom?: string; packageJson?: boolean } = {}): Promise<string> {
  await mkdir(join(root, '.git', 'refs', 'heads'), { recursive: true });
  await writeFile(join(root, '.git', 'HEAD'), `ref: refs/heads/${options.branch ?? 'main'}\n`);
  if (options.remote) await writeFile(join(root, '.git', 'config'), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${options.remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);
  for (const branch of options.branches ?? [options.branch ?? 'main']) {
    await mkdir(join(root, '.git', 'refs', 'heads', ...branch.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(root, '.git', 'refs', 'heads', ...branch.split('/')), '0'.repeat(40) + '\n');
  }
  if (options.settings !== undefined) await writeFile(join(root, 'settings.gradle'), options.settings);
  if (options.pom !== undefined) await writeFile(join(root, 'pom.xml'), options.pom);
  if (options.packageJson) await writeFile(join(root, 'package.json'), '{}');
  return root;
}

function folder(): string {
  return join(base, `scan-${counter += 1}`);
}

test('an empty folder has no repositories; a drive root, the home folder and relative paths are refused', async () => {
  const empty = folder();
  await mkdir(empty, { recursive: true });
  const report = await discoverRepositories([empty]);
  assert.deepEqual(report.repositories, []);
  assert.equal(report.complete, true);
  assert.match((await scanFolderRefusal('C:\\', 'win32') as { reason: string }).reason ?? '', /drive|exists/);
  assert.match((await scanFolderRefusal(base, process.platform, base) as { reason: string }).reason, /home folder is too broad/);
  assert.match((await scanFolderRefusal('relative/path') as { reason: string }).reason, /full path/);
  assert.match((await scanFolderRefusal('\\\\server\\share', 'win32') as { reason: string }).reason, /Network shares/);
  assert.match((await scanFolderRefusal(join(base, 'missing')) as { reason: string }).reason, /No folder exists/);
});

test('one, many, duplicate names, clones, nested repositories and worktrees are found; skipped folders are not walked', async () => {
  const scan = folder();
  await fakeRepo(join(scan, 'acme-root'), { remote: 'https://git.example.com/team/acme-root.git' });
  await fakeRepo(join(scan, 'clients', 'a', 'acme-root'), { remote: 'git@git.example.com:team/acme-root.git' });
  await fakeRepo(join(scan, 'clients', 'b', 'acme-root'), { remote: 'https://git.example.com/other/acme-root.git' });
  await fakeRepo(join(scan, 'acme-root', 'nested-lib'));
  await fakeRepo(join(scan, 'web', 'node_modules', 'some-package'));
  await fakeRepo(join(scan, 'web', 'build', 'generated'));
  // A linked worktree: `.git` is a file pointing at the main repository's worktree folder.
  const main = join(scan, 'acme-root', '.git');
  await mkdir(join(main, 'worktrees', 'feature'), { recursive: true });
  await writeFile(join(main, 'worktrees', 'feature', 'HEAD'), 'ref: refs/heads/feature/TRD-000000-001-login\n');
  await writeFile(join(main, 'worktrees', 'feature', 'commondir'), '../..\n');
  await mkdir(join(scan, 'acme-root-feature'), { recursive: true });
  await writeFile(join(scan, 'acme-root-feature', '.git'), `gitdir: ${join(main, 'worktrees', 'feature')}\n`);

  const report = await discoverRepositories([scan]);
  const roots = report.repositories.map(entry => entry.root.slice(scan.length + 1).replace(/\\/g, '/'));
  assert.deepEqual(roots.sort(), ['acme-root', 'acme-root-feature', 'acme-root/nested-lib', 'clients/a/acme-root', 'clients/b/acme-root']);
  const worktree = await readRepositoryMetadata(join(scan, 'acme-root-feature'));
  assert.equal(worktree?.worktree, true);
  assert.equal(worktree?.branch, 'feature/TRD-000000-001-login');
  assert.equal(worktree?.remote, 'git.example.com/team/acme-root', 'a worktree reads the remote from the common directory');
});

test('Gradle and Maven multi-module repositories list their modules from literal includes only', async () => {
  const scan = folder();
  const gradle = await fakeRepo(join(scan, 'acme-root'), { settings: "rootProject.name = 'acme-root'\ninclude 'acme-core', 'acme-orders'\ninclude(':acme-api')\ninclude ':services:acme-pfom'\n// include 'commented-out'\n" });
  const meta = await readRepositoryMetadata(gradle);
  assert.deepEqual(meta?.modules, ['acme-api', 'acme-core', 'acme-orders', 'services/acme-pfom']);
  assert.deepEqual(meta?.technologies, ['gradle']);
  assert.equal(meta?.modulesIncomplete, false);
  const maven = await fakeRepo(join(scan, 'acme-billing'), { pom: '<project><modules><module>ucm-api</module><module>ucm-batch</module><!-- <module>old</module> --></modules></project>', packageJson: true });
  const mavenMeta = await readRepositoryMetadata(maven);
  assert.deepEqual(mavenMeta?.modules, ['ucm-api', 'ucm-batch']);
  assert.deepEqual(mavenMeta?.technologies, ['maven', 'node']);
  // Computed module names are reported as unknown, never guessed.
  const dynamic = gradleModules("file('modules').eachDir { include it.name }\ninclude 'fixed'\n");
  assert.deepEqual(dynamic.modules, ['fixed']);
  assert.equal(dynamic.incomplete, true);
  assert.deepEqual(gradleModules("include '../escape', 'ok'").modules, ['ok']);
  assert.deepEqual(mavenModules('<module>../outside</module><module>inside</module>'), ['inside']);
});

test('remote metadata never keeps credentials, ports, query strings or local file remotes', () => {
  assert.equal(sanitizeRemote('https://user:s3cret-token@git.example.com:8443/team/acme-root.git?x=1#y'), 'git.example.com/team/acme-root');
  assert.equal(sanitizeRemote('git@git.example.com:team/acme-root.git'), 'git.example.com/team/acme-root');
  assert.equal(sanitizeRemote('ssh://git@git.example.com/team/acme-root'), 'git.example.com/team/acme-root');
  assert.equal(sanitizeRemote('file:///C:/repos/acme-root'), null);
  assert.equal(sanitizeRemote('C:\\repos\\acme-root'), null);
  assert.equal(remoteFromConfig('[remote "upstream"]\n url = https://a.example.com/x/y\n[remote "origin"]\n url = https://tok@b.example.com/team/z.git\n'), 'b.example.com/team/z');
});

test('Windows paths: case-insensitive comparison, trailing separators, and containment by separator', () => {
  assert.equal(normalizeFolder('E:\\Projects\\Acme-Root\\', 'win32'), 'e:\\projects\\acme-root');
  assert.equal(sameFolder('E:/Projects/acme-root', 'e:\\projects\\ACME-ROOT', 'win32'), true);
  assert.equal(isInside('E:\\Projects\\acme-root', 'E:\\Projects', 'win32'), true);
  assert.equal(isInside('E:\\Projects2\\acme-root', 'E:\\Projects', 'win32'), false, 'a sibling with the same prefix is outside');
  assert.equal(sameFolder('/srv/Repo', '/srv/repo', 'linux'), false);
});

test('Korean and space-containing paths are found and read', async () => {
  const scan = join(folder(), '회사 프로젝트');
  await fakeRepo(join(scan, '결제 서비스'), { branch: 'feature/TRD-000000-002' });
  const report = await discoverRepositories([scan]);
  assert.equal(report.repositories.length, 1);
  assert.match(report.repositories[0]!.root, /결제 서비스$/);
  assert.equal((await readRepositoryMetadata(report.repositories[0]!.root))?.branch, 'feature/TRD-000000-002');
});

test('links and junctions are never followed out of the scan folder', async () => {
  const outside = folder();
  await fakeRepo(join(outside, 'secret-repo'));
  const scan = folder();
  await mkdir(scan, { recursive: true });
  let linked = true;
  try {
    await symlink(outside, join(scan, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch {
    linked = false;
  }
  const report = await discoverRepositories([scan]);
  assert.deepEqual(report.repositories, [], 'a repository reached through a link was listed');
  // Windows creates a junction without elevation; elsewhere a directory symlink.
  assert.ok(linked, 'the link could not be created, so this test proved nothing');
});

test('cancelled discovery and the folder limit report an incomplete scan honestly', async () => {
  const scan = folder();
  for (let index = 0; index < 6; index += 1) await fakeRepo(join(scan, `repo-${index}`));
  const controller = new AbortController();
  controller.abort();
  const cancelled = await discoverRepositories([scan], { signal: controller.signal });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.complete, false);
  const limited = await discoverRepositories([scan], { limits: { folders: 3 } });
  assert.equal(limited.complete, false);
  assert.equal(limited.limit, 'folders');
  const deep = await discoverRepositories([scan], { limits: { depth: 0 } });
  assert.deepEqual(deep.repositories, [], 'depth 0 lists only the chosen folder itself');
});

test('a missing scan folder is refused without stopping the others', async () => {
  const scan = folder();
  await fakeRepo(join(scan, 'ok'));
  const report = await discoverRepositories([join(base, 'gone'), scan]);
  assert.equal(report.repositories.length, 1);
  assert.equal(report.refused.length, 1);
});

async function services() {
  const home = join(base, `home-${counter += 1}`);
  const records = new WorkbenchStore(home);
  const repos = new RepositoryService(home, records);
  const work = new WorkService(new WorkStore(home), records);
  work.repositories = repos;
  return { home, records, repos, work };
}

test('the index keeps Work and Personal apart and stores no credentials', async () => {
  const { home, repos } = await services();
  const workScan = folder();
  const personalScan = folder();
  await fakeRepo(join(workScan, 'acme-root'), { remote: 'https://user:s3cret@git.example.com/team/acme-root.git' });
  await fakeRepo(join(personalScan, 'my-blog'));
  assert.ok((await repos.addScanFolder(workScan, 'work')).ok);
  assert.ok((await repos.addScanFolder(personalScan, 'personal')).ok);
  assert.equal((await repos.addScanFolder(workScan, 'personal')).ok, false, 'one folder cannot be both');
  // The same folder typed in other letter case: on a case-insensitive file system (Windows,
  // macOS by default) it resolves to the folder already listed; on a case-sensitive one it
  // does not exist. Either way it is never listed twice.
  const caseInsensitive = existsSync(workScan.toUpperCase());
  assert.equal((await repos.addScanFolder(workScan.toUpperCase(), 'work')).ok, caseInsensitive);
  assert.ok((await repos.discover('work')).ok);
  assert.ok((await repos.discover('personal')).ok);
  const work = await repos.rows('work', () => false);
  const personal = await repos.rows('personal', () => true);
  assert.deepEqual(work.rows.map(row => row.name), ['acme-root']);
  assert.deepEqual(personal.rows.map(row => row.name), ['my-blog']);
  const stored = await readFile(join(home, 'repositories.json'), 'utf8');
  assert.doesNotMatch(stored, /s3cret|user:/, 'a credential reached the index');
  assert.equal((await repos.read()).scanFolders.length, 2);
});

test('connecting a discovered repository registers it once; a repeated scan does not duplicate it', async () => {
  const { repos, records } = await services();
  const scan = folder();
  await fakeRepo(join(scan, 'acme-root'));
  await repos.addScanFolder(scan, 'work');
  await repos.discover('work');
  await repos.discover('work');
  const index = await repos.read();
  assert.equal(index.repositories.length, 1);
  const first = await repos.connect(index.repositories[0]!.id, 'work', () => true);
  const second = await repos.connect(index.repositories[0]!.id, 'work', () => true);
  assert.ok(first.ok && second.ok);
  assert.equal(first.value.id, second.value.id);
  assert.equal((await records.listProjects()).projects.length, 1);
  assert.equal((await repos.connect(index.repositories[0]!.id, 'personal', () => true)).ok, false, 'a Work repository cannot be connected from Personal mode');
});

test('a discovered repository whose folder is gone can be removed from the list; one still on disk cannot', async () => {
  const { repos } = await services();
  const scan = folder();
  const gone = await fakeRepo(join(scan, 'gone-repo'));
  await fakeRepo(join(scan, 'kept-repo'));
  await repos.addScanFolder(scan, 'work');
  await repos.discover('work');
  const byName = async (name: string) => (await repos.read()).repositories.find(entry => entry.name === name)!;
  const kept = await byName('kept-repo');
  const missing = await byName('gone-repo');

  const refused = await repos.forgetMissing(kept.id, 'work');
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.status, 409, 'a folder that still exists is not removed');

  await rm(gone, { recursive: true, force: true });
  assert.equal((await repos.forgetMissing(missing.id, 'personal')).ok, false, 'another mode cannot remove a Work entry');
  assert.equal((await repos.forgetMissing(42, 'work')).ok, false);
  assert.ok((await repos.forgetMissing(missing.id, 'work')).ok);
  const after = await repos.read();
  assert.deepEqual(after.repositories.map(entry => entry.name), ['kept-repo']);
  assert.equal(after.scanFolders.length, 1, 'the scan folder stays');
  assert.ok(existsSync(join(scan, 'kept-repo')), 'nothing on disk is touched');
  const again = await repos.forgetMissing(missing.id, 'work');
  assert.equal(!again.ok && again.status, 404);
});

// ---- review findings (V2.6): mode leaks, half-registered projects, links out ----

test('a folder registered as Personal is never offered, shown or moved by a Work scan', async () => {
  const { records, repos, work } = await services();
  const scan = folder();
  const root = await fakeRepo(join(scan, 'acme-lib'));
  const personal = await records.addProject({ name: 'acme-lib', root });
  assert.ok(personal.ok);
  await repos.addScanFolder(scan, 'work');
  await repos.discover('work');
  const workProjects = await work.workProjects();
  const { rows, candidates } = await repos.rows('work', id => workProjects.has(id));
  assert.equal(rows.length, 0, 'a Personal project leaked into the Work list');
  assert.equal(candidates.length, 0, 'a Personal project was offered for a TRD');
  const id = (await repos.read()).repositories[0]!.id;
  const refused = await repos.connect(id, 'work', projectId => workProjects.has(projectId));
  assert.equal(refused.ok, false);
  const imported = await work.importManual({ json: JSON.stringify({ trdNumber: 'TRD-000000-020', title: 'Synthetic', acceptanceCriteria: [{ acNumber: 'AC-01', content: 'x' }] }) });
  assert.ok(imported.ok);
  const mapped = await work.map(imported.value.key, { repositoryId: id });
  assert.equal(mapped.ok, false);
  assert.equal((await work.workProjects()).size, 0, 'the Personal project was moved to Work without consent');
});

test('a refused map of a discovered repository registers nothing', async () => {
  const { records, repos, work } = await services();
  const scan = folder();
  await fakeRepo(join(scan, 'acme-root'), { settings: "include 'acme-ghost'\n" });
  await repos.addScanFolder(scan, 'work');
  await repos.discover('work');
  const imported = await work.importManual({ json: JSON.stringify({ trdNumber: 'TRD-000000-021', title: 'Synthetic', acceptanceCriteria: [{ acNumber: 'AC-01', content: 'x' }] }) });
  assert.ok(imported.ok);
  const mapped = await work.map(imported.value.key, { repositoryId: (await repos.read()).repositories[0]!.id, module: 'acme-ghost' });
  assert.equal(mapped.ok, false, 'a module folder that does not exist must be refused');
  assert.equal((await records.listProjects()).projects.length, 0, 'the refused repository was left registered (as Personal)');
});

test('a .git file never leads to a network share or device path; no credential survives a scheme-less remote', async () => {
  for (const target of ['\\\\host\\share\\repo.git', '//host/share/repo.git', '\\\\?\\C:\\x', '\\\\.\\pipe\\x']) {
    const root = join(base, `worktree-${counter += 1}`);
    await mkdir(root, { recursive: true });
    await writeFile(join(root, '.git'), `gitdir: ${target}\n`);
    assert.equal(await gitDirectories(root), null, `followed ${target}`);
  }
  assert.equal(sanitizeRemote('alice:s3cret@github.com/org/repo.git'), null);
  assert.equal(sanitizeRemote('git@github.com:org/repo.git'), 'github.com/org/repo');
});

test('a folder that contains the home folder is refused like the home folder itself', async () => {
  const home = join(base, 'parent', 'me');
  await mkdir(home, { recursive: true });
  assert.match((await scanFolderRefusal(join(base, 'parent'), process.platform, home) as { reason: string }).reason, /home folder is too broad/);
  assert.ok('folder' in (await scanFolderRefusal(join(home), process.platform, join(base, 'elsewhere-home'))));
});

test('metadata carries the Gradle root project name, and discovery keeps it in the index', async () => {
  const scan = folder();
  const root = await fakeRepo(join(scan, 'acme'), { settings: "rootProject.name = 'acme-root'\ninclude 'acme-api'\n" });
  assert.equal((await readRepositoryMetadata(root))!.buildName, 'acme-root');
  const { repos } = await services();
  await repos.addScanFolder(scan, 'work');
  await repos.discover('work');
  const { rows, candidates } = await repos.rows('work', () => false);
  assert.equal(rows[0]!.buildName, 'acme-root');
  assert.deepEqual(candidates[0]!.aliases, ['acme-root']);
});
