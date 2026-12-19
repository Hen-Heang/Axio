import {
  checkRepositoryPath, gitClient, isHarnessRecord, isSecretPath, readGitFileDiff,
  type GitChange, type GitClient, type GitFileDiff, type WorkbenchProject,
} from '@ax-harness/core';
import { parseBranchStatus, type BranchStatus, type StatusFile } from '../git-status';
import { forgetDisplayGitReads } from './git-reads';
import { checkProjectRoot } from './roots';
import { serviceEnvironment } from './services';

/*
 * Staging, unstaging and committing in a Personal repository, by the person's decision of
 * 2026-12-18. Only on a click, only exact files the person chose, through core's closed
 * git operation list (`add`, `unstage`, `commit`), with no shell:
 *
 *   - Nothing is ever staged in bulk: each path must be one Git lists as changed now.
 *   - Unstaging takes a path out of the index only; the file on disk is never touched.
 *   - A commit records exactly what is staged — including anything staged outside Axio,
 *     which the confirmation shows — and only if that is still exactly what the person
 *     confirmed (same files, same HEAD). Hooks and signing run as the repository says.
 *   - A credential-like path is never staged by Axio, and a commit that would include one
 *     (staged elsewhere) is refused.
 *   - No push, reset, clean, checkout, restore of the working tree or discard exists here.
 *
 * One operation per repository at a time. Work repositories never reach this module: the
 * routes refuse them first.
 */

export const MAX_MESSAGE = 5000;
export const MAX_PATHS = 200;
const COMMIT_TIMEOUT_SECONDS = 120;

export type GitChangeFile = StatusFile & { staged: boolean; unstaged: boolean; secret: boolean };

export interface GitChanges {
  branch: string | null;
  detached: boolean;
  head: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  files: GitChangeFile[];
  staged: string[];
  conflicts: number;
}

export type GitResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const locks = new Map<string, Promise<unknown>>();

/** Runs `work` after any operation already running on the same repository. */
function exclusive<T>(root: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(root) ?? Promise.resolve();
  const next = previous.then(work, work);
  const settled = next.catch(() => undefined);
  locks.set(root, settled);
  void settled.then(() => { if (locks.get(root) === settled) locks.delete(root); });
  return next;
}

async function client(project: WorkbenchProject, home: string): Promise<GitResult<GitClient>> {
  const checked = await checkProjectRoot(project.root, home);
  if (!checked.ok || checked.root !== project.root) return { ok: false, status: 409, error: 'The project folder is missing or has moved.' };
  // A commit runs the repository's own hooks: they see the person's environment without
  // Axio's token, API keys or the Axio server's own variables.
  const kept = serviceEnvironment(process.env);
  const withheld = Object.fromEntries(Object.keys(process.env).filter(name => !(name in kept)).map(name => [name, undefined]));
  return { ok: true, value: gitClient(checked.root, { timeoutSeconds: 20, env: withheld as NodeJS.ProcessEnv }) };
}

function view(status: BranchStatus): GitChanges {
  const files = status.files
    .filter(file => !isHarnessRecord(file.path))
    .map(file => ({
      ...file,
      staged: file.kind === 'tracked' && file.index !== '.',
      unstaged: file.kind === 'untracked' || (file.kind === 'tracked' && file.worktree !== '.'),
      secret: isSecretPath(file.path),
    }));
  return {
    branch: status.branch, detached: status.detached, head: status.head, upstream: status.upstream, ahead: status.ahead, behind: status.behind,
    files, staged: files.filter(file => file.staged).map(file => file.path).sort(), conflicts: files.filter(file => file.kind === 'conflict').length,
  };
}

async function read(git: GitClient): Promise<GitResult<GitChanges>> {
  const result = await git.run({ op: 'status-branch' }, { maxOutputBytes: 4 * 1024 * 1024 });
  if (result.status !== 'succeeded') return { ok: false, status: 409, error: 'Git could not read this repository.' };
  // A path git listed but the index holds in full (submodules, conflicts) is still shown.
  return { ok: true, value: view(parseBranchStatus(result.stdout)) };
}

export async function readChanges(project: WorkbenchProject, home: string): Promise<GitResult<GitChanges>> {
  const git = await client(project, home);
  return git.ok ? read(git.value) : git;
}

/**
 * One changed file's staged and unstaged diff, read-only, for the person to look at
 * before staging. The path must be one Git lists as changed right now; credential-like
 * paths and Axio's own records are never read, and the diff is bounded by core.
 */
export async function readFileDiff(project: WorkbenchProject, home: string, path: unknown): Promise<GitResult<GitFileDiff>> {
  if (typeof path !== 'string' || path === '' || path.length > 1024 || path.includes('\u0000')) return { ok: false, status: 400, error: 'Unknown file.' };
  const checked = checkRepositoryPath(path, 'linux');
  if (!checked.ok || checked.value !== path || isSecretPath(path) || isHarnessRecord(path)) return { ok: false, status: 404, error: 'Axio does not show this file.' };
  const git = await client(project, home);
  if (!git.ok) return git;
  const current = await read(git.value);
  if (!current.ok) return current;
  const file = current.value.files.find(entry => entry.path === path);
  if (!file) return { ok: false, status: 404, error: `${path} has no changes. Refresh the list.` };
  const diff = await readGitFileDiff(git.value, asGitChange(file));
  return { ok: true, value: diff };
}

/** Core's diff reader speaks porcelain v1 (space for unchanged); status-branch prints a dot. */
function asGitChange(file: GitChangeFile): GitChange {
  const index = file.index === '.' ? ' ' : file.index;
  const worktree = file.worktree === '.' ? ' ' : file.worktree;
  const kind: GitChange['kind'] = file.kind === 'conflict' ? 'conflicted'
    : file.kind === 'untracked' ? 'untracked'
    : index === 'A' ? 'added'
    : index === 'D' || worktree === 'D' ? 'deleted'
    : 'modified';
  return { path: file.path, index, worktree, kind, staged: file.staged };
}

function choose(paths: unknown): GitResult<string[]> {
  if (!Array.isArray(paths) || paths.length === 0) return { ok: false, status: 400, error: 'Choose at least one file.' };
  if (paths.length > MAX_PATHS) return { ok: false, status: 400, error: `Choose at most ${MAX_PATHS} files at once.` };
  if (paths.some(path => typeof path !== 'string' || path.length === 0 || path.length > 1024)) return { ok: false, status: 400, error: 'Unknown file.' };
  return { ok: true, value: [...new Set(paths as string[])] };
}

/** Stages exactly the chosen files, each of which Git must list as changed right now. */
export function stage(project: WorkbenchProject, home: string, paths: unknown): Promise<GitResult<GitChanges>> {
  const chosen = choose(paths);
  if (!chosen.ok) return Promise.resolve(chosen);
  return withClient(project, home, async git => {
    const current = await read(git);
    if (!current.ok) return current;
    const byPath = new Map(current.value.files.map(file => [file.path, file]));
    for (const path of chosen.value) {
      const file = byPath.get(path);
      if (!file || !file.unstaged && file.kind !== 'conflict') return { ok: false, status: 409, error: `${path} has no changes to stage. Refresh the list.` };
      if (file.secret) return { ok: false, status: 409, error: `${path} looks like a credential file. Axio does not stage it.` };
    }
    let added;
    try {
      added = await git.run({ op: 'add', paths: chosen.value });
    } catch {
      return { ok: false, status: 400, error: 'One of the paths cannot be passed to Git safely.' };
    }
    if (added.status !== 'succeeded') return { ok: false, status: 409, error: firstError(added.stderr) ?? 'Git did not stage the files.' };
    return read(git);
  });
}

/** Takes exactly the chosen files out of the index. Their contents on disk do not change. */
export function unstage(project: WorkbenchProject, home: string, paths: unknown): Promise<GitResult<GitChanges>> {
  const chosen = choose(paths);
  if (!chosen.ok) return Promise.resolve(chosen);
  return withClient(project, home, async git => {
    const current = await read(git);
    if (!current.ok) return current;
    if (current.value.head === null) return { ok: false, status: 409, error: 'This repository has no first commit yet, so Axio cannot unstage here. Use your own Git.' };
    const staged = new Set(current.value.staged);
    for (const path of chosen.value) {
      if (!staged.has(path)) return { ok: false, status: 409, error: `${path} is not staged. Refresh the list.` };
      // Core never passes a credential-like path to Git, in either direction.
      if (isSecretPath(path)) return { ok: false, status: 409, error: `${path} looks like a credential file. Axio does not handle it; unstage it with your own Git.` };
    }
    let restored;
    try {
      restored = await git.run({ op: 'unstage', paths: chosen.value });
    } catch {
      return { ok: false, status: 400, error: 'One of the paths cannot be passed to Git safely.' };
    }
    if (restored.status !== 'succeeded') return { ok: false, status: 409, error: firstError(restored.stderr) ?? 'Git did not unstage the files.' };
    return read(git);
  });
}

export interface CommitInput { message: unknown; staged: unknown; head: unknown }
export interface CommitOutcome { head: string | null; branch: string | null; files: string[]; output: string; changes: GitChanges }

/**
 * Commits what is staged, only if it is still exactly what the person confirmed: the same
 * files on the same HEAD and branch, no conflicts, no credential-like path. The message
 * travels on stdin. A hook that refuses the commit is reported with its output.
 */
export function commit(project: WorkbenchProject, home: string, input: CommitInput): Promise<GitResult<CommitOutcome>> {
  if (typeof input.message !== 'string' || input.message.trim() === '') return Promise.resolve({ ok: false, status: 400, error: 'Write a commit message.' });
  if (input.message.length > MAX_MESSAGE) return Promise.resolve({ ok: false, status: 400, error: `Keep the message under ${MAX_MESSAGE} characters.` });
  if (input.message.includes('\u0000')) return Promise.resolve({ ok: false, status: 400, error: 'The message contains a character Git cannot store.' });
  const expected = choose(input.staged);
  if (!expected.ok) return Promise.resolve({ ok: false, status: 400, error: 'Nothing is staged to commit.' });
  const message = input.message;
  return withClient(project, home, async git => {
    const current = await read(git);
    if (!current.ok) return current;
    const now = current.value;
    if (now.detached || !now.branch) return { ok: false, status: 409, error: 'HEAD is detached. Switch to a branch with your own Git first.' };
    if (now.conflicts > 0) return { ok: false, status: 409, error: 'The repository has unresolved conflicts.' };
    if ((input.head ?? null) !== now.head) return { ok: false, status: 409, error: 'HEAD moved since you reviewed this commit. Review it again.' };
    const confirmed = [...expected.value].sort();
    if (confirmed.length !== now.staged.length || confirmed.some((path, index) => path !== now.staged[index])) {
      return { ok: false, status: 409, error: 'What is staged changed since you reviewed it (perhaps outside Axio). Review it again.' };
    }
    const secret = now.staged.find(path => isSecretPath(path));
    if (secret) return { ok: false, status: 409, error: `${secret} looks like a credential file and is staged. Axio does not commit it; unstage it with your own Git first.` };
    const result = await git.run({ op: 'commit' }, { stdin: message.endsWith('\n') ? message : `${message}\n`, timeoutSeconds: COMMIT_TIMEOUT_SECONDS });
    const output = `${result.stdout}${result.stderr}`.trim().slice(0, 8000);
    const after = await read(git);
    if (result.status !== 'succeeded') {
      return { ok: false, status: 409, error: `The commit did not happen${result.status === 'timed-out' ? ' (it took too long)' : ''}. ${output ? `Git said: ${output}` : ''}`.trim() };
    }
    if (!after.ok) return { ok: false, status: 409, error: 'The commit ran, but Git could not be read afterwards. Check the repository.' };
    return { ok: true, value: { head: after.value.head, branch: after.value.branch, files: confirmed, output, changes: after.value } };
  });
}

async function withClient<T>(project: WorkbenchProject, home: string, work: (git: GitClient) => Promise<GitResult<T>>): Promise<GitResult<T>> {
  const git = await client(project, home);
  if (!git.ok) return git;
  try {
    return await exclusive(git.value.root, () => work(git.value));
  } finally {
    forgetDisplayGitReads(git.value.root);
  }
}

function firstError(stderr: string): string | null {
  const line = stderr.split(/\r?\n/).map(text => text.trim()).find(Boolean);
  return line ? line.slice(0, 300) : null;
}
