import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { gradleModules } from '@/lib/server/actions/detect';
import { parseJunit, type JunitReport } from '@/lib/work/junit';

/*
 * Finds JUnit XML reports a build already wrote in a registered project, by the person's
 * decision of 2026-12-18: read-only and only when asked. It looks only in the standard
 * report folders (Gradle's build/test-results/<task>/, Maven's target/surefire-reports
 * and target/failsafe-reports) of the root build and of the modules the project's own
 * settings.gradle(.kts) or pom.xml names, read as text. No recursive walk, no link or
 * junction is followed, nothing outside the root is read, and no build or git runs.
 *
 * A report does not say which revision it tested. Axio compares its time with the last
 * commit or checkout (the time .git/logs/HEAD changed, read as metadata) and never calls
 * a found report current: at best its revision is unknown.
 */

const MAX_MODULES = 40;
const MAX_FILES = 200;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
const REPORT_NAME = /^[^\\/]{1,200}\.xml$/i;

export interface FoundReports {
  reports: JunitReport[];
  /** True when a limit stopped the search; the list is then incomplete. */
  truncated: boolean;
  /** When HEAD last moved (commit, checkout), when known. */
  headMovedAt: string | null;
}

async function within(root: string, path: string): Promise<boolean> {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink()) return false;
    const real = await realpath(path);
    return real === root || real.startsWith(root.endsWith(sep) ? root : root + sep);
  } catch {
    return false;
  }
}

async function text(path: string, limit = 256 * 1024): Promise<string | null> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > limit) return null;
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

/** Module folders named by the project's own build files, plus the root (''). */
export function mavenModules(pom: string): string[] {
  const block = /<modules>([\s\S]*?)<\/modules>/.exec(pom.replace(/<!--[\s\S]*?-->/g, ''))?.[1] ?? '';
  return [...block.matchAll(/<module>\s*([A-Za-z0-9_.\-/]{1,120})\s*<\/module>/g)]
    .map(match => match[1]!.replace(/\/+$/, ''))
    .filter(name => !name.split('/').some(part => part === '..' || part === '.' || part === ''));
}

async function moduleFolders(root: string): Promise<{ folder: string; module: string | null }[]> {
  const folders: { folder: string; module: string | null }[] = [{ folder: '', module: null }];
  const settings = (await text(join(root, 'settings.gradle.kts'))) ?? (await text(join(root, 'settings.gradle')));
  if (settings) {
    for (const name of gradleModules(settings)) folders.push({ folder: name.slice(1).split(":").join("/"), module: name });
  }
  const pom = await text(join(root, 'pom.xml'));
  if (pom) for (const name of mavenModules(pom)) folders.push({ folder: name, module: name });
  const seen = new Set<string>();
  return folders.filter(entry => (seen.has(entry.folder) ? false : (seen.add(entry.folder), true))).slice(0, MAX_MODULES + 1);
}

async function xmlFiles(root: string, folder: string): Promise<string[]> {
  if (!(await within(root, folder))) return [];
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    return entries.filter(entry => entry.isFile() && REPORT_NAME.test(entry.name)).map(entry => join(folder, entry.name)).sort();
  } catch {
    return [];
  }
}

async function subfolders(root: string, folder: string): Promise<string[]> {
  if (!(await within(root, folder))) return [];
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => join(folder, entry.name)).sort().slice(0, 20);
  } catch {
    return [];
  }
}

async function headMovedAt(root: string): Promise<Date | null> {
  for (const candidate of [join(root, '.git', 'logs', 'HEAD'), join(root, '.git', 'HEAD')]) {
    try {
      const info = await lstat(candidate);
      if (info.isFile()) return info.mtime;
    } catch { /* not a plain repository (or a worktree's .git file): unknown */ }
  }
  return null;
}

export async function findTestReports(projectRoot: string): Promise<FoundReports> {
  const root = await realpath(projectRoot);
  const head = await headMovedAt(root);
  const reports: JunitReport[] = [];
  let truncated = false;
  let bytes = 0;
  const modules = await moduleFolders(root);
  if (modules.length > MAX_MODULES) truncated = true;

  for (const { folder, module } of modules.slice(0, MAX_MODULES)) {
    const base = join(root, folder);
    const candidates = [
      ...(await Promise.all((await subfolders(root, join(base, 'build', 'test-results'))).map(task => xmlFiles(root, task)))).flat(),
      ...(await xmlFiles(root, join(base, 'target', 'surefire-reports'))),
      ...(await xmlFiles(root, join(base, 'target', 'failsafe-reports'))),
    ];
    for (const file of candidates) {
      if (reports.length >= MAX_FILES || bytes >= MAX_TOTAL_BYTES) { truncated = true; break; }
      if (!(await within(root, file))) continue;
      const info = await stat(file);
      if (info.size > MAX_FILE_BYTES) continue;
      const xml = await readFile(file, 'utf8');
      bytes += info.size;
      const path = relative(root, file).split(sep).join('/');
      const report = parseJunit(path, xml);
      if (!report.cases.length) continue;
      reports.push({
        ...report,
        source: {
          path,
          module,
          modifiedAt: info.mtime.toISOString(),
          freshness: head && info.mtime < head ? 'older-than-head' : 'revision-unknown',
        },
      });
    }
  }
  reports.sort((a, b) => (b.source!.modifiedAt.localeCompare(a.source!.modifiedAt)) || a.file.localeCompare(b.file));
  return { reports, truncated, headMovedAt: head ? head.toISOString() : null };
}
