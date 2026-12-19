import { checkBranchName, checkRemoteName, checkRepositoryPath, checkSha } from '../delivery/validate.js';

/**
 * Every git invocation the harness can make, and nothing else.
 *
 * A caller names an operation; it never supplies arguments. The argument vector is
 * built here from a closed union, so there is no way to reach `git push --force`,
 * `git reset --hard`, `git checkout -- <file>`, a rebase, a branch deletion, or any
 * other command from outside this file, because none of them is an operation.
 *
 * Values that do reach an argument — a branch, a remote, a path, a SHA — are
 * validated again here even though the planner already checked them. This is the
 * last point before a process, and it throws rather than builds a vector around a
 * value it would not accept, so a bug above cannot turn into an option below.
 */

export type GitQuery =
  | { op: 'toplevel' }
  | { op: 'git-dir' }
  | { op: 'head' }
  | { op: 'current-branch' }
  | { op: 'remotes' }
  | { op: 'remote-url'; remote: string }
  | { op: 'remote-head'; remote: string }
  | { op: 'remote-mirror'; remote: string }
  | { op: 'status' }
  | { op: 'status-branch' }
  | { op: 'staged' }
  | { op: 'diff'; path: string; cached?: boolean }
  | { op: 'diff-untracked'; path: string }
  | { op: 'branch-sha'; branch: string }
  | { op: 'check-ref-format'; branch: string }
  | { op: 'remote-branch'; remote: string; branch: string }
  | { op: 'is-ancestor'; commit: string; branch: string }
  | { op: 'commit-files'; commit: string }
  | { op: 'list-files' }
  | { op: 'worktree-list' };

export type GitMutation =
  | { op: 'switch-create'; branch: string }
  | { op: 'add'; paths: readonly string[] }
  | { op: 'unstage'; paths: readonly string[] }
  | { op: 'commit' }
  | { op: 'push'; remote: string; branch: string }
  | { op: 'init' };

export type GitOperation = GitQuery | GitMutation;

export const GIT_MUTATIONS: readonly GitMutation['op'][] = ['switch-create', 'add', 'unstage', 'commit', 'push', 'init'];

/**
 * Options applied to every invocation.
 *
 * `core.fsmonitor=false` stops a repository's own configuration from starting a
 * program when status is read. `--literal-pathspecs` makes every path mean exactly
 * that file, so `*` or `:(glob)` in a name is never expanded into more files than
 * were named. `core.quotepath=off` keeps non-ASCII names readable in `-z` output.
 */
const GLOBAL = ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=off'];

function branch(value: string): string {
  const checked = checkBranchName(value);
  if (!checked.ok) throw new Error(`Refusing to build a git command around an invalid branch (${checked.issue}).`);
  return checked.value;
}

function remote(value: string): string {
  const checked = checkRemoteName(value);
  if (!checked.ok) throw new Error(`Refusing to build a git command around an invalid remote (${checked.issue}).`);
  return checked.value;
}

function sha(value: string): string {
  const checked = checkSha(value);
  if (!checked.ok) throw new Error('Refusing to build a git command around an invalid commit.');
  return checked.value;
}

function path(value: string): string {
  // Paths are already normalized to forward slashes, so no platform rewriting applies.
  const checked = checkRepositoryPath(value, 'linux');
  if (!checked.ok || checked.value !== value) {
    throw new Error(`Refusing to build a git command around an unchecked path (${checked.ok ? 'not normalized' : checked.issue}).`);
  }
  return value;
}

/** The exact argument vector for one operation. */
export function gitArgv(operation: GitOperation): string[] {
  switch (operation.op) {
    case 'toplevel': return [...GLOBAL, 'rev-parse', '--show-toplevel'];
    case 'git-dir': return [...GLOBAL, 'rev-parse', '--absolute-git-dir'];
    case 'head': return [...GLOBAL, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'];
    case 'current-branch': return [...GLOBAL, 'symbolic-ref', '--quiet', '--short', 'HEAD'];
    case 'remotes': return [...GLOBAL, 'remote'];
    case 'remote-url': return [...GLOBAL, 'remote', 'get-url', '--push', remote(operation.remote)];
    case 'remote-head':
      return [...GLOBAL, 'symbolic-ref', '--quiet', `refs/remotes/${remote(operation.remote)}/HEAD`];
    case 'remote-mirror':
      return [...GLOBAL, 'config', '--get', `remote.${remote(operation.remote)}.mirror`];
    case 'status': return [...GLOBAL, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'];
    // Branch, upstream, ahead/behind and each path's index and work-tree state, read-only.
    case 'status-branch': return [...GLOBAL, 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames'];
    case 'staged': return [...GLOBAL, 'diff', '--cached', '--name-only', '-z', '--no-renames'];
    case 'diff': return [
      ...GLOBAL, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--unified=3',
      ...(operation.cached ? ['--cached'] : []), '--', path(operation.path),
    ];
    case 'diff-untracked': return [
      ...GLOBAL, 'diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--unified=3',
      '--', '/dev/null', path(operation.path),
    ];
    case 'branch-sha':
      return [...GLOBAL, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch(operation.branch)}^{commit}`];
    case 'check-ref-format': return [...GLOBAL, 'check-ref-format', '--branch', branch(operation.branch)];
    case 'remote-branch':
      return [...GLOBAL, 'ls-remote', '--heads', remote(operation.remote), `refs/heads/${branch(operation.branch)}`];
    case 'is-ancestor':
      return [...GLOBAL, 'merge-base', '--is-ancestor', sha(operation.commit), `refs/heads/${branch(operation.branch)}`];
    case 'commit-files':
      return [...GLOBAL, 'diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', '--no-renames', sha(operation.commit)];
    // Tracked and untracked files, without what .gitignore excludes. Paths only; no contents.
    case 'list-files': return [...GLOBAL, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'];
    // The repository's working trees, read from its own metadata; nothing is changed.
    case 'worktree-list': return [...GLOBAL, 'worktree', 'list', '--porcelain', '-z'];
    case 'switch-create': return [...GLOBAL, 'switch', '--create', branch(operation.branch)];
    case 'add': {
      if (operation.paths.length === 0) throw new Error('Refusing to build git add with no paths.');
      return [...GLOBAL, 'add', '--', ...operation.paths.map(path)];
    }
    // Takes exact paths out of the index and leaves the working tree untouched.
    case 'unstage': {
      if (operation.paths.length === 0) throw new Error('Refusing to build git restore with no paths.');
      return [...GLOBAL, 'restore', '--staged', '--', ...operation.paths.map(path)];
    }
    // A new, empty repository in the folder the client runs in; no template directory,
    // so nothing but Git's own files is copied in.
    case 'init': return [...GLOBAL, 'init', '--quiet', '--template='];
    // The message arrives on stdin, so no part of it is ever an argument.
    case 'commit': return [...GLOBAL, 'commit', '--file=-', '--cleanup=whitespace'];
    case 'push': {
      const name = branch(operation.branch);
      /*
       * An explicit refspec with no `+` is a non-forced update of exactly one branch,
       * whatever `push.default` or `remote.*.push` say. Tags and submodules are
       * switched off explicitly because either can be configured to ride along.
       */
      return [
        ...GLOBAL, 'push', '--porcelain', '--no-follow-tags', '--recurse-submodules=no',
        '--set-upstream', remote(operation.remote), `refs/heads/${name}:refs/heads/${name}`,
      ];
    }
  }
}

/** Environment every git invocation runs with. Nothing may prompt a terminal. */
export const GIT_ENV: NodeJS.ProcessEnv = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_PAGER: 'cat',
  LC_ALL: 'C',
};
