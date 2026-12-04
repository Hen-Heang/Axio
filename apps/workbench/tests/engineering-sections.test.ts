import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ENGINEERING_ROOT, ENGINEERING_SECTIONS, activeSection, isEngineeringPath, isPageActive,
} from '../components/shell/engineering-sections';
import { ENGINEERING_ROUTES } from '../e2e/engineering-routes';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const engineeringApp = join(appRoot, 'app', 'engineering');
const pages = ENGINEERING_SECTIONS.flatMap(section => section.pages);

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Every static page.tsx under app/engineering, as the route it serves. */
async function staticRoutes(directory = engineeringApp): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('[')) found.push(...await staticRoutes(path));
    else if (entry.name === 'page.tsx') {
      const segment = relative(engineeringApp, directory).replaceAll('\\', '/');
      found.push(segment ? `${ENGINEERING_ROOT}/${segment}` : ENGINEERING_ROOT);
    }
  }
  return found;
}

test('the sidebar lists the eleven engineering sections in order', () => {
  assert.deepEqual(ENGINEERING_SECTIONS.map(section => section.label), [
    'Overview', 'Architecture', 'Agents', 'Skills', 'Profiles',
    'Policies & Tools', 'Quality', 'Adoption', 'Configuration', 'Docs', 'Guides',
  ]);
});

test('labels and destinations are unique, and every section has an icon and a page', () => {
  assert.equal(new Set(ENGINEERING_SECTIONS.map(section => section.label)).size, ENGINEERING_SECTIONS.length);
  assert.equal(new Set(pages.map(page => page.href)).size, pages.length);
  for (const section of ENGINEERING_SECTIONS) {
    assert.ok(section.pages.length > 0, `${section.label} has no page`);
    // Lucide components are forwardRef objects rather than plain functions.
    assert.ok(['function', 'object'].includes(typeof section.Icon), `${section.label} needs an icon`);
    assert.equal(new Set(section.pages.map(page => page.label)).size, section.pages.length, `${section.label} tab labels`);
  }
});

test('every listed page exists, and every engineering page is listed', async () => {
  for (const page of pages) {
    const file = join(appRoot, 'app', page.href.slice(1), 'page.tsx');
    assert.ok(await isFile(file), `${page.label} links to ${page.href}, which has no page`);
  }
  assert.deepEqual((await staticRoutes()).sort(), pages.map(page => page.href).sort());
});

test('the browser tests visit every listed page', () => {
  const visited = new Set<string>(ENGINEERING_ROUTES);
  for (const page of pages) assert.ok(visited.has(page.href), `${page.href} is not in e2e/engineering-routes.ts`);
  assert.ok(ENGINEERING_ROUTES.some(route => route.startsWith('/engineering/config/')), 'a configuration detail page is visited');
});

test('a path belongs to exactly the section a person would expect', () => {
  const sectionOf = (path: string) => activeSection(path)?.label;
  assert.equal(sectionOf('/engineering'), 'Overview');
  assert.equal(sectionOf('/engineering/workflow'), 'Architecture');
  assert.equal(sectionOf('/engineering/evals'), 'Quality');
  assert.equal(sectionOf('/engineering/tools'), 'Policies & Tools');
  assert.equal(sectionOf('/engineering/config/agent/planner'), 'Configuration');
  assert.equal(sectionOf('/engineering/guides'), 'Guides');
  assert.equal(sectionOf('/engineering/guides/daily-git'), 'Guides');
  // The overview owns only its own address, and a prefix is not a match.
  assert.equal(sectionOf('/engineering/unknown'), undefined);
  assert.equal(sectionOf('/engineering/agentsx'), undefined);
  assert.equal(isPageActive({ label: 'Overview', href: ENGINEERING_ROOT }, '/engineering/agents'), false);
});

test('only the engineering namespace counts as engineering', () => {
  assert.equal(isEngineeringPath('/engineering'), true);
  assert.equal(isEngineeringPath('/engineering/quality'), true);
  assert.equal(isEngineeringPath('/engineeringx'), false);
  assert.equal(isEngineeringPath('/projects'), false);
});
