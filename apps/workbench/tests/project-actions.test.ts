import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ApprovalStore, approvalState, isActionId, validPort } from '../lib/server/actions/approvals';
import { resolveLaunch, type Exists } from '../lib/server/actions/command';
import { detectActions, gradleModules } from '../lib/server/actions/detect';
import { availableApps } from '../lib/server/open-app';

/*
 * Project actions: what a project's metadata suggests, how an approved action becomes a
 * program and argument vector on each platform, and how approvals are kept. Synthetic
 * folders only; nothing here runs a package manager, Gradle or Maven.
 */

const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-project-actions-')));
test.after(() => rm(base, { recursive: true, force: true }));
let counter = 0;

async function project(files: Record<string, string>): Promise<string> {
  counter += 1;
  const root = join(base, `project ${counter} – ünïcode`);
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(root, name, '..'), { recursive: true });
    await writeFile(join(root, name), text);
  }
  await mkdir(root, { recursive: true });
  return root;
}

const ids = (detection: Awaited<ReturnType<typeof detectActions>>) => detection.actions.map(action => action.id);

test('a Next.js project with pnpm suggests run, test, build and lint with pnpm, from its scripts', async () => {
  const root = await project({
    'package.json': JSON.stringify({ scripts: { dev: 'next dev', build: 'next build', test: 'vitest run', lint: 'eslint .' }, dependencies: { next: '16.0.0' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  });
  const detection = await detectActions(root, 'darwin');
  assert.deepEqual(ids(detection), ['node:dev', 'node:test', 'node:build', 'node:lint']);
  const run = detection.actions[0]!;
  assert.equal(run.kind, 'run');
  assert.equal(run.service, true);
  assert.equal(run.display, 'pnpm run dev');
  assert.deepEqual(run.program, { file: 'pnpm', inProject: false, args: ['run', 'dev'] });
  assert.match(run.source, /next dev/);
  assert.ok(detection.found.some(line => line.startsWith('Next.js (pnpm)')));
});

test('the package manager follows packageManager, then the lockfile; npm when there is neither', async () => {
  const yarn = await detectActions(await project({ 'package.json': JSON.stringify({ scripts: { start: 'node index.js' } }), 'yarn.lock': '' }), 'linux');
  assert.equal(yarn.actions[0]!.display, 'yarn run start');
  const declared = await detectActions(await project({ 'package.json': JSON.stringify({ packageManager: 'pnpm@9.1.0', scripts: { dev: 'vite' } }), 'package-lock.json': '{}' }), 'linux');
  assert.equal(declared.actions[0]!.display, 'pnpm run dev');
  const plain = await detectActions(await project({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }) }), 'linux');
  assert.equal(plain.actions[0]!.display, 'npm run test');
});

test('install, migrate and deploy are never suggested, even inside an ordinary script name', async () => {
  const root = await project({ 'package.json': JSON.stringify({ scripts: { dev: 'prisma migrate deploy && next dev', test: 'jest --ci', build: 'npm install && tsc' } }) });
  const detection = await detectActions(root, 'linux');
  assert.deepEqual(ids(detection), ['node:test'], 'jest --ci is a test, not an install');
  assert.equal(detection.skipped.length, 2);
  assert.ok(detection.skipped.every(reason => /installs, migrates or deploys/.test(reason)));
});

test('an invalid or missing package.json contributes nothing and throws nothing', async () => {
  assert.deepEqual(ids(await detectActions(await project({ 'package.json': '{ not json' }), 'linux')), []);
  assert.deepEqual(ids(await detectActions(await project({ 'README.md': '# empty' }), 'linux')), []);
  assert.deepEqual(ids(await detectActions(join(base, 'does-not-exist'), 'linux')), []);
});

test('a Spring Boot Gradle project uses the wrapper in the form of each platform', async () => {
  const files = {
    'build.gradle.kts': 'plugins { id("org.springframework.boot") version "3.5.0" }\n',
    'settings.gradle.kts': 'rootProject.name = "orders"\ninclude("api", "core")\n',
    gradlew: '#!/bin/sh\n',
    'gradlew.bat': '@echo off\n',
  };
  const mac = await detectActions(await project(files), 'darwin');
  // The whole build first, then each included module's own test and build.
  assert.deepEqual(ids(mac), ['gradle:bootRun', 'gradle:test', 'gradle:build', 'gradle:api:test', 'gradle:api:build', 'gradle:core:test', 'gradle:core:build']);
  assert.equal(mac.actions[0]!.display, './gradlew bootRun');
  assert.deepEqual(mac.actions[0]!.program, { file: 'gradlew', inProject: true, args: ['bootRun'] });
  const windows = await detectActions(await project(files), 'win32');
  assert.equal(windows.actions[0]!.display, 'gradlew.bat bootRun');
  assert.deepEqual(windows.actions[1]!.program, { file: 'gradlew.bat', inProject: true, args: ['test'] });
});

test('Gradle without the Spring Boot plugin or wrapper offers test and build with gradle from PATH', async () => {
  const detection = await detectActions(await project({ 'build.gradle': 'plugins { id "java" }\n' }), 'linux');
  assert.deepEqual(ids(detection), ['gradle:test', 'gradle:build']);
  assert.equal(detection.actions[0]!.display, 'gradle test');
});

test('a Spring Boot Maven project uses mvnw or mvnw.cmd', async () => {
  const files = { 'pom.xml': '<project><parent><artifactId>spring-boot-starter-parent</artifactId></parent></project>', mvnw: '#!/bin/sh\n', 'mvnw.cmd': '@echo off\n' };
  const mac = await detectActions(await project(files), 'darwin');
  assert.deepEqual(ids(mac), ['maven:spring-boot:run', 'maven:test', 'maven:package']);
  assert.equal(mac.actions[0]!.display, './mvnw spring-boot:run');
  assert.equal((await detectActions(await project(files), 'win32')).actions[0]!.display, 'mvnw.cmd spring-boot:run');
});

test('the digest changes when the script or build file changes, so an approval needs review again', async () => {
  const root = await project({ 'package.json': JSON.stringify({ scripts: { dev: 'next dev' } }) });
  const before = (await detectActions(root, 'linux')).actions[0]!.digest;
  assert.equal((await detectActions(root, 'linux')).actions[0]!.digest, before, 'stable when nothing changed');
  await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'next dev --turbo' } }));
  const after = (await detectActions(root, 'linux')).actions[0]!.digest;
  assert.notEqual(after, before);
  assert.equal(approvalState({ digest: before, approvedAt: '', port: null }, after), 'changed');
  assert.equal(approvalState({ digest: after, approvedAt: '', port: null }, after), 'approved');
  assert.equal(approvalState(undefined, after), 'new');

  const gradle = await project({ 'build.gradle': 'plugins { id "java" }\n', gradlew: '' });
  const gradleBefore = (await detectActions(gradle, 'linux')).actions[0]!.digest;
  await mkdir(join(gradle, 'gradle', 'wrapper'), { recursive: true });
  await writeFile(join(gradle, 'gradle', 'wrapper', 'gradle-wrapper.properties'), 'distributionUrl=https\\://example.invalid/gradle.zip\n');
  assert.notEqual((await detectActions(gradle, 'linux')).actions[0]!.digest, gradleBefore, 'a changed wrapper distribution needs review');
});

const present = (...paths: string[]): Exists => async path => paths.includes(path);

test('a project wrapper runs through /bin/sh on macOS and Linux, so a lost execute bit does not matter', async () => {
  const launch = await resolveLaunch({ file: 'gradlew', inProject: true, args: ['bootRun'] }, '/work/orders api', 'darwin', { PATH: '/usr/bin' }, present('/work/orders api/gradlew'));
  assert.deepEqual(launch, { ok: true, launch: { file: '/bin/sh', args: ['/work/orders api/gradlew', 'bootRun'], display: '/work/orders api/gradlew bootRun' } });
  const missing = await resolveLaunch({ file: 'gradlew', inProject: true, args: ['test'] }, '/work/x', 'linux', {}, present());
  assert.deepEqual(missing, { ok: false, error: 'gradlew is no longer in the project.' });
});

test('a tool is found on PATH (and Homebrew on macOS), or reported as missing', async () => {
  const found = await resolveLaunch({ file: 'pnpm', inProject: false, args: ['run', 'dev'] }, '/p', 'linux', { PATH: '/usr/bin:relative:/home/me/.local/bin' }, present('/home/me/.local/bin/pnpm'));
  assert.deepEqual(found, { ok: true, launch: { file: '/home/me/.local/bin/pnpm', args: ['run', 'dev'], display: '/home/me/.local/bin/pnpm run dev' } });
  const brew = await resolveLaunch({ file: 'pnpm', inProject: false, args: ['run', 'dev'] }, '/p', 'darwin', { PATH: '/usr/bin' }, present('/opt/homebrew/bin/pnpm'));
  assert.ok(brew.ok && brew.launch.file === '/opt/homebrew/bin/pnpm');
  const none = await resolveLaunch({ file: 'pnpm', inProject: false, args: ['run', 'dev'] }, '/p', 'linux', { PATH: '/usr/bin' }, present());
  assert.equal(none.ok, false);
});

test('on Windows a .cmd or .bat runs through cmd.exe /d /s /c with one quoted line, and only safe tokens', async () => {
  const env = { Path: 'C:\\Program Files\\nodejs;relative', SystemRoot: 'C:\\Windows' };
  const npm = await resolveLaunch({ file: 'npm', inProject: false, args: ['run', 'dev'] }, 'C:\\work\\shop', 'win32', env, present('C:\\Program Files\\nodejs\\npm.cmd'));
  assert.deepEqual(npm, {
    ok: true,
    launch: { file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/s', '/c', '""C:\\Program Files\\nodejs\\npm.cmd" run dev"'], windowsVerbatimArguments: true, display: 'C:\\Program Files\\nodejs\\npm.cmd run dev' },
  });
  const wrapper = await resolveLaunch({ file: 'gradlew.bat', inProject: true, args: ['bootRun'] }, 'C:\\work\\orders', 'win32', env, present('C:\\work\\orders\\gradlew.bat'));
  assert.ok(wrapper.ok && wrapper.launch.args[3] === '""C:\\work\\orders\\gradlew.bat" bootRun"');
  const exe = await resolveLaunch({ file: 'bun', inProject: false, args: ['run', 'dev'] }, 'C:\\p', 'win32', env, present('C:\\Program Files\\nodejs\\bun.exe'));
  assert.ok(exe.ok && exe.launch.file === 'C:\\Program Files\\nodejs\\bun.exe' && !exe.launch.windowsVerbatimArguments, 'an .exe runs directly');
  const special = await resolveLaunch({ file: 'gradlew.bat', inProject: true, args: ['test'] }, 'C:\\work\\a&b', 'win32', env, present('C:\\work\\a&b\\gradlew.bat'));
  assert.equal(special.ok, false, 'a folder name cmd.exe would interpret is refused');
  const badArg = await resolveLaunch({ file: 'npm', inProject: false, args: ['run', 'dev && calc'] }, 'C:\\p', 'win32', env, present('C:\\Program Files\\nodejs\\npm.cmd'));
  assert.equal(badArg.ok, false);
});

test('approvals are kept per project in the data home, can change and can be withdrawn', async () => {
  const store = new ApprovalStore(join(base, 'home-approvals'), () => new Date('2026-12-17T09:00:00Z'));
  const digest = 'a'.repeat(64);
  assert.deepEqual(await store.get('orders'), { schemaVersion: 1, approved: {} });
  await store.approve('orders', 'node:dev', digest, 3000);
  assert.deepEqual((await store.get('orders')).approved['node:dev'], { digest, approvedAt: '2026-12-17T09:00:00.000Z', port: 3000 });
  assert.deepEqual((await store.get('other')).approved, {}, 'per project');
  await store.revoke('orders', 'node:dev');
  assert.deepEqual((await store.get('orders')).approved, {});
  await assert.rejects(store.approve('../escape', 'node:dev', digest, null));
  await assert.rejects(store.approve('orders', 'shell:rm', digest, null));
  assert.equal(isActionId('maven:spring-boot:run'), true);
  assert.equal(isActionId('node:dev && calc'), false);
  assert.equal(validPort(80), 'invalid');
  assert.equal(validPort('8080'), 8080);
  assert.equal(validPort(''), null);
});

test('installed applications are found at their usual places only', async () => {
  const probe = (...dirs: string[]) => async (path: string) => dirs.includes(path);
  const mac = await availableApps('darwin', {}, '/Users/me', probe('/Applications/Visual Studio Code.app', '/Users/me/Applications/IntelliJ IDEA Ultimate.app'));
  assert.deepEqual(mac.map(app => [app.id, app.file, app.args]), [
    ['files', '/usr/bin/open', []],
    ['vscode', '/usr/bin/open', ['-a', '/Applications/Visual Studio Code.app']],
    ['idea', '/usr/bin/open', ['-a', '/Users/me/Applications/IntelliJ IDEA Ultimate.app']],
  ]);
  const windows = await availableApps('win32', { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', ProgramFiles: 'C:\\Program Files' }, 'C:\\Users\\me',
    probe('C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', 'C:\\Program Files\\JetBrains\\IntelliJ IDEA 2026.1\\bin\\idea64.exe'),
    async () => ['IntelliJ IDEA 2026.1', 'PyCharm 2026.1']);
  assert.deepEqual(windows.map(app => [app.id, app.file]), [
    ['files', 'C:\\Windows\\explorer.exe'],
    ['vscode', 'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe'],
    ['idea', 'C:\\Program Files\\JetBrains\\IntelliJ IDEA 2026.1\\bin\\idea64.exe'],
  ]);
  assert.deepEqual((await availableApps('darwin', {}, '/Users/me', probe())).map(app => app.id), ['files'], 'absent apps are not offered');
});

test('Gradle modules are read from settings as text, in both DSLs, never evaluated', () => {
  assert.deepEqual(gradleModules(`rootProject.name = 'shop'\ninclude ':orders-api', 'billing'\ninclude 'tools:lint-rules'\n`), [':orders-api', ':billing', ':tools:lint-rules']);
  assert.deepEqual(gradleModules('include(\n  ":api",\n  ":core"\n)\nincludeBuild("../plugins")\n'), [':api', ':core']);
  // Comments, computed names and anything that is not a plain path are left out.
  assert.deepEqual(gradleModules('// include ":old"\n/* include ":gone" */\ninclude(":ok")\ninclude(name)\ninclude ":bad name", ":$x", "../up"\n'), [':ok']);
  assert.equal(gradleModules(Array.from({ length: 60 }, (_, i) => `include ":m${i}"`).join('\n')).length, 40);
});

test('a module check runs only that module, with the wrapper, as an exact command', async () => {
  const root = await project({ 'settings.gradle': "include ':shop-orders'\n", 'build.gradle': 'plugins { id "java" }\n', 'gradlew.bat': '@echo off\n' });
  const windows = await detectActions(root, 'win32');
  const moduleTest = windows.actions.find(action => action.id === 'gradle:shop-orders:test')!;
  assert.equal(moduleTest.display, 'gradlew.bat :shop-orders:test');
  assert.deepEqual(moduleTest.program, { file: 'gradlew.bat', inProject: true, args: [':shop-orders:test'] });
  assert.equal(moduleTest.module, ':shop-orders');
  assert.equal(isActionId(moduleTest.id), true);
  // Resolvable on Windows through cmd with validated tokens only.
  const launch = await resolveLaunch(moduleTest.program, 'C:\\work\\shop', 'win32', { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }, present('C:\\work\\shop\\gradlew.bat'));
  assert.equal(launch.ok, true);
});

test('discovery finds Spring Boot in a Gradle module, counts modules, and never follows a module link', async () => {
  const { mkdtemp, mkdir, writeFile, symlink, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { detectActions } = await import('../lib/server/actions/detect');
  const base = await mkdtemp(join(tmpdir(), 'ax-detect-modules-'));
  try {
    const root = join(base, 'repo');
    await mkdir(join(root, 'api'), { recursive: true });
    await mkdir(join(root, 'core'), { recursive: true });
    await writeFile(join(root, 'settings.gradle'), "rootProject.name = 'demo'\ninclude 'api', 'core'\n");
    await writeFile(join(root, 'build.gradle'), "plugins { id 'java' }\n");
    await writeFile(join(root, 'api', 'build.gradle'), "plugins { id 'org.springframework.boot' version '3.5.0' }\n");
    await writeFile(join(root, 'Dockerfile'), 'FROM scratch\n');
    const found = await detectActions(root, 'darwin');
    assert.ok(found.found.includes('Spring Boot, Gradle'), found.found.join(' | '));
    assert.ok(found.found.includes('Gradle multi-module (2 modules)'));
    assert.ok(found.found.includes('Dockerfile (not built by Axio)'));
    assert.ok(found.actions.some(action => action.id === 'gradle:bootRun'));

    // The same Boot plugin reached only through a linked module folder is not read.
    const outside = join(base, 'outside');
    await mkdir(outside);
    await writeFile(join(outside, 'build.gradle'), "plugins { id 'org.springframework.boot' }\n");
    const linked = join(base, 'linked');
    await mkdir(linked);
    await writeFile(join(linked, 'settings.gradle'), "include 'api'\n");
    await writeFile(join(linked, 'build.gradle'), "plugins { id 'java' }\n");
    await symlink(outside, join(linked, 'api'));
    const viaLink = await detectActions(linked, 'darwin');
    assert.ok(viaLink.found.includes('Gradle'), viaLink.found.join(' | '));
    assert.equal(viaLink.actions.some(action => action.id === 'gradle:bootRun'), false);

    const vue = join(base, 'vue');
    await mkdir(vue);
    await writeFile(join(vue, 'package.json'), JSON.stringify({ dependencies: { vue: '3', vite: '5' }, scripts: { dev: 'vite' } }));
    assert.ok((await detectActions(vue, 'darwin')).found.includes('Vue (npm)'));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
