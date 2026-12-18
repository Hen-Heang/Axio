import { lstat, readdir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readBounded } from '../store';
import { sanitizeRemote } from '@/lib/work/remote';
export { sanitizeRemote };

/*
 * Repository metadata, read as data only: the Git directory's HEAD, branch names and
 * remote, and the build files that name modules (settings.gradle, pom.xml, package.json).
 * Nothing is executed: no git, Gradle, Maven or npm, and no script a repository provides.
 * Only small files directly inside the repository root or its Git directory are opened,
 * never through a link, and no source file is read.
 *
 * A remote is kept only as a sanitized identity (host/path): credentials, ports, query
 * strings and fragments are removed, so an embedded token is never stored or shown.
 */

const META_LIMIT = 64 * 1024;
export const MAX_BRANCHES = 50;
export const MAX_MODULES = 60;

export type Technology = 'gradle' | 'maven' | 'node';

export interface RepositoryMetadata {
  /** The repository root as given (normalized). */
  root: string;
  name: string;
  /** The build's own name for the project (Gradle `rootProject.name`), when it differs from nothing Axio guesses. */
  buildName: string | null;
  /** Sanitized remote identity, e.g. git.example.com/team/acme-root. Null when none is configured. */
  remote: string | null;
  /** The checked-out branch, or null when detached or unknown. */
  branch: string | null;
  /** Local branch names (up to MAX_BRANCHES). */
  branches: string[];
  /** Module paths named by literal includes in settings.gradle(.kts) or <module> in pom.xml. */
  modules: string[];
  /** True when module names are computed by build logic Axio does not run (some may be missing). */
  modulesIncomplete: boolean;
  technologies: Technology[];
  /** True when `.git` is a file: a linked worktree or a submodule. */
  worktree: boolean;
}

async function readSmall(file: string): Promise<string | null> {
  try {
    const info = await lstat(file);
    if (!info.isFile()) return null;
  } catch {
    return null;
  }
  const read = await readBounded(file, META_LIMIT);
  return read.ok ? read.text : null;
}

/** The Git directory of a repository root, and the common directory refs and config live in. */
export async function gitDirectories(root: string): Promise<{ gitDir: string; commonDir: string; worktree: boolean } | null> {
  const dotGit = join(root, '.git');
  let info;
  try {
    info = await lstat(dotGit);
  } catch {
    return null;
  }
  if (info.isDirectory()) return { gitDir: dotGit, commonDir: dotGit, worktree: false };
  if (!info.isFile()) return null;
  const text = await readSmall(dotGit);
  const match = text ? /^gitdir:\s*(.+?)\s*$/m.exec(text) : null;
  if (!match) return null;
  // Refuse a share or device path as written, before resolving: on macOS or Linux a
  // Windows-style `\\host\share` is not absolute and would otherwise be joined to the root.
  if (!localPath(match[1]!)) return null;
  const gitDir = isAbsolute(match[1]!) ? match[1]! : resolve(root, match[1]!);
  if (!localPath(gitDir)) return null;
  const common = await readSmall(join(gitDir, 'commondir'));
  const commonDir = common?.trim() ? resolve(gitDir, common.trim()) : gitDir;
  if (!localPath(commonDir)) return null;
  return { gitDir, commonDir, worktree: true };
}

/**
 * A `.git` file (worktree, submodule) points elsewhere. Never follow it to a network
 * share or device path (`\\host\share`, `//host`, `\\?\`, `\\.\`): opening one would start a
 * network connection the person never asked for.
 */
export function localPath(path: string): boolean {
  return !/^[\\/]{2}/.test(path);
}

/** The first remote's URL in a Git config, preferring origin. */
export function remoteFromConfig(config: string): string | null {
  const remotes: Array<{ name: string; url: string }> = [];
  let current: string | null = null;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[remote\s+"([^"]+)"\]$/.exec(line);
    if (section) { current = section[1]!; continue; }
    if (line.startsWith('[')) { current = null; continue; }
    const url = current ? /^url\s*=\s*(.+)$/.exec(line) : null;
    if (url && current) remotes.push({ name: current, url: url[1]!.trim() });
  }
  const chosen = remotes.find(entry => entry.name === 'origin') ?? remotes[0];
  return chosen ? sanitizeRemote(chosen.url) : null;
}

async function localBranches(commonDir: string): Promise<string[]> {
  const names = new Set<string>();
  const heads = join(commonDir, 'refs', 'heads');
  async function walk(folder: string, prefix: string, depth: number): Promise<void> {
    if (depth > 4 || names.size >= MAX_BRANCHES) return;
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (names.size >= MAX_BRANCHES) return;
      if (entry.isDirectory()) await walk(join(folder, entry.name), `${prefix}${entry.name}/`, depth + 1);
      else if (entry.isFile()) names.add(`${prefix}${entry.name}`);
    }
  }
  await walk(heads, '', 0);
  const packed = await readSmall(join(commonDir, 'packed-refs'));
  for (const line of packed?.split(/\r?\n/) ?? []) {
    const match = /^[0-9a-f]{40,64} refs\/heads\/(.+)$/.exec(line.trim());
    if (match && names.size < MAX_BRANCHES) names.add(match[1]!);
  }
  return [...names].sort();
}

/** Literal module includes from settings.gradle(.kts): include 'a', ':b:c' / include("a", "b"). */
export function gradleModules(settings: string): { modules: string[]; incomplete: boolean } {
  const modules = new Set<string>();
  let incomplete = false;
  const text = settings.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const match of text.matchAll(/\binclude(?:Build)?\b\s*\(?([^\n)]*)/g)) {
    if (/^includeBuild/.test(match[0])) continue;
    const args = match[1] ?? '';
    const literals = [...args.matchAll(/['"]([^'"$]+)['"]/g)].map(entry => entry[1]!);
    if (literals.length === 0 || /\$|\w+\s*\(|\.each|\bfor\b/.test(args.replace(/['"][^'"]*['"]/g, ''))) incomplete = true;
    for (const literal of literals) {
      const path = literal.replace(/^:/, '').split(':').filter(Boolean).join('/');
      if (path && /^[A-Za-z0-9._/-]+$/.test(path) && !path.split('/').some(part => part === '..' || part === '.')) modules.add(path);
    }
  }
  return { modules: [...modules], incomplete };
}

/** The literal `rootProject.name` of a settings.gradle(.kts), read as data; null when it is computed or absent. */
export function gradleRootName(settings: string): string | null {
  const body = settings.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const match = /^\s*rootProject\.name\s*=\s*(['"])([A-Za-z0-9._-]{1,80})\1\s*$/m.exec(body);
  return match ? match[2]! : null;
}

/** <module> entries of a Maven pom.xml. */
export function mavenModules(pom: string): string[] {
  const modules = new Set<string>();
  const body = pom.replace(/<!--[\s\S]*?-->/g, '');
  for (const match of body.matchAll(/<module>\s*([^<]+?)\s*<\/module>/g)) {
    const path = match[1]!.replace(/\\/g, '/').replace(/\/+$/, '');
    if (/^[A-Za-z0-9._/-]+$/.test(path) && !path.split('/').some(part => part === '..' || part === '.')) modules.add(path);
  }
  return [...modules];
}

/** Reads the metadata of one repository root. Returns null when the folder is not a Git repository. */
export async function readRepositoryMetadata(root: string): Promise<RepositoryMetadata | null> {
  const git = await gitDirectories(root);
  if (!git) return null;
  const [head, config, branches, entries] = await Promise.all([
    readSmall(join(git.gitDir, 'HEAD')),
    readSmall(join(git.commonDir, 'config')),
    localBranches(git.commonDir),
    readdir(root).catch(() => [] as string[]),
  ]);
  const files = new Set(entries);
  const technologies: Technology[] = [];
  const modules = new Set<string>();
  let incomplete = false;
  let buildName: string | null = null;
  const settingsName = files.has('settings.gradle.kts') ? 'settings.gradle.kts' : files.has('settings.gradle') ? 'settings.gradle' : null;
  if (settingsName || files.has('build.gradle') || files.has('build.gradle.kts')) technologies.push('gradle');
  if (settingsName) {
    const settings = await readSmall(join(root, settingsName));
    if (settings !== null) {
      const found = gradleModules(settings);
      found.modules.forEach(name => modules.add(name));
      incomplete ||= found.incomplete;
      buildName = gradleRootName(settings);
    } else incomplete = true;
  }
  if (files.has('pom.xml')) {
    technologies.push('maven');
    const pom = await readSmall(join(root, 'pom.xml'));
    if (pom !== null) mavenModules(pom).forEach(name => modules.add(name));
    else incomplete = true;
  }
  if (files.has('package.json')) technologies.push('node');
  const ref = head ? /^ref:\s*refs\/heads\/(.+?)\s*$/m.exec(head) : null;
  return {
    root,
    name: basename(root) || root,
    buildName,
    remote: config ? remoteFromConfig(config) : null,
    branch: ref ? ref[1]! : null,
    branches,
    modules: [...modules].sort().slice(0, MAX_MODULES),
    modulesIncomplete: incomplete || modules.size > MAX_MODULES,
    technologies,
    worktree: git.worktree,
  };
}

/** True when `child` is `parent` or inside it, after resolving links. */
export async function insideReal(parent: string, child: string): Promise<boolean> {
  try {
    const [base, target] = await Promise.all([realpath(parent), realpath(child)]);
    const inside = relative(base, target);
    return inside === '' || (!inside.startsWith('..') && !isAbsolute(inside) && !inside.split(sep).includes('..'));
  } catch {
    return false;
  }
}
