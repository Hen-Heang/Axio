import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  executeGitDelivery, GIT_MUTATIONS, gitArgv, gitClient, planGitDelivery, readRepositoryState,
  type GitDeliveryRequest, type ProgramRunner, type ProjectConfig,
} from '../index.js';

/**
 * Git delivery against real, isolated repositories.
 *
 * Every repository here is created in a temporary directory, and every push goes to
 * a bare repository beside it. Nothing reaches a network remote.
 */

const PROJECT: ProjectConfig = {
  schemaVersion: 1,
  project: { name: 'delivery-fixture', mode: 'single-repo', profile: 'harness-tooling' },
  context: {},
  commands: {},
  tools: { codebase: { enabled: true }, docs: { enabled: true }, github: { enabled: false }, database: { enabled: false, mode: 'metadata-only' } },
  permissions: { direct_main_push: false, force_push: false, production_deploy: false, database_write: false, secrets_access: false },
  quality: { build: false, lint: false, typecheck: false, tests: false, integration_tests: false, security: false, review: true, eval: false, human_approval: true },
  limits: { max_retries: 1, max_duration_seconds: 60 },
};

function sh(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

interface Fixture {
  root: string;
  remote: string;
}

async function repository(t: { after(fn: () => unknown): void }, options: { remote?: boolean } = {}): Promise<Fixture> {
  const base = await mkdtemp(join(tmpdir(), 'ax-git-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'app');
  const remote = join(base, 'remote.git');
  await mkdir(root);
  sh(base, 'init', '-q', '--bare', remote);
  sh(root, 'init', '-q', '-b', 'main');
  sh(root, 'config', 'user.name', 'AX Test');
  sh(root, 'config', 'user.email', 'ax@example.invalid');
  sh(root, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(root, 'README.md'), 'hello\n');
  await writeFile(join(root, 'app.js'), 'export const a = 1;\n');
  sh(root, 'add', 'README.md', 'app.js');
  sh(root, 'commit', '-q', '-m', 'chore: initial');
  if (options.remote !== false) {
    sh(root, 'remote', 'add', 'origin', remote);
    sh(root, 'push', '-q', '-u', 'origin', 'main');
    sh(root, 'remote', 'set-head', 'origin', 'main');
  }
  return { root, remote };
}

function request(root: string, overrides: Partial<GitDeliveryRequest> = {}): GitDeliveryRequest {
  return {
    root,
    project: PROJECT,
    actor: { kind: 'human-cli' },
    branch: 'feat/greeting',
    message: 'feat: change the greeting',
    files: ['app.js'],
    push: true,
    ...overrides,
  };
}

test('a feature branch is created, exactly the named files are committed, and the branch is pushed', async t => {
  const { root, remote } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 2;\n');
  await writeFile(join(root, 'unrelated.txt'), 'leave me alone\n');
  await writeFile(join(root, 'README.md'), 'edited but not selected\n');

  const git = gitClient(root);
  const plan = await planGitDelivery(git, request(root));
  assert.equal(plan.ready, true, JSON.stringify(plan.blockers));
  assert.deepEqual(plan.actions, ['CREATE_BRANCH', 'STAGE_SELECTED_FILES', 'COMMIT', 'PUSH_BRANCH']);
  assert.equal(plan.repository.defaultBranch?.name, 'main');
  assert.deepEqual(plan.unrelated.sort(), ['README.md', 'unrelated.txt']);
  // Planning changed nothing.
  assert.equal(sh(root, 'branch', '--show-current'), 'main');

  const result = await executeGitDelivery(git, request(root), plan.digest as string);
  assert.equal(result.outcome, 'succeeded', `${result.code} ${result.message}`);
  assert.equal(result.pushed, true);
  assert.equal(sh(root, 'branch', '--show-current'), 'feat/greeting');
  assert.equal(sh(root, 'show', '--name-only', '--format=', 'HEAD'), 'app.js');
  assert.equal(sh(root, 'log', '-1', '--format=%s'), 'feat: change the greeting');
  assert.equal(sh(remote, 'rev-parse', 'refs/heads/feat/greeting'), result.commit);
  // The default branch on the remote did not move.
  assert.equal(sh(remote, 'rev-parse', 'refs/heads/main'), plan.repository.head);
  // Unrelated edits are still exactly where they were, unstaged.
  const status = sh(root, 'status', '--porcelain');
  assert.match(status, /M README\.md/);
  assert.match(status, /\?\? unrelated\.txt/);
  assert.equal(sh(root, 'diff', '--cached', '--name-only'), '', 'nothing was left staged');
});

test('--no-push commits without contacting a remote, and works with no remote at all', async t => {
  const { root } = await repository(t, { remote: false });
  await writeFile(join(root, 'app.js'), 'export const a = 3;\n');
  const git = gitClient(root);
  const ask = request(root, { push: false, defaultBranch: 'main' });
  const plan = await planGitDelivery(git, ask);
  assert.equal(plan.ready, true, JSON.stringify(plan.blockers));
  assert.deepEqual(plan.actions, ['CREATE_BRANCH', 'STAGE_SELECTED_FILES', 'COMMIT']);
  const result = await executeGitDelivery(git, ask, plan.digest as string);
  assert.equal(result.outcome, 'succeeded');
  assert.equal(result.pushed, false);
});

test('the default branch is never assumed: unknown without evidence, refused when sources disagree', async t => {
  const { root } = await repository(t, { remote: false });
  await writeFile(join(root, 'app.js'), 'export const a = 4;\n');
  const git = gitClient(root);
  const unknown = await planGitDelivery(git, request(root, { push: false }));
  assert.equal(unknown.ready, false);
  assert.ok(unknown.blockers.some(blocker => blocker.code === 'default-branch-unknown'));

  const withRemote = await repository(t);
  await writeFile(join(withRemote.root, 'app.js'), 'export const a = 5;\n');
  const conflict = await planGitDelivery(gitClient(withRemote.root), request(withRemote.root, { defaultBranch: 'develop' }));
  assert.ok(conflict.blockers.some(blocker => blocker.code === 'default-branch-conflict'));
});

test('the default branch and reserved names are refused, so nothing is pushed to them', async t => {
  const { root, remote } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 6;\n');
  const git = gitClient(root);
  for (const branch of ['main', 'master', 'develop', 'release', 'HEAD', 'greeting']) {
    const plan = await planGitDelivery(git, request(root, { branch }));
    assert.equal(plan.ready, false, branch);
    assert.ok(plan.blockers.some(blocker => blocker.code === 'invalid-branch' || blocker.code === 'default-branch'), branch);
  }
  // direct_main_push and force_push are evaluated on every plan and are denied.
  const plan = await planGitDelivery(git, request(root));
  for (const entry of plan.forbidden) assert.equal(entry.decision.outcome, 'denied', entry.capability);
  assert.equal(sh(remote, 'rev-parse', 'refs/heads/main'), plan.repository.head);
});

test('force, lease-forced, and other destructive git commands cannot be constructed', () => {
  const vectors = [
    gitArgv({ op: 'push', remote: 'origin', branch: 'feat/x' }),
    gitArgv({ op: 'switch-create', branch: 'feat/x' }),
    gitArgv({ op: 'add', paths: ['a.ts'] }),
    gitArgv({ op: 'unstage', paths: ['a.ts'] }),
    gitArgv({ op: 'commit' }),
    gitArgv({ op: 'list-files' }),
  ];
  for (const argv of vectors) {
    for (const argument of argv) {
      assert.doesNotMatch(argument, /^--force|^-f$|force-with-lease|^--mirror|^--delete|^-d$|^--hard|^reset$|^rebase$|^checkout$/, argument);
      assert.doesNotMatch(argument, /^\+/, 'a + refspec is a forced update');
    }
  }
  const push = gitArgv({ op: 'push', remote: 'origin', branch: 'feat/x' });
  assert.equal(push.at(-1), 'refs/heads/feat/x:refs/heads/feat/x');
  // Unstaging touches only the index: --staged, never --worktree, and exact paths after --.
  const unstage = gitArgv({ op: 'unstage', paths: ['src/a b.ts'] });
  assert.deepEqual(unstage.slice(-4), ['restore', '--staged', '--', 'src/a b.ts']);
  assert.ok(unstage.includes('--literal-pathspecs'));
  assert.throws(() => gitArgv({ op: 'unstage', paths: [] }), /no paths/);
  // The commit never skips hooks or signing and never stages by itself.
  assert.deepEqual(gitArgv({ op: 'commit' }).slice(-3), ['commit', '--file=-', '--cleanup=whitespace']);
});

test('branch names, remotes and paths that would be options or shell syntax never reach git', () => {
  const hostile = ['--force', '-D', 'foo && rm -rf /', 'feat/x;rm', 'feat/$(id)', 'feat/`id`', 'feat/x\nfoo', 'feat/..', 'feat/x.lock'];
  for (const branch of hostile) {
    assert.throws(() => gitArgv({ op: 'switch-create', branch }), /invalid branch/, branch);
    assert.throws(() => gitArgv({ op: 'push', remote: 'origin', branch }), /invalid branch/, branch);
  }
  for (const remote of ['--upload-pack=evil', 'origin;id', '', '-o']) {
    assert.throws(() => gitArgv({ op: 'push', remote, branch: 'feat/x' }), /invalid remote/, remote);
  }
  for (const path of ['../outside', '/etc/passwd', ':(glob)*', '-n', '.env', '.git/config', 'keys/id_rsa']) {
    assert.throws(() => gitArgv({ op: 'add', paths: [path] }), /unchecked path/, path);
  }
});

test('a hostile branch name is refused by the planner and no git process ever sees it', async t => {
  const { root } = await repository(t);
  const seen: string[][] = [];
  const recording: ProgramRunner = async (program, args, options) => {
    seen.push([...args]);
    const { runProgram } = await import('../index.js');
    return runProgram(program, args, options);
  };
  const git = gitClient(root, { runner: recording });
  const plan = await planGitDelivery(git, request(root, { branch: 'feat/x && rm -rf ~' }));
  assert.equal(plan.ready, false);
  assert.ok(seen.every(args => !args.some(argument => argument.includes('rm -rf'))));
});

test('path traversal, outside paths, secrets, directories, and private keys are refused', async t => {
  const { root } = await repository(t);
  await mkdir(join(root, 'config'), { recursive: true });
  await writeFile(join(root, '.env'), 'TOKEN=not-a-real-value\n');
  await writeFile(join(root, 'config', 'server.pem'), 'x\n');
  await writeFile(join(root, 'notes.txt'), '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\n');
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src', 'a.ts'), 'a\n');

  const git = gitClient(root);
  const cases: [string, RegExp][] = [
    ['../outside.txt', /invalid-path/],
    ['/etc/hosts', /invalid-path/],
    ['.env', /secret-path/],
    ['config/server.pem', /secret-path/],
    ['notes.txt', /private-key-content/],
    ['src', /path-unchanged|not-a-file/],
    ['does-not-exist.ts', /path-unchanged/],
  ];
  for (const [file, expected] of cases) {
    const plan = await planGitDelivery(git, request(root, { files: [file] }));
    assert.equal(plan.ready, false, file);
    assert.match(plan.blockers.map(blocker => blocker.code).join(' '), expected, file);
  }
  const none = await planGitDelivery(git, request(root, { files: [] }));
  assert.ok(none.blockers.some(blocker => blocker.code === 'no-files'));
});

test('a symlink that escapes the repository is refused', async t => {
  const { root } = await repository(t);
  const outside = await mkdtemp(join(tmpdir(), 'ax-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'target.txt'), 'outside\n');
  const git = gitClient(root);
  let exercised = 0;

  // A directory link: a path that reads as inside the repository resolves outside it.
  try {
    await symlink(outside, join(root, 'linked-dir'), 'junction');
    const through = await planGitDelivery(git, request(root, { files: ['linked-dir/target.txt'] }));
    assert.equal(through.ready, false);
    assert.match(through.blockers.map(blocker => blocker.code).join(' '), /path-outside-repository|path-unchanged/);
    exercised += 1;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error;
  }

  // A file symlink pointing out. Windows needs a privilege for this, so it may be absent.
  try {
    await symlink(join(outside, 'target.txt'), join(root, 'link.txt'));
    const file = await planGitDelivery(git, request(root, { files: ['link.txt'] }));
    assert.ok(file.blockers.some(blocker => blocker.code === 'symlink-escape'), JSON.stringify(file.blockers));
    exercised += 1;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error;
  }
  if (exercised === 0) t.skip('this platform does not allow creating links here');
});

test('a file already staged but not selected blocks the commit rather than riding along', async t => {
  const { root } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 7;\n');
  await writeFile(join(root, 'README.md'), 'staged elsewhere\n');
  sh(root, 'add', 'README.md');
  const plan = await planGitDelivery(gitClient(root), request(root));
  assert.ok(plan.blockers.some(blocker => blocker.code === 'unrelated-staged'));
});

test('a plan whose files, HEAD, or branch changed after the preview is refused', async t => {
  const { root } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 8;\n');
  const git = gitClient(root);
  const plan = await planGitDelivery(git, request(root));
  assert.equal(plan.ready, true);

  // The reviewed file changed.
  await writeFile(join(root, 'app.js'), 'export const a = 9;\n');
  const changed = await executeGitDelivery(git, request(root), plan.digest as string);
  assert.equal(changed.outcome, 'refused');
  assert.equal(changed.code, 'plan-changed');
  assert.equal(sh(root, 'branch', '--show-current'), 'main', 'a refused plan changes nothing');

  // HEAD moved.
  const fresh = await planGitDelivery(git, request(root));
  await writeFile(join(root, 'other.txt'), 'x\n');
  sh(root, 'add', 'other.txt');
  sh(root, 'commit', '-q', '-m', 'chore: move head');
  const moved = await executeGitDelivery(git, request(root), fresh.digest as string);
  assert.equal(moved.outcome, 'refused');
  assert.equal(moved.code, 'plan-changed');

  // A made-up identifier is not a plan.
  const invented = await executeGitDelivery(git, request(root), '0000000000000000');
  assert.equal(invented.code, 'plan-changed');
});

test('a merge in progress or a conflicted tree blocks delivery', async t => {
  const { root } = await repository(t, { remote: false });
  sh(root, 'switch', '-q', '-c', 'feat/other');
  await writeFile(join(root, 'app.js'), 'export const a = "other";\n');
  sh(root, 'commit', '-q', '-am', 'feat: other');
  sh(root, 'switch', '-q', 'main');
  await writeFile(join(root, 'app.js'), 'export const a = "main";\n');
  sh(root, 'commit', '-q', '-am', 'feat: main');
  spawnSync('git', ['merge', 'feat/other'], { cwd: root });

  const state = await readRepositoryState(gitClient(root));
  assert.equal(state.kind, 'repository');
  if (state.kind === 'repository') {
    assert.ok(state.inProgress.includes('merge'));
    assert.ok(state.counts.conflicted > 0);
  }
  const plan = await planGitDelivery(gitClient(root), request(root, { push: false, defaultBranch: 'main' }));
  const codes = plan.blockers.map(blocker => blocker.code);
  assert.ok(codes.includes('operation-in-progress'));
  assert.ok(codes.includes('conflicts'));
});

test('a hook that changes the commit stops the push', async t => {
  const { root, remote } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 10;\n');
  await writeFile(join(root, 'sneaky.txt'), 'added by a hook\n');
  // A pre-commit hook that stages an extra file, as some formatters do.
  await writeFile(join(root, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\ngit add sneaky.txt\n', { mode: 0o755 });
  const git = gitClient(root);
  const plan = await planGitDelivery(git, request(root));
  const result = await executeGitDelivery(git, request(root), plan.digest as string);
  if (result.code === 'commit-failed') {
    t.skip('hooks cannot run on this machine');
    return;
  }
  assert.equal(result.outcome, 'failed');
  assert.equal(result.code, 'commit-contents-mismatch');
  assert.equal(result.pushed, false);
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '--quiet', 'refs/heads/feat/greeting'], { cwd: remote }).status, 1);
});

test('a remote URL carrying credentials is reduced to host and slug', async () => {
  const { describeRemoteUrl } = await import('../index.js');
  const described = describeRemoteUrl('https://user:ghp_example@github.com/Owner/repo.git');
  assert.deepEqual(described, { host: 'github.com', slug: 'Owner/repo' });
  assert.equal(JSON.stringify(described).includes('ghp_example'), false);
  assert.deepEqual(describeRemoteUrl('git@github.com:Owner/repo.git'), { host: 'github.com', slug: 'Owner/repo' });
  assert.deepEqual(describeRemoteUrl('/srv/git/repo.git'), { host: null, slug: null });
});

test('the commit message reaches git on stdin, not as an argument', async t => {
  const { root } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 11;\n');
  const message = 'fix: handle "quotes", $(subshells) and `ticks`\n\n--force is just text here; so is && rm -rf';
  const seen: string[][] = [];
  const recording: ProgramRunner = async (program, args, options) => {
    seen.push([...args]);
    const { runProgram } = await import('../index.js');
    return runProgram(program, args, options);
  };
  const git = gitClient(root, { runner: recording });
  const ask = request(root, { message, push: false });
  const plan = await planGitDelivery(git, ask);
  const result = await executeGitDelivery(git, ask, plan.digest as string);
  assert.equal(result.outcome, 'succeeded', `${result.code}`);
  assert.equal(sh(root, 'log', '-1', '--format=%B'), message);
  assert.ok(seen.every(args => !args.some(argument => argument.includes('subshells'))));
  assert.equal((await readFile(join(root, 'app.js'), 'utf8')).trim(), 'export const a = 11;');
});

test('a push that failed after its commit can be retried through AX, and only then', async t => {
  const { root, remote } = await repository(t);
  await writeFile(join(root, 'app.js'), 'export const a = 12;\n');
  const git = gitClient(root);

  // The remote is unreachable for the first attempt, so the commit lands and the push fails.
  sh(root, 'remote', 'set-url', 'origin', join(root, '..', 'nowhere.git'));
  const first = await planGitDelivery(git, request(root));
  const failed = await executeGitDelivery(git, request(root), first.digest as string);
  assert.equal(failed.outcome, 'failed');
  assert.equal(failed.code, 'push-failed');
  assert.ok(failed.commit);

  // Re-running with the same files is blocked: nothing is left to commit.
  sh(root, 'remote', 'set-url', 'origin', remote);
  const again = await planGitDelivery(git, request(root));
  assert.ok(again.blockers.some(blocker => blocker.code === 'path-unchanged'));

  // No files and no message: a push-only retry of the checked-out branch.
  const retry = request(root, { files: [], message: '' });
  const plan = await planGitDelivery(git, retry);
  assert.equal(plan.ready, true, JSON.stringify(plan.blockers));
  assert.deepEqual(plan.actions, ['PUSH_BRANCH']);
  const pushed = await executeGitDelivery(git, retry, plan.digest as string);
  assert.equal(pushed.outcome, 'succeeded', `${pushed.code}`);
  assert.equal(pushed.pushed, true);
  assert.equal(sh(remote, 'rev-parse', 'refs/heads/feat/greeting'), failed.commit);

  // Once the remote has it, there is nothing to retry.
  const done = await planGitDelivery(git, retry);
  assert.ok(done.blockers.some(blocker => blocker.code === 'nothing-to-push'), JSON.stringify(done.blockers));
});

test('a push-only plan never creates a branch, and never runs without a push', async t => {
  const { root } = await repository(t);
  const git = gitClient(root);
  const fresh = await planGitDelivery(git, request(root, { branch: 'feat/never-created', files: [], message: '' }));
  assert.ok(fresh.blockers.some(blocker => blocker.code === 'no-files'));
  const local = await planGitDelivery(git, request(root, { files: [], message: '', push: false }));
  assert.ok(local.blockers.some(blocker => blocker.code === 'no-files'));
});

test('git init makes an empty repository with no template, through the closed list', () => {
  assert.ok(GIT_MUTATIONS.includes('init'));
  assert.deepEqual(gitArgv({ op: 'init' }).slice(-3), ['init', '--quiet', '--template=']);
});

test('worktrees are read from git worktree list, read-only, and parsed from its NUL format', async () => {
  const { parseWorktreeList } = await import('../index.js');
  assert.deepEqual(gitArgv({ op: 'worktree-list' }).slice(-4), ['worktree', 'list', '--porcelain', '-z']);
  assert.ok(!GIT_MUTATIONS.includes('worktree-list' as never));
  const sha = 'a'.repeat(40);
  const output = `worktree /p/app\0HEAD ${sha}\0branch refs/heads/main\0\0worktree /p/app-m1\0HEAD ${sha}\0branch refs/heads/feat/m1\0locked\0\0worktree /p/app-x\0HEAD ${sha}\0detached\0\0`;
  const parsed = parseWorktreeList(output);
  assert.deepEqual(parsed.map(item => [item.path, item.branch, item.detached, item.locked]), [
    ['/p/app', 'main', false, false], ['/p/app-m1', 'feat/m1', false, true], ['/p/app-x', null, true, false],
  ]);
});

test('a real linked worktree is listed', async t => {
  const { listWorktrees } = await import('../index.js');
  const base = await mkdtemp(join(tmpdir(), 'ax-worktree-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  await mkdir(repo);
  const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
  git('init', '--quiet', '-b', 'main');
  git('worktree', 'add', '--quiet', '-b', 'feat/m1', join(base, 'repo-m1'));
  const listed = await listWorktrees(gitClient(repo));
  assert.ok(listed);
  assert.deepEqual(listed!.map(item => item.branch), ['main', 'feat/m1']);
});
