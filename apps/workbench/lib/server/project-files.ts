import { lstat, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import {
  checkRepositoryPath, gitClient, isHarnessRecord, isSecretPath, type GitClient, type WorkbenchProject,
} from '@ax-harness/core';
import { checkProjectRoot, sameRoot } from './roots';

/**
 * The read-only file explorer: the files of a task's registered project, and the text
 * of one of them.
 *
 * What may be read is exactly what Git lists for the project, tracked or untracked,
 * minus what `.gitignore` excludes, credential-like paths and Axio's own run records.
 * A path from a request is only ever looked up in that list; it never names a file on
 * its own. Nothing here writes, and nothing is kept after the response.
 */

/** The most paths listed. A larger project shows the first ones and says so. */
export const MAX_LISTED_FILES = 20_000;
/** The largest file shown. Bigger files are listed but not read. */
export const MAX_VIEW_BYTES = 512 * 1024;
const LIST_OUTPUT_BYTES = 8 * 1024 * 1024;
const BINARY_SNIFF_BYTES = 8 * 1024;

export type FilesFailure = 'root-unavailable' | 'not-a-repository' | 'repository-root-mismatch' | 'list-unavailable';

export type FileList =
  | { ok: true; files: string[]; truncated: boolean }
  | { ok: false; reason: FilesFailure };

export type FileRead =
  | { ok: true; file: { path: string; size: number; text: string } }
  | { ok: false; reason: FilesFailure | 'not-listed' | 'missing' | 'not-a-file' | 'outside-project' | 'too-large' | 'binary' | 'unreadable'; size?: number };

interface Opened { root: string; git: GitClient }

async function openProject(project: WorkbenchProject, workbenchHome: string): Promise<Opened | { reason: FilesFailure }> {
  const checked = await checkProjectRoot(project.root, workbenchHome);
  if (!checked.ok || checked.root !== project.root) return { reason: 'root-unavailable' };
  const git = gitClient(checked.root, { timeoutSeconds: 10 });
  const top = await git.run({ op: 'toplevel' });
  const line = top.status === 'succeeded' ? top.stdout.split(/\r?\n/, 1)[0]?.trim() ?? '' : '';
  if (line === '') return { reason: 'not-a-repository' };
  let toplevel: string;
  try {
    toplevel = await realpath(line);
  } catch {
    return { reason: 'not-a-repository' };
  }
  if (!sameRoot(toplevel, checked.root)) return { reason: 'repository-root-mismatch' };
  return { root: checked.root, git };
}

/** Paths that may be shown: Git's list, checked again, without secrets or run records. */
function visible(output: string): string[] {
  const files: string[] = [];
  for (const entry of output.split('\u0000')) {
    if (entry === '') continue;
    const checked = checkRepositoryPath(entry, 'linux');
    if (!checked.ok || checked.value !== entry || isSecretPath(entry) || isHarnessRecord(entry)) continue;
    files.push(entry);
  }
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

async function listed(opened: Opened): Promise<{ files: string[]; truncated: boolean } | null> {
  const result = await opened.git.run({ op: 'list-files' }, { maxOutputBytes: LIST_OUTPUT_BYTES });
  if (result.status !== 'succeeded') return null;
  // A cut-off listing may end in half a path; drop the last entry rather than show it.
  const output = result.outputTruncated ? result.stdout.slice(0, result.stdout.lastIndexOf('\u0000') + 1) : result.stdout;
  const files = visible(output);
  return { files: files.slice(0, MAX_LISTED_FILES), truncated: result.outputTruncated || files.length > MAX_LISTED_FILES };
}

export async function listProjectFiles(project: WorkbenchProject, workbenchHome: string): Promise<FileList> {
  const opened = await openProject(project, workbenchHome);
  if ('reason' in opened) return { ok: false, reason: opened.reason };
  const list = await listed(opened);
  return list ? { ok: true, ...list } : { ok: false, reason: 'list-unavailable' };
}

function inside(root: string, path: string): boolean {
  const rel = relative(process.platform === 'win32' ? root.toLowerCase() : root, process.platform === 'win32' ? path.toLowerCase() : path);
  return rel !== '' && !isAbsolute(rel) && rel.split(sep)[0] !== '..';
}

export async function readProjectFile(project: WorkbenchProject, workbenchHome: string, requested: string): Promise<FileRead> {
  const checked = checkRepositoryPath(requested, 'linux');
  if (!checked.ok || checked.value !== requested) return { ok: false, reason: 'not-listed' };
  const opened = await openProject(project, workbenchHome);
  if ('reason' in opened) return { ok: false, reason: opened.reason };
  const list = await listed(opened);
  if (!list) return { ok: false, reason: 'list-unavailable' };
  if (!list.files.includes(requested)) return { ok: false, reason: 'not-listed' };

  const full = join(opened.root, ...requested.split('/'));
  try {
    // A link is never followed, even one that points inside the project.
    const info = await lstat(full);
    if (info.isSymbolicLink() || !info.isFile()) return { ok: false, reason: 'not-a-file' };
    // A folder on the way may itself be a link or junction; the real path must stay inside.
    if (!inside(opened.root, await realpath(full))) return { ok: false, reason: 'outside-project' };
    if (info.size > MAX_VIEW_BYTES) return { ok: false, reason: 'too-large', size: info.size };
    const bytes = await readFile(full);
    if (bytes.length > MAX_VIEW_BYTES) return { ok: false, reason: 'too-large', size: bytes.length };
    if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return { ok: false, reason: 'binary', size: bytes.length };
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, reason: 'binary', size: bytes.length };
    }
    return { ok: true, file: { path: requested, size: bytes.length, text } };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable' };
  }
}
