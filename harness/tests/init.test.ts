import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  applyInit, inspectProject, planInit, toProjectName,
  type AdapterPack, type QualityActor,
} from '../index.js';

/**
 * `ax init` is the first command that writes to someone else's repository, so these
 * tests care most about what it refuses to touch, and about whether what it produces
 * actually works. A generated declaration that then fails validation would make a
 * schema error the first experience of the harness.
 */

const HUMAN: QualityActor = { kind: 'human-cli' };

async function project(
  t: { after(fn: () => unknown): void },
  files: Record<string, string>,
  directory = 'demo-service',
): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'ax-init-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, directory);
  const { mkdir } = await import('node:fs/promises');
  await mkdir(root, { recursive: true });
  for (const [name, body] of Object.entries(files)) await writeFile(join(root, name), body);
  return root;
}

/** The smallest manifest that confirms the Next.js profile: a dependency, no scripts. */
const NEXT = JSON.stringify({ name: 'demo-service', private: true, dependencies: { next: '16.3.4' } }) + '\n';

test('planning proposes files without creating any of them', async t => {
  const root = await project(t, { 'package.json': NEXT });
  const plan = await planInit({ root });

  assert.deepEqual(plan.detection.manifests, ['package.json']);
  assert.equal(plan.profile?.id, 'nextjs-react');
  assert.equal(plan.profile?.source, 'detected');
  assert.equal(plan.name, 'demo-service');
  // Core proposes the vendor-neutral adoption and nothing else. A particular
  // assistant's workspace arrives through a pack, which is a caller's decision.
  assert.deepEqual(
    plan.files.map(file => file.path),
    ['.ax/project.yaml', '.ax/.gitignore', '.ax/context/architecture.md',
      '.ax/context/domain.md', '.ax/context/frontend.md', '.ax/context/database.md', 'AGENTS.md'],
  );
  assert.ok(plan.files.every(file => file.status === 'create'));

  // The whole point of a plan: the directory is untouched until something applies it.
  assert.deepEqual(await readdir(root), ['package.json']);
});

test('an adapter pack is planned like everything else, not written past the plan', async t => {
  const root = await project(t, { 'package.json': NEXT });
  const pack: AdapterPack = (name, profile) => [
    { path: '.vendor/entry.md', contents: `# ${name} / ${profile}\n`, note: 'vendor entrypoint' },
  ];
  const plan = await planInit({ root, packs: [pack] });

  const vendor = plan.files.find(file => file.path === '.vendor/entry.md');
  assert.equal(vendor?.status, 'create');
  assert.equal(vendor?.contents, '# demo-service / nextjs-react\n');
  assert.deepEqual(await readdir(root), ['package.json'], 'a pack does not write either');

  await applyInit(plan);
  assert.match(await readFile(join(root, '.vendor', 'entry.md'), 'utf8'), /demo-service/);
});

test('a pack file that already exists is kept, exactly like a core one', async t => {
  const root = await project(t, { 'package.json': NEXT });
  const pack: AdapterPack = () => [
    { path: 'VENDOR.md', contents: 'generated\n', note: 'vendor entrypoint' },
  ];
  await writeFile(join(root, 'VENDOR.md'), 'mine\n');

  const plan = await planInit({ root, packs: [pack] });
  assert.equal(plan.files.find(file => file.path === 'VENDOR.md')?.status, 'exists');

  await applyInit(plan);
  assert.equal(await readFile(join(root, 'VENDOR.md'), 'utf8'), 'mine\n');
});

test('what init generates validates, resolves, and passes the doctor', async t => {
  /*
   * The strongest thing this phase can assert. A template that produced a
   * declaration the harness then rejected would be worse than no template.
   */
  const root = await project(t, { 'package.json': NEXT });
  const applied = await applyInit(await planInit({ root }));
  assert.equal(applied.complete, true);

  const report = await inspectProject({
    file: join(root, '.ax', 'project.yaml'),
    root,
    actor: HUMAN,
  });
  assert.equal(report.configuration.status, 'pass', JSON.stringify(report.configuration.issues));
  assert.equal(report.profile?.id, 'nextjs-react');
  assert.equal(report.buildSystem?.id, 'node');
  // Every declared context reference resolves, because init wrote the files too.
  assert.deepEqual(report.context.map(entry => entry.status), ['present', 'present', 'present', 'present']);
  // A gate is enabled only where the profile or the project supplies a command, so
  // none is ever enabled without something to run. This manifest declares no scripts, so
  // only the profile's gates are on.
  assert.equal(report.quality.find(gate => gate.stage === 'build')?.availability, 'available');
  assert.equal(report.quality.find(gate => gate.stage === 'lint')?.availability, 'disabled');
});

test('an existing file is kept, and AGENTS.md gets a template beside it instead', async t => {
  const root = await project(t, {
    'package.json': NEXT,
    'AGENTS.md': '# Existing instructions\n\nWork nobody wants merged automatically.\n',
  });
  const plan = await planInit({ root });

  const agents = plan.files.find(file => file.path === 'AGENTS.md');
  assert.equal(agents?.status, 'exists');
  const template = plan.files.find(file => file.path === '.ax/AGENTS.template.md');
  assert.equal(template?.status, 'create', 'a template is offered rather than a merge');

  await applyInit(plan);
  assert.equal(
    await readFile(join(root, 'AGENTS.md'), 'utf8'),
    '# Existing instructions\n\nWork nobody wants merged automatically.\n',
    'the existing file must be byte-for-byte unchanged',
  );
  assert.ok((await readFile(join(root, '.ax', 'AGENTS.template.md'), 'utf8')).includes('Merge into your own'));
});

test('a file appearing between planning and writing is still not overwritten', async t => {
  /*
   * Refusing to overwrite is a property of the `wx` open flag rather than of a check
   * performed while planning, so a file created in between is safe too.
   */
  const root = await project(t, { 'package.json': NEXT });
  const plan = await planInit({ root });
  const { mkdir } = await import('node:fs/promises');
  await mkdir(join(root, '.ax'), { recursive: true });
  await writeFile(join(root, '.ax', 'project.yaml'), 'written by somebody else\n');

  const applied = await applyInit(plan);
  assert.equal(applied.complete, false);
  assert.equal(
    applied.written.find(result => result.path === '.ax/project.yaml')?.outcome,
    'skipped-exists',
  );
  assert.equal(await readFile(join(root, '.ax', 'project.yaml'), 'utf8'), 'written by somebody else\n');
});

test('several build systems refuse a recommendation rather than picking one', async t => {
  const root = await project(t, {
    'pom.xml': '<project><modelVersion>4.0.0</modelVersion></project>\n',
    'package.json': '{"name":"x","private":true}\n',
  });
  const plan = await planInit({ root });

  assert.equal(plan.profile, null);
  assert.ok(plan.blockers.some(item => /Choose one with --profile/.test(item)));
  assert.deepEqual(plan.files, [], 'a plan with blockers proposes nothing');
  assert.deepEqual(await applyInit(plan), { written: [], complete: false });
});

test('no manifest, and an unknown profile, each refuse rather than guess', async t => {
  const bare = await project(t, { 'readme.txt': 'nothing here\n' });
  const none = await planInit({ root: bare });
  assert.equal(none.profile, null);
  assert.ok(none.blockers.some(item => /No build manifest was found/.test(item)));

  const unknown = await planInit({ root: bare, profile: 'no-such-profile' });
  assert.ok(unknown.blockers.some(item => /Unknown profile/.test(item)));
  assert.deepEqual(unknown.files, []);
});

test('a directory name that cannot be a project name asks for one', async t => {
  assert.equal(toProjectName('/tmp/My Service'), 'my-service');
  assert.equal(toProjectName('/tmp/123'), null, 'a name must start with a letter');
  assert.equal(toProjectName('/tmp/___'), null);

  const root = await project(t, { 'package.json': NEXT }, '123');
  const plan = await planInit({ root });
  assert.ok(plan.blockers.some(item => /Pass --name/.test(item)));

  const named = await planInit({ root, name: 'chosen-name' });
  assert.deepEqual(named.blockers, []);
  assert.ok(named.files.some(file => file.contents.includes('name: chosen-name')));
});

test('generated commands come from the project manifest, not only the profile', async t => {
  /*
   * The regression this exists for. A declaration built from the profile alone
   * switched off tests in a repository with a test script, and the doctor then had
   * to report an omission the generator had just created.
   */
  const root = await project(t, {
    'package.json': JSON.stringify({
      name: 'ui', private: true,
      // A dependency, because a package.json alone no longer selects a stack profile.
      dependencies: { next: '16.3.4', react: '19.3.0' },
      scripts: { build: 'next build', test: 'vitest run', lint: 'eslint .', 'test:e2e': 'playwright test' },
    }),
  });
  const plan = await planInit({ root });
  const declaration = plan.files.find(file => file.path === '.ax/project.yaml')?.contents ?? '';

  assert.match(declaration, /^ {2}build: npm run build$/m);
  assert.match(declaration, /^ {2}test: npm test$/m, 'npm test is the built-in spelling');
  assert.match(declaration, /^ {2}lint: npm run lint$/m);
  assert.match(declaration, /^ {2}integration_test: npm run test:e2e$/m);
  // Every detected command switches its gate on, or declaring it would be pointless.
  assert.match(declaration, /^ {2}tests: true$/m);
  assert.match(declaration, /^ {2}lint: true$/m);
  assert.match(declaration, /^ {2}integration_tests: true$/m);
});

test('a project whose manifest declares nothing keeps the profile defaults alone', async t => {
  const root = await project(t, { 'package.json': NEXT });
  const plan = await planInit({ root });
  const declaration = plan.files.find(file => file.path === '.ax/project.yaml')?.contents ?? '';

  assert.match(declaration, /^commands:\n {2}\{\}$/m, 'nothing is invented');
  assert.match(declaration, /^ {2}integration_tests: false$/m);
  assert.match(declaration, /^ {2}build: true$/m, 'the profile still supplies build');
});

test('a script name a shell would read is refused rather than declared', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({
      name: 'x', private: true, dependencies: { next: '16.3.4' },
      scripts: { build: 'tsc', 'lint && rm -rf /': 'evil' },
    }),
  });
  const plan = await planInit({ root });
  const declaration = plan.files.find(file => file.path === '.ax/project.yaml')?.contents ?? '';
  assert.doesNotMatch(declaration, /rm -rf/);
  assert.match(declaration, /^ {2}lint: false$/m);
});

test('a starter is proposed for each area discovery found, and carries its evidence', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({
      name: 'ui', private: true,
      dependencies: { next: '16.3.4', react: '19.3.0' },
      scripts: { build: 'next build', test: 'vitest run' },
    }),
    'next.config.ts': 'export default {};\n',
    'Dockerfile': 'FROM node:24\n',
  });
  const plan = await planInit({ root });

  // Architecture, domain and database always; frontend, testing and operations
  // because something was actually found for each of them.
  assert.deepEqual(
    plan.files.filter(file => file.path.startsWith('.ax/context/')).map(file => file.path),
    [
      '.ax/context/architecture.md', '.ax/context/domain.md', '.ax/context/frontend.md',
      '.ax/context/database.md', '.ax/context/testing.md', '.ax/context/operations.md',
    ],
  );
  // Nothing was found for the backend, so no starter claims there is one.
  assert.equal(plan.files.some(file => file.path === '.ax/context/backend.md'), false);

  const declaration = plan.files.find(file => file.path === '.ax/project.yaml')?.contents ?? '';
  assert.match(declaration, /^ {2}frontend: \.ax\/context\/frontend\.md$/m);
  assert.match(declaration, /^ {2}operations: \.ax\/context\/operations\.md$/m);
  assert.doesNotMatch(declaration, /^ {2}backend:/m);

  const frontend = plan.files.find(file => file.path === '.ax/context/frontend.md')?.contents ?? '';
  assert.match(frontend, /Next\.js configuration is present — `next\.config\.ts`/);
  assert.match(frontend, /## What discovery could not answer/);

  // An area with no evidence says so, rather than presenting an empty section as if
  // the question had been considered.
  const domain = plan.files.find(file => file.path === '.ax/context/domain.md')?.contents ?? '';
  assert.match(domain, /Nothing was found for this area\. Looked for: /);
});

test('the inventory is reported even when no adoption can be proposed', async t => {
  /*
   * A blocked preview is exactly when a person most needs to see what is in their
   * repository, because that is what tells them which profile to choose.
   */
  const root = await project(t, {
    'pom.xml': '<project><modelVersion>4.0.0</modelVersion></project>\n',
    'package.json': '{"name":"x","private":true}\n',
  });
  const plan = await planInit({ root });

  assert.notDeepEqual(plan.blockers, []);
  assert.deepEqual(plan.files, []);
  assert.deepEqual(plan.inventory.areas.map(area => area.id).slice(0, 2), ['architecture', 'domain']);
  assert.ok(plan.inventory.bounds.some(bound => /No directory was scanned recursively/.test(bound)));
});

test('a context file that already exists is kept, and its content is untouched', async t => {
  const root = await project(t, { 'package.json': NEXT });
  const { mkdir } = await import('node:fs/promises');
  await mkdir(join(root, '.ax', 'context'), { recursive: true });
  await writeFile(join(root, '.ax', 'context', 'architecture.md'), '# Architecture\n\nWritten by a person, months ago.\n');

  const plan = await planInit({ root });
  assert.equal(
    plan.files.find(file => file.path === '.ax/context/architecture.md')?.status,
    'exists',
  );

  await applyInit(plan);
  assert.equal(
    await readFile(join(root, '.ax', 'context', 'architecture.md'), 'utf8'),
    '# Architecture\n\nWritten by a person, months ago.\n',
    'a starter must never replace a document somebody wrote',
  );
  // The rest of the adoption still happened around it.
  assert.ok((await readFile(join(root, '.ax', 'context', 'domain.md'), 'utf8')).length > 0);
});

test('what init generates for a multi-area project still passes the doctor', async t => {
  /*
   * The declaration now references up to seven documents, so the check that every
   * generated reference resolves matters more than it did with three.
   */
  const root = await project(t, {
    'package.json': JSON.stringify({
      name: 'ui', private: true,
      dependencies: { next: '16.3.4', react: '19.3.0' },
      scripts: { build: 'next build', test: 'vitest run', lint: 'eslint .' },
    }),
    'next.config.ts': 'export default {};\n',
    'Dockerfile': 'FROM node:24\n',
  });
  const applied = await applyInit(await planInit({ root }));
  assert.equal(applied.complete, true);

  const report = await inspectProject({ file: join(root, '.ax', 'project.yaml'), root, actor: HUMAN });
  assert.equal(report.configuration.status, 'pass', JSON.stringify(report.configuration.issues));
  assert.ok(report.context.length >= 6);
  assert.ok(
    report.context.every(entry => entry.status === 'present'),
    'every generated context reference must resolve to the file init wrote',
  );
  // Adoption wrote a document for every area it found, so nothing is left undeclared.
  assert.deepEqual(report.contextGaps, []);
});

test('adoption keeps recorded runs out of the project history', async t => {
  /*
   * Executing gates writes a run record under .ax/runs/. That is local evidence about
   * one machine at one moment, and committing it would put a claim about a run into a
   * history that cannot verify it. The rule lives inside .ax rather than being
   * appended to the project's own .gitignore, because init must never modify a file
   * the project already owns.
   */
  const root = await project(t, { 'package.json': NEXT });
  const plan = await planInit({ root });

  const ignore = plan.files.find(file => file.path === '.ax/.gitignore');
  assert.equal(ignore?.status, 'create');
  assert.match(ignore?.contents ?? '', /^runs\/$/m);

  await applyInit(plan);
  assert.match(await readFile(join(root, '.ax', '.gitignore'), 'utf8'), /^runs\/$/m);
});
