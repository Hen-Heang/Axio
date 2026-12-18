import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readBounded } from '../store';

/*
 * Project actions suggested from a project's own metadata, read as data only.
 *
 * Only a fixed set of small files directly in the project root is opened (package.json,
 * lockfiles, Gradle and Maven build files and their wrappers), never through a link and
 * never a source file. Nothing is executed: no package manager, Gradle, Maven or script.
 * Only fixed, well-known names are suggested (dev/start/serve, test, build, lint,
 * typecheck; bootRun; spring-boot:run), never install, migrate, deploy or publish, and a
 * script whose body mentions one of those is not suggested at all.
 *
 * Every suggestion carries a digest of what it depends on (the script body, the package
 * manager, the build file and the wrapper). An approval is kept with that digest, so a
 * change asks the person to review the command again before it runs.
 */

const META_LIMIT = 256 * 1024;

export type ActionKind = 'run' | 'test' | 'build' | 'lint';
export type Tool = 'npm' | 'pnpm' | 'yarn' | 'bun' | 'gradle' | 'maven';

export interface ActionProgram {
  /** A program found on PATH (`pnpm`), or a wrapper inside the project root (`gradlew`). */
  file: string;
  /** True when `file` is relative to the project root (a wrapper), else a PATH name. */
  inProject: boolean;
  args: string[];
}

export interface SuggestedAction {
  /** Stable for a project: `node:dev`, `gradle:bootRun`, `maven:test`. */
  id: string;
  kind: ActionKind;
  label: string;
  tool: Tool;
  program: ActionProgram;
  /** What the person reads before approving: the command line as typed in a terminal. */
  display: string;
  /** Where it comes from, e.g. `package.json script "dev": next dev`. */
  source: string;
  /** A long-running service (run) rather than a command that finishes (test, build, lint). */
  service: boolean;
  digest: string;
  /** The build module it is limited to (a Gradle project path such as `:orders-api`), else null for the whole build. */
  module?: string | null;
}

export interface Detection {
  actions: SuggestedAction[];
  /** Plain facts about what was found, for the person: "Next.js", "Gradle wrapper". */
  found: string[];
  /** Scripts that look like startup or tests but were not suggested, with why. */
  skipped: string[];
}

/** Script and task names that must never be offered as an ordinary action. */
const UNSAFE = /\b(install|(npm|pnpm|yarn|bun)\s+(ci|add|i)|migrat\w*|deploy\w*|publish|release|db:push|db:reset|prisma\s+(migrate|db)|flyway|liquibase|drop)\b/i;
/** What a script name may contain to be passed as one argument on every platform. */
export const SAFE_TOKEN = /^[A-Za-z0-9:][A-Za-z0-9:_.-]{0,63}$/;
/** A Gradle project path as written in settings.gradle: `:a`, `a` or `:a:b`. */
const GRADLE_PATH = /^:?[A-Za-z0-9][A-Za-z0-9_.-]{0,48}(:[A-Za-z0-9][A-Za-z0-9_.-]{0,48})*$/;
const MODULE_LIMIT = 40;

/**
 * The module paths a Gradle settings file includes, read as text (never evaluated):
 * `include 'a', ':b'`, `include(":c")` and their multi-line forms. A computed include
 * (a variable, a loop) is not seen; only literal names are offered. Comments are ignored.
 */
export function gradleModules(settings: string): string[] {
  const text = settings.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const found = new Set<string>();
  for (const match of text.matchAll(/\binclude\s*\(?((?:\s*["'][^"'\n]+["']\s*,?)+)\s*\)?/g)) {
    for (const name of match[1]!.matchAll(/["']([^"'\n]+)["']/g)) {
      const path = name[1]!.trim();
      if (!GRADLE_PATH.test(path)) continue;
      found.add(path.startsWith(':') ? path : `:${path}`);
      if (found.size >= MODULE_LIMIT) return [...found];
    }
  }
  return [...found];
}

const NODE_SCRIPTS: { kind: ActionKind; names: string[]; label: string; service: boolean }[] = [
  { kind: 'run', names: ['dev', 'start', 'serve'], label: 'Run', service: true },
  { kind: 'test', names: ['test'], label: 'Test', service: false },
  { kind: 'build', names: ['build'], label: 'Build', service: false },
  { kind: 'lint', names: ['lint'], label: 'Lint', service: false },
  { kind: 'lint', names: ['typecheck'], label: 'Typecheck', service: false },
];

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

async function isFile(file: string): Promise<boolean> {
  try {
    return (await lstat(file)).isFile();
  } catch {
    return false;
  }
}

/** A folder inside the root reached without following a link at any level. */
async function isRealFolder(root: string, folder: string): Promise<boolean> {
  let current = folder;
  while (current.length > root.length) {
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink() || !info.isDirectory()) return false;
    } catch {
      return false;
    }
    current = dirname(current);
  }
  return current === root;
}

function digestOf(...parts: (string | null | undefined)[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function packageManager(declared: unknown, locks: { pnpm: boolean; yarn: boolean; bun: boolean; npm: boolean }): Tool {
  if (typeof declared === 'string') {
    const name = declared.split('@')[0];
    if (name === 'pnpm' || name === 'yarn' || name === 'bun' || name === 'npm') return name;
  }
  if (locks.pnpm) return 'pnpm';
  if (locks.yarn) return 'yarn';
  if (locks.bun) return 'bun';
  return 'npm';
}

function nodeFramework(pkg: Record<string, unknown>): string | null {
  const deps = { ...(pkg['dependencies'] as Record<string, unknown> | undefined), ...(pkg['devDependencies'] as Record<string, unknown> | undefined) };
  if ('next' in deps) return 'Next.js';
  if ('nuxt' in deps) return 'Nuxt';
  if ('@angular/core' in deps) return 'Angular';
  if ('@sveltejs/kit' in deps) return 'SvelteKit';
  if ('vue' in deps) return 'Vue';
  if ('vite' in deps) return 'Vite';
  if ('react-scripts' in deps) return 'Create React App';
  if ('@nestjs/core' in deps) return 'NestJS';
  if ('express' in deps) return 'Express';
  if ('react' in deps) return 'React';
  return null;
}

async function detectNode(root: string, result: Detection): Promise<void> {
  const text = await readSmall(join(root, 'package.json'));
  if (text === null) return;
  let pkg: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    pkg = parsed as Record<string, unknown>;
  } catch {
    result.skipped.push('package.json is not valid JSON.');
    return;
  }
  const locks = {
    pnpm: await isFile(join(root, 'pnpm-lock.yaml')),
    yarn: await isFile(join(root, 'yarn.lock')),
    bun: (await isFile(join(root, 'bun.lockb'))) || (await isFile(join(root, 'bun.lock'))),
    npm: await isFile(join(root, 'package-lock.json')),
  };
  const tool = packageManager(pkg['packageManager'], locks);
  const framework = nodeFramework(pkg);
  result.found.push(framework ? `${framework} (${tool})` : `Node.js (${tool})`);
  if (await isFile(join(root, 'pnpm-workspace.yaml'))) result.found.push('pnpm workspace');

  const scripts = pkg['scripts'] && typeof pkg['scripts'] === 'object' && !Array.isArray(pkg['scripts']) ? pkg['scripts'] as Record<string, unknown> : {};
  for (const entry of NODE_SCRIPTS) {
    const name = entry.names.find(candidate => typeof scripts[candidate] === 'string');
    if (!name) continue;
    const body = scripts[name] as string;
    if (UNSAFE.test(body)) {
      result.skipped.push(`package.json script "${name}" was not suggested: it installs, migrates or deploys (${body.slice(0, 120)}).`);
      continue;
    }
    const args = ['run', name];
    result.actions.push({
      id: `node:${name}`,
      kind: entry.kind,
      label: entry.kind === 'run' ? 'Run' : entry.label,
      tool,
      program: { file: tool, inProject: false, args },
      display: `${tool} run ${name}`,
      source: `package.json script "${name}": ${body}`,
      service: entry.service,
      digest: digestOf('node', tool, name, body),
    });
  }
}

async function detectGradle(root: string, platform: NodeJS.Platform, result: Detection): Promise<void> {
  const build = (await readSmall(join(root, 'build.gradle.kts'))) ?? (await readSmall(join(root, 'build.gradle')));
  const settings = (await readSmall(join(root, 'settings.gradle.kts'))) ?? (await readSmall(join(root, 'settings.gradle')));
  if (build === null && settings === null) return;
  const windows = platform === 'win32';
  const wrapperName = windows ? 'gradlew.bat' : 'gradlew';
  const wrapper = await isFile(join(root, wrapperName));
  const properties = await readSmall(join(root, 'gradle', 'wrapper', 'gradle-wrapper.properties'));
  const modules = settings ? gradleModules(settings) : [];
  // The Boot plugin often sits in one module's build file, not the root's. Only literal
  // module names from settings are read, each a small file at a path built from them.
  let springBoot = /org\.springframework\.boot/.test(build ?? '');
  for (const modulePath of modules.slice(0, 12)) {
    if (springBoot) break;
    const folder = join(root, ...modulePath.split(':').filter(Boolean));
    if (!(await isRealFolder(root, folder))) continue;
    const moduleBuild = (await readSmall(join(folder, 'build.gradle.kts'))) ?? (await readSmall(join(folder, 'build.gradle')));
    springBoot = /org\.springframework\.boot/.test(moduleBuild ?? '');
  }
  result.found.push(`${springBoot ? 'Spring Boot, ' : ''}Gradle${wrapper ? ' wrapper' : ''}`);
  if (modules.length > 0) result.found.push(`Gradle multi-module (${modules.length} module${modules.length === 1 ? '' : 's'})`);
  const file = wrapper ? wrapperName : 'gradle';
  const typed = wrapper ? (windows ? 'gradlew.bat' : './gradlew') : 'gradle';
  const tasks: { kind: ActionKind; task: string; label: string; service: boolean }[] = [
    ...(springBoot ? [{ kind: 'run' as const, task: 'bootRun', label: 'Run', service: true }] : []),
    { kind: 'test', task: 'test', label: 'Test', service: false },
    { kind: 'build', task: 'build', label: 'Build', service: false },
  ];
  for (const task of tasks) {
    result.actions.push({
      id: `gradle:${task.task}`,
      kind: task.kind,
      label: task.label,
      tool: 'gradle',
      program: { file, inProject: wrapper, args: [task.task] },
      display: `${typed} ${task.task}`,
      source: `${build !== null ? 'Gradle build file' : 'Gradle settings'}${wrapper ? ' and wrapper' : ''}${springBoot ? ' (Spring Boot plugin)' : ''}`,
      service: task.service,
      digest: digestOf('gradle', file, task.task, build, settings, properties, String(wrapper)),
      module: null,
    });
  }
  // Each included module's own test and build, so one module can be checked alone.
  for (const included of settings === null ? [] : gradleModules(settings)) {
    for (const task of tasks.filter(entry => !entry.service)) {
      const path = `${included}:${task.task}`;
      if (!SAFE_TOKEN.test(path)) continue;
      result.actions.push({
        id: `gradle${path}`,
        kind: task.kind,
        label: `${task.label} ${included.slice(1)}`,
        tool: 'gradle',
        program: { file, inProject: wrapper, args: [path] },
        display: `${typed} ${path}`,
        source: `Gradle settings: include "${included}"${wrapper ? ' and wrapper' : ''}`,
        service: false,
        digest: digestOf('gradle', file, path, build, settings, properties, String(wrapper)),
        module: included,
      });
    }
  }
}

async function detectMaven(root: string, platform: NodeJS.Platform, result: Detection): Promise<void> {
  const pom = await readSmall(join(root, 'pom.xml'));
  if (pom === null) return;
  const windows = platform === 'win32';
  const wrapperName = windows ? 'mvnw.cmd' : 'mvnw';
  const wrapper = await isFile(join(root, wrapperName));
  const properties = await readSmall(join(root, '.mvn', 'wrapper', 'maven-wrapper.properties'));
  const springBoot = /spring-boot/.test(pom);
  result.found.push(`${springBoot ? 'Spring Boot, ' : ''}Maven${wrapper ? ' wrapper' : ''}`);
  const mavenModules = [...(pom.match(/<modules>([\s\S]*?)<\/modules>/)?.[1] ?? '').matchAll(/<module>\s*([^<\s]+)\s*<\/module>/g)].length;
  if (mavenModules > 0) result.found.push(`Maven multi-module (${mavenModules} module${mavenModules === 1 ? '' : 's'})`);
  const file = wrapper ? wrapperName : 'mvn';
  const typed = wrapper ? (windows ? 'mvnw.cmd' : './mvnw') : 'mvn';
  const goals: { kind: ActionKind; goal: string; label: string; service: boolean }[] = [
    ...(springBoot ? [{ kind: 'run' as const, goal: 'spring-boot:run', label: 'Run', service: true }] : []),
    { kind: 'test', goal: 'test', label: 'Test', service: false },
    { kind: 'build', goal: 'package', label: 'Build', service: false },
  ];
  for (const goal of goals) {
    result.actions.push({
      id: `maven:${goal.goal}`,
      kind: goal.kind,
      label: goal.label,
      tool: 'maven',
      program: { file, inProject: wrapper, args: [goal.goal] },
      display: `${typed} ${goal.goal}`,
      source: `pom.xml${wrapper ? ' and Maven wrapper' : ''}${springBoot ? ' (Spring Boot)' : ''}`,
      service: goal.service,
      digest: digestOf('maven', file, goal.goal, pom, properties, String(wrapper)),
    });
  }
}

/**
 * The actions a project's metadata supports. An unreadable or missing file simply
 * contributes nothing; nothing here throws for a project's content.
 */
export async function detectActions(root: string, platform: NodeJS.Platform = process.platform): Promise<Detection> {
  const result: Detection = { actions: [], found: [], skipped: [] };
  await detectNode(root, result);
  await detectGradle(root, platform, result);
  await detectMaven(root, platform, result);
  if (await isFile(join(root, 'compose.yaml')) || await isFile(join(root, 'docker-compose.yml'))) {
    result.found.push('Docker Compose (not started by Axio)');
  }
  if (await isFile(join(root, 'Dockerfile'))) result.found.push('Dockerfile (not built by Axio)');
  // Two build systems can both offer a "Run": keep the ids distinct, they already are.
  return result;
}
