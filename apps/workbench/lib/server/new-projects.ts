import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gitClient, type WorkbenchProject } from '@ax-harness/core';
import { checkProjectRoot, contains, ROOT_REASONS, sameRoot } from './roots';
import { serviceEnvironment } from './services';
import { writeAtomic, type WorkbenchStore } from './store';

/*
 * New Personal projects, by the person's decision of 2026-12-19 (AGENTS.md "New Personal
 * projects"). Approving an idea's plan may create ONE new, empty folder inside the
 * Personal projects root the person chose, optionally `git init` it through core's closed
 * git operations, and write the approved plan to PLAN.md; then the idea becomes that
 * project. Never a scaffolder, never an install, never a remote, never an overwrite or a
 * delete. Every step is reported, so a failure halfway shows what exists.
 */

export const FOLDER_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface WorkBoundaries {
  /** Roots of projects the person marked Work, and Work scan folders. */
  folders: string[];
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export interface PersonalSettings {
  schemaVersion: 1;
  projectsRoot: string | null;
}

const settingsFile = (home: string) => join(home, 'personal.json');

export async function readPersonalSettings(home: string): Promise<PersonalSettings> {
  try {
    const parsed = JSON.parse(await readFile(settingsFile(home), 'utf8')) as Partial<PersonalSettings>;
    if (parsed.schemaVersion === 1 && (parsed.projectsRoot === null || typeof parsed.projectsRoot === 'string')) {
      return { schemaVersion: 1, projectsRoot: parsed.projectsRoot ?? null };
    }
  } catch {
    // Missing or damaged: no root chosen.
  }
  return { schemaVersion: 1, projectsRoot: null };
}

/** A projects root: an existing local folder, not home itself, not Axio's data, and apart from every Work folder. */
export async function checkProjectsRoot(input: unknown, home: string, work: WorkBoundaries, platform: NodeJS.Platform = process.platform): Promise<Outcome<string>> {
  const checked = await checkProjectRoot(input, home, platform);
  if (!checked.ok) return { ok: false, status: 400, error: ROOT_REASONS[checked.reason] };
  if (sameRoot(checked.root, homedir(), platform)) return { ok: false, status: 400, error: 'Choose a folder inside your home folder, not the home folder itself.' };
  for (const folder of work.folders) {
    if (sameRoot(folder, checked.root, platform) || contains(folder, checked.root, platform) || contains(checked.root, folder, platform)) {
      return { ok: false, status: 409, error: 'That folder overlaps a Work project or a Work scan folder. Personal projects are kept apart from Work.' };
    }
  }
  return { ok: true, value: checked.root };
}

export async function setProjectsRoot(input: unknown, home: string, work: WorkBoundaries): Promise<Outcome<PersonalSettings>> {
  const checked = await checkProjectsRoot(input, home, work);
  if (!checked.ok) return checked;
  const settings: PersonalSettings = { schemaVersion: 1, projectsRoot: checked.value };
  try {
    await mkdir(home, { recursive: true });
    await writeAtomic(settingsFile(home), settings);
  } catch {
    return { ok: false, status: 500, error: 'The projects folder could not be saved.' };
  }
  return { ok: true, value: settings };
}

/** A folder name from a project name: lower-case words joined by dashes. */
export function suggestFolderName(name: string): string {
  const slug = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return slug && FOLDER_NAME.test(slug) ? slug : 'new-project';
}

export interface CreationStep {
  step: 'folder' | 'git-init' | 'plan-file' | 'register';
  status: 'done' | 'skipped' | 'already-there' | 'failed';
  detail?: string;
}

export interface CreationInput {
  folderName: unknown;
  gitInit: unknown;
  planText: string;
}

/**
 * Creates the project folder for an idea. A folder that already exists is used only when
 * it holds nothing but what an earlier, interrupted attempt made (`.git`, `PLAN.md`), so a
 * failure can be continued without touching anything the person put there.
 */
export async function createFromIdea(
  store: WorkbenchStore, project: WorkbenchProject, input: CreationInput, work: WorkBoundaries,
): Promise<Outcome<{ steps: CreationStep[]; project: WorkbenchProject | null; root: string }>> {
  if (!project.idea) return { ok: false, status: 409, error: 'This project already has a folder.' };
  const settings = await readPersonalSettings(store.home);
  if (!settings.projectsRoot) return { ok: false, status: 409, error: 'Choose a Personal projects folder first.' };
  const root = await checkProjectsRoot(settings.projectsRoot, store.home, work);
  if (!root.ok) return root;
  if (typeof input.folderName !== 'string' || !FOLDER_NAME.test(input.folderName) || input.folderName === '.' || input.folderName === '..') {
    return { ok: false, status: 400, error: 'Use a folder name of letters, digits, dots, dashes or underscores (at most 64), starting with a letter or digit.' };
  }
  if (typeof input.gitInit !== 'boolean') return { ok: false, status: 400, error: 'gitInit must be true or false.' };
  const target = join(root.value, input.folderName);
  const steps: CreationStep[] = [];

  // 1. The folder: made new, or an earlier attempt's own leftovers only.
  try {
    await mkdir(target);
    steps.push({ step: 'folder', status: 'done' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      return { ok: false, status: 500, error: 'The folder could not be created.' };
    }
    const info = await lstat(target);
    if (!info.isDirectory() || info.isSymbolicLink()) return { ok: false, status: 409, error: `${input.folderName} already exists there and is not a folder Axio made. Choose another name.` };
    const entries = await readdir(target);
    if (entries.some(entry => entry !== '.git' && entry !== 'PLAN.md')) {
      return { ok: false, status: 409, error: `A folder named ${input.folderName} already exists there and has files in it. Axio never writes into an existing project; choose another name.` };
    }
    steps.push({ step: 'folder', status: 'already-there' });
  }
  // The folder must be a real directory inside the root, not reached through a link.
  const checked = await checkProjectRoot(target, store.home);
  if (!checked.ok || !contains(root.value, checked.root, process.platform)) {
    steps.push({ step: 'folder', status: 'failed', detail: 'The new folder is not inside the projects folder.' });
    return { ok: true, value: { steps, project: null, root: target } };
  }

  // 2. git init, if asked, through core's closed operations.
  if (input.gitInit) {
    let exists = false;
    try { exists = (await lstat(join(checked.root, '.git'))).isDirectory(); } catch { /* none yet */ }
    if (exists) {
      steps.push({ step: 'git-init', status: 'already-there' });
    } else {
      const kept = serviceEnvironment(process.env);
      const withheld = Object.fromEntries(Object.keys(process.env).filter(name => !(name in kept)).map(name => [name, undefined]));
      const result = await gitClient(checked.root, { timeoutSeconds: 20, env: withheld as NodeJS.ProcessEnv }).run({ op: 'init' });
      if (result.status !== 'succeeded') {
        steps.push({ step: 'git-init', status: 'failed', detail: 'git init did not succeed. Is Git installed?' });
        return { ok: true, value: { steps, project: null, root: checked.root } };
      }
      steps.push({ step: 'git-init', status: 'done' });
    }
  } else {
    steps.push({ step: 'git-init', status: 'skipped' });
  }

  // 3. PLAN.md, never overwriting one that is there.
  try {
    await writeFile(join(checked.root, 'PLAN.md'), `${input.planText.trim()}\n`, { flag: 'wx' });
    steps.push({ step: 'plan-file', status: 'done' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') steps.push({ step: 'plan-file', status: 'already-there' });
    else {
      steps.push({ step: 'plan-file', status: 'failed', detail: 'PLAN.md could not be written.' });
      return { ok: true, value: { steps, project: null, root: checked.root } };
    }
  }

  // 4. The idea becomes the project.
  const promoted = await store.promoteIdea(project.id, { root: checked.root });
  if (!promoted.ok) {
    steps.push({ step: 'register', status: 'failed', detail: promoted.error.message });
    return { ok: true, value: { steps, project: null, root: checked.root } };
  }
  steps.push({ step: 'register', status: 'done' });
  return { ok: true, value: { steps, project: promoted.value, root: checked.root } };
}
