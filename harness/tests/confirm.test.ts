import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  confirmProfile, getProfile, planInit, readPackageManifest, type ProfileDefinition,
} from '../index.js';

/**
 * Every Node repository has a `package.json`, so a build manifest cannot be the
 * whole basis for recommending a stack profile. These tests are about the line
 * between evidence and a guess: what confirms a profile, what merely fails to
 * confirm it, and which of the two is allowed to overrule a person.
 */

async function project(
  t: { after(fn: () => unknown): void },
  files: Record<string, string>,
  directory = 'demo-service',
): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'ax-confirm-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, directory);
  await mkdir(root, { recursive: true });
  for (const [name, body] of Object.entries(files)) await writeFile(join(root, name), body);
  return root;
}

const nextjs = getProfile('nextjs-react') as ProfileDefinition;
const harnessTooling = getProfile('harness-tooling') as ProfileDefinition;

test('a dependency in any declared map confirms a profile', async t => {
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const root = await project(t, {
      'package.json': JSON.stringify({ name: 'app', [field]: { next: '16.3.4' } }),
    });
    const report = await confirmProfile(nextjs, 'node', root);
    assert.equal(report.status, 'confirmed', `${field} should count`);
    assert.deepEqual(report.found, ['next (dependency)']);
  }
});

test('a config file confirms a profile without any dependency being declared', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({ name: 'app' }),
    'next.config.ts': 'export default {};\n',
  });
  const report = await confirmProfile(nextjs, 'node', root);
  assert.equal(report.status, 'confirmed');
  assert.deepEqual(report.found, ['next.config.ts']);
});

test('a Node project with no signal is unconfirmed, and says what was looked for', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({ name: 'api', dependencies: { express: '5.0.0' } }),
  });
  const report = await confirmProfile(nextjs, 'node', root);
  assert.equal(report.status, 'unconfirmed');
  assert.deepEqual(report.found, []);
  assert.ok(report.looked.includes('next (dependency)'));
  assert.ok(report.looked.includes('next.config.js'));
});

test('a profile that declares no signals needs none', async t => {
  const root = await project(t, { 'package.json': JSON.stringify({ name: 'tooling' }) });
  const report = await confirmProfile(harnessTooling, 'node', root);
  assert.equal(report.status, 'not-required');
  assert.deepEqual(report.looked, []);
});

test('an unreadable manifest yields no signal rather than an error', async t => {
  const root = await project(t, { 'package.json': '{ this is not json' });
  assert.equal(await readPackageManifest(join(root, 'package.json')), null);
  const report = await confirmProfile(nextjs, 'node', root);
  assert.equal(report.status, 'unconfirmed');
});

test('adoption refuses to call an arbitrary Node repository a Next.js application', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({
      name: 'api', dependencies: { express: '5.0.0' }, scripts: { build: 'tsc', test: 'node --test' },
    }),
  });
  const plan = await planInit({ root });

  assert.equal(plan.profile, null, 'nothing here identifies a stack');
  assert.deepEqual(plan.files, [], 'a blocked plan proposes nothing');
  assert.equal(plan.blockers.length, 1);
  assert.match(plan.blockers[0] ?? '', /nothing here identifies which profile serves it/);
  assert.match(plan.blockers[0] ?? '', /--profile/, 'the blocker must say how to proceed');
  // The candidate is still named, so the reader knows what was considered.
  assert.deepEqual(plan.candidates, ['nextjs-react']);
});

test('adoption recommends a Node profile once something confirms it', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({ name: 'app', dependencies: { next: '16.3.4' } }),
  });
  const plan = await planInit({ root });

  assert.equal(plan.profile?.id, 'nextjs-react');
  assert.equal(plan.profile?.source, 'detected');
  assert.deepEqual(plan.blockers, []);
  const report = plan.confirmations.find(entry => entry.profile === 'nextjs-react');
  assert.equal(report?.status, 'confirmed');
});

test('an explicitly chosen profile is used even unconfirmed, and the gap is reported', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({ name: 'api', dependencies: { express: '5.0.0' } }),
  });
  const plan = await planInit({ root, profile: 'nextjs-react' });

  assert.equal(plan.profile?.id, 'nextjs-react');
  assert.equal(plan.profile?.source, 'chosen');
  assert.deepEqual(plan.blockers, [], 'a person\'s choice is not overruled by missing evidence');
  assert.ok(plan.files.length > 0);
  assert.equal(plan.notes.length, 1);
  assert.match(plan.notes[0] ?? '', /Nothing at this root confirms "nextjs-react"/);
  assert.match(plan.notes[0] ?? '', /chosen explicitly, so it is being used anyway/);
});

test('a Maven project is refused, because no built-in profile serves Maven', async t => {
  const root = await project(t, { 'pom.xml': '<project/>\n' });
  const plan = await planInit({ root });

  assert.equal(plan.profile, null);
  assert.deepEqual(plan.candidates, []);
  assert.deepEqual(plan.files, []);
  assert.ok(plan.blockers.some(item => /No profile serves maven/.test(item)));
});
