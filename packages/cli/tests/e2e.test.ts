import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * The whole adoption, run the way a person runs it: copy a repository that looks
 * like a real one, then `init` → `init --write` → `doctor` → `validate`, and check
 * that each step actually succeeded rather than merely printed something.
 *
 * Fixtures are copied into a temporary directory first. A test that wrote into
 * `tests/fixtures` would leave a half-adopted project in the repository and pass on
 * the second run for the wrong reason.
 *
 * Nothing here executes a project build. Adoption and the doctor only read
 * manifests; no test runs a declared command.
 */

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const tsx = import.meta.resolve('tsx');

function ax(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, ['--import', tsx, entry, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, npm_lifecycle_event: '' },
  });
}

/** Copies a fixture into a fresh temporary directory named after the project. */
function checkout(
  t: { after(fn: () => unknown): void },
  fixture: string,
  directory = fixture,
): string {
  const base = mkdtempSync(join(tmpdir(), 'ax-e2e-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, directory);
  cpSync(join(fixtures, fixture), root, { recursive: true });
  return root;
}

interface Adoption {
  root: string;
  profile: string;
}

/** Runs the documented adoption sequence and asserts every step succeeded. */
function adopt(root: string, ...initArgs: string[]): Adoption {
  const preview = ax(root, 'init', ...initArgs);
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.match(preview.stdout, /Nothing was written/);

  const written = ax(root, 'init', '--write', ...initArgs);
  assert.equal(written.status, 0, written.stdout + written.stderr);

  const doctor = ax(root, 'doctor', '.ax/project.yaml');
  assert.equal(doctor.status, 0, doctor.stdout + doctor.stderr);
  assert.match(doctor.stdout, /project\.yaml\s+PASS/);

  const validate = ax(root, 'validate', '.ax/project.yaml');
  assert.equal(validate.status, 0, validate.stdout + validate.stderr);
  assert.match(validate.stdout, /No commands were run\./);

  const profile = /Profile: (\S+)/.exec(preview.stdout)?.[1] ?? '';
  return { root, profile };
}

test('adoption writes context starters carrying the evidence it found', t => {
  /*
   * The documented flow: `ax init` to review the inventory, `ax init --write` to
   * create the missing starters, then complete them with verified facts. What
   * matters end-to-end is that a starter arrives pre-loaded with paths a person can
   * open, and that it says plainly which parts discovery could not answer.
   */
  const root = checkout(t, 'nextjs', 'storefront');
  adopt(root);

  const frontend = readFileSync(join(root, '.ax', 'context', 'frontend.md'), 'utf8');
  assert.match(frontend, /storefront/);
  assert.match(frontend, /`next\.config\.ts`/);
  assert.match(frontend, /## What discovery could not answer/);
  // The evidence is offered as something to check, never as something established.
  assert.match(frontend, /evidence of layout/);

  // An area with no signal still gets the two documents every project needs, and
  // says outright that nothing was found rather than implying an answer.
  const domain = readFileSync(join(root, '.ax', 'context', 'domain.md'), 'utf8');
  assert.match(domain, /Nothing was found for this area/);
  assert.equal(existsSync(join(root, '.ax', 'context', 'backend.md')), false);

  // Every reference the declaration makes resolves, so the doctor stays clean.
  const doctor = ax(root, 'doctor', '.ax/project.yaml');
  assert.match(doctor.stdout, /frontend\s+PRESENT/);
  assert.doesNotMatch(doctor.stdout, /UNDECLARED/);
});

test('a Next.js repository adopts and keeps the gates its own manifest supports', t => {
  const root = checkout(t, 'nextjs', 'storefront');
  const { profile } = adopt(root);

  assert.equal(profile, 'nextjs-react');
  const declaration = readFileSync(join(root, '.ax', 'project.yaml'), 'utf8');
  assert.match(declaration, /^ {2}lint: npm run lint$/m);
  assert.match(declaration, /^ {2}typecheck: npm run typecheck$/m);
  assert.match(declaration, /^ {2}test: npm test$/m);
  assert.match(declaration, /^ {2}integration_test: npm run test:e2e$/m);
  for (const gate of ['lint', 'typecheck', 'tests', 'integration_tests']) {
    assert.match(declaration, new RegExp(`^ {2}${gate}: true$`, 'm'));
  }
  // Permissions default closed, whatever the project turns out to be.
  for (const denied of [
    'direct_main_push', 'force_push', 'production_deploy', 'database_write', 'secrets_access',
  ]) {
    assert.match(declaration, new RegExp(`^ {2}${denied}: false$`, 'm'));
  }
});

test('a plain Node repository is not mistaken for a Next.js application', t => {
  const root = checkout(t, 'plain-node', 'ledger-api');

  const preview = ax(root, 'init');
  assert.equal(preview.status, 1, 'no evidence means no recommendation');
  assert.match(preview.stdout, /nothing here identifies which profile serves it/);
  assert.match(preview.stdout, /nextjs-react: not confirmed/);
  assert.deepEqual(readdirSync(root), ['package.json'], 'a blocked plan writes nothing');

  // It can still be adopted; the person just has to say so.
  const chosen = adopt(root, '--profile', 'nextjs-react');
  assert.equal(chosen.profile, 'nextjs-react');
  const forced = ax(root, 'init', '--profile', 'nextjs-react');
  assert.match(forced.stdout, /Nothing at this root confirms "nextjs-react"/);
});

test('a repository with two build systems refuses to pick one', t => {
  const root = checkout(t, 'nextjs', 'hybrid-service');
  writeFileSync(join(root, 'pom.xml'), '<project><modelVersion>4.0.0</modelVersion></project>\n');

  const preview = ax(root, 'init');
  assert.equal(preview.status, 1);
  assert.match(preview.stdout, /Several build systems are present/);
  assert.match(preview.stdout, /Choose one with --profile/);
  assert.ok(!readdirSync(root).includes('.ax'));
});

test('an existing AGENTS.md survives byte for byte, and gets a template beside it', t => {
  const root = checkout(t, 'nextjs', 'documented-service');
  const mine = '# Our own instructions\n\nDo not merge anything into this automatically.\n';
  writeFileSync(join(root, 'AGENTS.md'), mine);

  adopt(root);

  assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8'), mine);
  assert.match(
    readFileSync(join(root, '.ax', 'AGENTS.template.md'), 'utf8'),
    /repository instructions/,
  );
});

test('an existing Claude workspace is never partially rewritten', t => {
  const root = checkout(t, 'nextjs', 'claude-service');
  adopt(root);

  const files = [
    join(root, '.claude', 'CLAUDE.md'),
    join(root, '.claude', 'settings.json'),
    join(root, '.claude', 'skills', 'ax-task', 'SKILL.md'),
  ];
  const edited = files.map((file, index) => {
    const contents = `edited by hand ${index}\n`;
    writeFileSync(file, contents);
    return contents;
  });

  const again = ax(root, 'init', '--write');
  assert.equal(again.status, 0, again.stderr);
  files.forEach((file, index) => {
    assert.equal(readFileSync(file, 'utf8'), edited[index], `${file} was modified`);
  });
});

test('an invalid project name is refused, and --name gives a way through', t => {
  const root = checkout(t, 'nextjs', '9-Store Front!');

  const refused = ax(root, 'init');
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /Pass --name to choose one|is not a valid project name/);

  const named = adopt(root, '--name', 'storefront');
  assert.equal(named.profile, 'nextjs-react');
  assert.match(
    readFileSync(join(root, '.ax', 'project.yaml'), 'utf8'),
    /^ {2}name: storefront$/m,
  );
});

test('an empty directory is refused rather than adopted', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-e2e-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  const result = ax(base, 'init');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /No build manifest was found/);
  assert.deepEqual(readdirSync(base), []);
});

test('an unknown profile is refused, and says which ones exist', t => {
  const root = checkout(t, 'nextjs', 'storefront');
  const result = ax(root, 'init', '--profile', 'rails');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Unknown profile "rails"/);
  assert.match(result.stdout, /nextjs-react/);
});
