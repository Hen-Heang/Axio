import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import config from '../next.config';

/*
 * The showcase is public, so what it can do is checked rather than assumed. A static
 * export runs no server: nothing here can read a record, a repository or a secret,
 * answer a request with data, or start a program. These tests fail if any part of the
 * app becomes capable of that.
 */
const appRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = join(appRoot, '..', '..');

async function sources(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await sources(path));
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) found.push(path);
  }
  return found;
}

function importsOf(text: string): string[] {
  return [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(match => match[1]!);
}

test('the build is a static export: plain files, no server', () => {
  assert.equal(config.output, 'export');
});

test('there are no route handlers, middleware, proxy or server actions', async () => {
  for (const name of ['middleware.ts', 'middleware.js', 'proxy.ts', 'proxy.js']) {
    assert.equal(existsSync(join(appRoot, name)), false, `${name} must not exist`);
  }
  assert.equal(existsSync(join(appRoot, 'app', 'api')), false, 'app/api must not exist');
  for (const file of await sources(join(appRoot, 'app'))) {
    const name = relative(appRoot, file);
    assert.doesNotMatch(name, /(^|\/)route\.(ts|tsx|js)$/, `${name} is a route handler`);
    assert.doesNotMatch(await readFile(file, 'utf8'), /['"]use server['"]/, `${name} declares a server action`);
  }
});

test('nothing reads the filesystem, the environment or request data, or reaches Axio', async () => {
  const files = [...await sources(join(appRoot, 'app')), ...await sources(join(appRoot, 'components')), ...await sources(join(appRoot, 'lib'))];
  assert.ok(files.length >= 18, `expected the app's sources, found ${files.length}`);
  for (const file of files) {
    const name = relative(appRoot, file);
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /process\.env/, `${name} reads the environment`);
    for (const specifier of importsOf(text)) {
      assert.ok(!specifier.startsWith('node:') && !['fs', 'path', 'child_process'].includes(specifier), `${name} imports ${specifier}`);
      assert.ok(!['next/headers', 'next/server'].includes(specifier), `${name} imports ${specifier}`);
      assert.ok(!specifier.includes('workbench') && !specifier.includes('lib/server'), `${name} imports ${specifier}`);
      if (specifier.startsWith('@ax-harness/')) {
        assert.ok(specifier.startsWith('@ax-harness/reference/') || specifier === '@ax-harness/core', `${name} imports ${specifier}`);
      }
    }
  }
});

test('the showcase depends on the reference package, never on Axio', async () => {
  const manifest = JSON.parse(await readFile(join(appRoot, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>; devDependencies?: Record<string, string>; scripts: Record<string, string>;
  };
  const all = { ...manifest.dependencies, ...manifest.devDependencies };
  assert.equal(all['@ax-harness/workbench'], undefined);
  assert.ok(manifest.dependencies['@ax-harness/reference']);
  assert.equal(manifest.scripts['vercel-build'], undefined, 'deployment uploads the built files; nothing builds the repository remotely');
});

test('every reference view has a page, and every reference page renders a view', async () => {
  const views = (await readdir(join(repoRoot, 'packages', 'reference', 'src', 'views'))).map(file => file.replace(/\.tsx$/, ''));
  const routeFor = (view: string) => view === 'overview' ? 'app/reference/page.tsx'
    : view === 'config-entry' ? 'app/reference/config/[kind]/[id]/page.tsx'
      : `app/reference/${view}/page.tsx`;
  for (const view of views) {
    const file = join(appRoot, routeFor(view));
    assert.ok(existsSync(file), `the ${view} view has no page`);
    assert.match(await readFile(file, 'utf8'), new RegExp(`@ax-harness/reference/views/${view}'`), `${routeFor(view)} does not render the ${view} view`);
  }
  const pages = (await sources(join(appRoot, 'app', 'reference'))).filter(file => file.endsWith('page.tsx'));
  assert.equal(pages.length, views.length);
});
