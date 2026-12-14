import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * These tests drive the executable the way a person does, through a child process,
 * because exit codes and stream routing are part of what a CLI promises. The
 * dispatcher's in-process behaviour is covered separately in `run.test.ts`.
 */

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
// Resolved absolutely, because some cases below run the CLI from a temporary
// directory that has no node_modules of its own.
const tsx = import.meta.resolve('tsx');

function runIn(cwd: string, args: readonly string[]) {
  return spawnSync(process.execPath, ['--import', tsx, entry, ...args], {
    cwd,
    encoding: 'utf8',
    // The invocation hint reads this, and a stray value from the outer npm run
    // would make the CLI advise `npm run ax --` inside someone else's project.
    env: { ...process.env, npm_lifecycle_event: '' },
  });
}

function run(...args: string[]) {
  return runIn(repositoryRoot, args);
}

test('CLI validates the repository declaration and states its execution boundary', () => {
  const result = run('validate');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No commands were run/);
});

test('CLI returns nonzero for missing configuration and invalid usage', () => {
  assert.equal(run('validate', 'missing.yaml').status, 1);
  assert.equal(run('run').status, 2);
  assert.equal(run('quality', '--unknown').status, 2);
  assert.equal(run('validate', 'one', 'two').status, 2);
});

test('CLI prints help and version without touching a project', () => {
  for (const flag of ['--help', '-h']) {
    const result = run(flag);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Usage: ax <command>/);
    for (const command of ['init', 'doctor', 'validate', 'quality', 'policy', 'git', 'pr', 'ci', 'deploy']) {
      assert.match(result.stdout, new RegExp(`\\n  ${command}\\s{2,}\\S`), `${command} is missing from help`);
    }
  }
  // No arguments is a request for help, not an error.
  const bare = run();
  assert.equal(bare.status, 0, bare.stderr);
  assert.match(bare.stdout, /Usage: ax <command>/);

  for (const flag of ['--version', '-v']) {
    const result = run(flag);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+/);
  }
});

test('CLI reports an unknown command on stderr, with help and a usage exit code', () => {
  const result = run('merge');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Unknown command "merge"/);
  assert.match(result.stderr, /Usage: ax <command>/, 'help belongs with the error that caused it');
  assert.equal(result.stdout, '', 'a usage failure is not output');
});

test('CLI explains a single command without running it', () => {
  const result = run('init', '--help');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: ax init/);
  assert.match(result.stdout, /--write/);
  assert.doesNotMatch(result.stdout, /AX Project Init/, '--help must not start an adoption');
});

test('CLI prints the capability matrix and says which part of it is enforced', () => {
  const result = run('policy');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /A row is enforced only where an AX command checks it before acting/);
  assert.match(result.stdout, /git or gh typed into a shell is unaffected/);
  assert.match(result.stdout, /run_tests\s+medium\s+codebase\s+quality --execute\s+yes/);
  assert.match(result.stdout, /comment_issue_or_pr\s+medium\s+github\s+declared\s+no/);
  assert.match(result.stdout, /production_deploy\s+high\s+none\s+deploy\s+DENIED\s+denied to every agent/);
  assert.match(result.stdout, /database_write\s+high\s+database\s+declared\s+DENIED\s+denied to every agent/);
  assert.match(result.stdout, /create_pull_request.*human approval required/);
  assert.equal(run('policy', 'extra').status, 2);
});

test('CLI prints the quality plan and refuses to call an unrun gate a pass', () => {
  const result = run('quality');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Pipeline passed: false/);
  assert.match(result.stdout, /unrun is not a pass/);
  assert.match(result.stdout, /eval\s+not-applicable/);
  assert.match(result.stdout, /build\s+ready\s+project\s+npm run build/);
  assert.match(result.stdout, /lint\s+ready\s+project\s+npm run lint/);
  assert.match(result.stdout, /integration_tests\s+ready\s+project\s+npm run e2e/);
  assert.equal(run('quality', 'one', 'two').status, 2);
});

test('CLI keeps execution behind the quality --execute flag', () => {
  const result = run('quality');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No gate was executed/);
  assert.doesNotMatch(result.stdout, /AX Quality Run/);
});

test('CLI executes quality commands and reports manual gates as incomplete', t => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'ax-quality-cli-'));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));
  mkdirSync(join(projectRoot, '.ax'));
  writeFileSync(join(projectRoot, 'package.json'), '{"name":"quality-fixture","private":true}');
  writeFileSync(join(projectRoot, 'pass.js'), "process.stdout.write('verified');\n");
  writeFileSync(join(projectRoot, '.ax', 'project.yaml'), `schemaVersion: 1
project:
  name: quality-fixture
  mode: single-repo
  profile: harness-tooling
context: {}
commands:
  build: node pass.js
tools:
  codebase: { enabled: true }
  docs: { enabled: true }
  github: { enabled: false }
  database: { enabled: false, mode: metadata-only }
permissions:
  direct_main_push: false
  force_push: false
  production_deploy: false
  database_write: false
  secrets_access: false
quality:
  build: true
  lint: false
  typecheck: false
  tests: false
  integration_tests: false
  security: false
  review: true
  eval: false
  human_approval: true
limits:
  max_retries: 0
  max_duration_seconds: 10
`);

  const result = run('quality', '--execute', join(projectRoot, '.ax', 'project.yaml'));
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /AX Quality Run/);
  assert.match(result.stdout, /Project: quality-fixture/);
  assert.match(result.stdout, /BUILD[\s\S]*Status: PASSED/);
  assert.match(result.stdout, /INDEPENDENT REVIEW[\s\S]*Status: UNRUN[\s\S]*Manual/);
  assert.match(result.stdout, /FINAL RESULT\s+INCOMPLETE/);
  assert.match(result.stdout, /Recorded:/);
  const files = readdirSync(join(projectRoot, '.ax', 'runs'));
  assert.equal(files.length, 1);
  const record = JSON.parse(readFileSync(join(projectRoot, '.ax', 'runs', files[0] ?? ''), 'utf8'));
  assert.equal(record.kind, 'recorded');
  assert.equal(record.source, 'local-executor');
  assert.equal(record.finalStatus, 'incomplete');
});

test('CLI doctor reports a project factually and runs no command', () => {
  const result = run('doctor');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /AX Project Doctor/);
  assert.match(result.stdout, /profile\s+harness-tooling/);
  assert.match(result.stdout, /Build\s+AVAILABLE/);
  assert.match(result.stdout, /github\s+DISABLED/);
  assert.match(result.stdout, /authorization\s+allowed/);
  assert.match(result.stdout, /No project command was executed/);
  // No invented readiness score. Diagnostics are factual or they are not offered.
  assert.equal(/\b\d{1,3}%/.test(result.stdout), false, 'the doctor must not score readiness');
  assert.equal(run('doctor', '--nope').status, 2);
});

test('CLI doctor exits nonzero for a project that has not adopted the harness', () => {
  const result = run('doctor', 'no-such-project/.ax/project.yaml');
  assert.equal(result.status, 1, 'an unusable project is a failure, not a clean report');
  assert.match(result.stdout, /project.yaml\s+FAIL/);
  assert.match(result.stdout, /has not adopted the harness yet/);
});

test('CLI init plans without writing, and only writes when told to', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-init-cli-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'demo-service');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));

  const planned = run('init', projectRoot);
  assert.equal(planned.status, 0, planned.stderr);
  assert.match(planned.stdout, /Profile: nextjs-react \(detected\)/);
  assert.match(planned.stdout, /create\s+\.ax\/project\.yaml/);
  assert.match(planned.stdout, /Nothing was written/);
  assert.match(planned.stdout, /`ax init --write`/, 'the advice must name the executable that was run');
  assert.deepEqual(readdirSync(projectRoot), ['package.json'], 'planning must create nothing');

  const written = run('init', '--write', projectRoot);
  assert.equal(written.status, 0, written.stderr);
  assert.match(written.stdout, /written\s+\.ax\/project\.yaml/);
  assert.match(written.stdout, /Next: ax doctor /);
  assert.deepEqual(readdirSync(projectRoot).sort(), ['.ax', '.claude', 'AGENTS.md', 'package.json']);

  // The generated declaration is immediately usable, which is the point of it.
  const doctor = run('doctor', join(projectRoot, '.ax', 'project.yaml'));
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.match(doctor.stdout, /project\.yaml\s+PASS/);

  // Re-running writes nothing further and replaces nothing.
  const again = run('init', '--write', projectRoot);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /skipped-exists\s+\.ax\/project\.yaml/);
});

test('CLI init reports an inventory with its paths, its unknowns, and its bounds', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-init-inventory-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'storefront');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'package.json'), JSON.stringify({
    name: 'storefront', private: true,
    dependencies: { next: '16.3.4', react: '19.3.0' },
    scripts: { build: 'next build', test: 'vitest run' },
  }));
  writeFileSync(join(projectRoot, 'next.config.ts'), 'export default {};\n');
  writeFileSync(join(projectRoot, 'Dockerfile'), 'FROM node:24\n');

  const result = run('init', projectRoot);
  assert.equal(result.status, 0, result.stderr);

  assert.match(result.stdout, /Project inventory/);
  assert.match(result.stdout, /Build roots searched: \./);
  // A finding names what was observed and the path behind it, so it can be checked.
  assert.match(result.stdout, /Next\.js configuration is present/);
  assert.match(result.stdout, /next\.config\.ts/);
  assert.match(result.stdout, /Dockerfile/);
  // An area with nothing found says unknown, and says where it looked.
  assert.match(result.stdout, /Database\s+unknown/);
  assert.match(result.stdout, /looked for: /);
  // And the report states what it did not do, so none of it can be read as more.
  assert.match(result.stdout, /No directory was scanned recursively/);
  assert.match(result.stdout, /No project command, build, test, or migration was run/);

  // Starters follow the evidence: frontend and operations yes, backend no.
  assert.match(result.stdout, /create\s+\.ax\/context\/frontend\.md/);
  assert.match(result.stdout, /create\s+\.ax\/context\/operations\.md/);
  assert.doesNotMatch(result.stdout, /\.ax\/context\/backend\.md/);
  assert.deepEqual(
    readdirSync(projectRoot).sort(),
    ['Dockerfile', 'next.config.ts', 'package.json'],
    'a preview creates nothing, inventory or not',
  );
});

test('CLI doctor names an area that exists with no context document', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-doctor-gap-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'gap-service');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));

  assert.equal(run('init', '--write', projectRoot).status, 0);
  // Something appears after the adoption, which is the ordinary way a gap opens.
  writeFileSync(join(projectRoot, 'Dockerfile'), 'FROM eclipse-temurin:21\n');

  const doctor = run('doctor', join(projectRoot, '.ax', 'project.yaml'));
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.match(doctor.stdout, /operations\s+UNDECLARED\s+found Dockerfile/);
  assert.match(doctor.stdout, /Optional: add operations context/);
  assert.match(doctor.stdout, /no source was scanned or read/);
});

test('CLI doctor fails when a database MCP server contradicts the declaration', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-doctor-mcp-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'mcp-service');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));

  assert.equal(run('init', '--write', projectRoot).status, 0);
  const declaration = join(projectRoot, '.ax', 'project.yaml');

  // Adoption declares database access off, and no server is configured yet.
  const clean = run('doctor', declaration);
  assert.equal(clean.status, 0, clean.stderr);

  /*
   * A database server is then configured in the client — the ordinary way the two
   * files drift apart. The declaration still says the tool is off.
   */
  writeFileSync(join(projectRoot, '.mcp.json'), JSON.stringify({
    mcpServers: { 'local-postgres': { command: 'npx', args: ['-y', '@example/mcp-postgres'] } },
  }));
  writeFileSync(
    declaration,
    readFileSync(declaration, 'utf8').replace(
      '  database:\n    enabled: false\n    mode: metadata-only',
      [
        '  database:',
        '    enabled: false',
        '    mode: metadata-only',
        '    targets:',
        '      - { id: local-dev, environment: local, disposable: true }',
        '    mcp:',
        '      - server: local-postgres',
        '        target: local-dev',
        '        tools:',
        '          - { name: list_tables, operation: metadata_read, arguments: [schema] }',
      ].join('\n'),
    ),
  );

  const result = run('doctor', declaration);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /Database MCP/);
  assert.match(result.stdout, /\[MISMATCH\] local-postgres/);
  assert.match(result.stdout, /Runtime enforcement of a database tool call is Planned/);
  // The configuration itself is valid; the disagreement is with the client, not in it.
  assert.match(result.stdout, /project\.yaml\s+PASS/);
});

test('CLI init defaults to the current directory', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-init-cwd-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'cwd-service');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'package.json'), JSON.stringify({ name: 'demo', private: true, dependencies: { next: '16.3.4' } }));

  const result = runIn(projectRoot, ['init']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Profile: nextjs-react \(detected\)/);
  assert.deepEqual(readdirSync(projectRoot), ['package.json']);
});

test('CLI init refuses to choose between build systems', t => {
  const base = mkdtempSync(join(tmpdir(), 'ax-init-cli-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, 'ambiguous-service');
  mkdirSync(projectRoot);
  writeFileSync(join(projectRoot, 'pom.xml'), '<project/>\n');
  writeFileSync(join(projectRoot, 'package.json'), '{"name":"x","private":true}\n');

  const result = run('init', projectRoot);
  assert.equal(result.status, 1, 'an ambiguous root is a failure, not a guess');
  assert.match(result.stdout, /Choose one with --profile/);
  assert.deepEqual(readdirSync(projectRoot).sort(), ['package.json', 'pom.xml']);
});

test('CLI doctor refuses a clean bill of health for a project that can do more', t => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'ax-unclaimed-'));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));
  mkdirSync(join(projectRoot, '.ax'));
  writeFileSync(
    join(projectRoot, 'package.json'),
    JSON.stringify({ name: 'f', private: true, scripts: { build: 'tsc', test: 'vitest run' } }),
  );
  writeFileSync(join(projectRoot, '.ax', 'project.yaml'), `schemaVersion: 1
project:
  name: unclaimed-fixture
  mode: single-repo
  profile: harness-tooling
context: {}
commands:
  build: node --version
tools:
  codebase: { enabled: true }
  docs: { enabled: true }
  github: { enabled: false }
  database: { enabled: false, mode: metadata-only }
permissions:
  direct_main_push: false
  force_push: false
  production_deploy: false
  database_write: false
  secrets_access: false
quality:
  build: true
  lint: false
  typecheck: false
  tests: false
  integration_tests: false
  security: false
  review: true
  eval: false
  human_approval: true
limits:
  max_retries: 2
  max_duration_seconds: 60
`);

  const result = run('doctor', join(projectRoot, '.ax', 'project.yaml'));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Unit tests\s+DISABLED/);
  assert.match(result.stdout, /\^ but package\.json declares a "test" script/);
  assert.match(result.stdout, /Enable Unit tests/);
  assert.doesNotMatch(result.stdout, /nothing outstanding/, 'this project is not in good shape');
});
