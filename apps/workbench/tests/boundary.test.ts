import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = join(appRoot, '..', '..');

async function sources(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(path)));
    else if (/\.(ts|tsx|mjs)$/.test(entry.name)) found.push(path);
  }
  return found;
}

function importsOf(text: string): string[] {
  return [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(match => match[1]!);
}

test('client components never import server modules or Node built-ins', async () => {
  const files = [...(await sources(join(appRoot, 'components'))), ...(await sources(join(appRoot, 'app'))), ...(await sources(join(appRoot, 'lib', 'client')))];
  let clients = 0;
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    if (!/^\s*['"]use client['"]/.test(text)) continue;
    clients += 1;
    for (const specifier of importsOf(text)) {
      const name = relative(appRoot, file);
      assert.ok(!specifier.includes('lib/server'), `${name} imports ${specifier}`);
      assert.ok(!specifier.startsWith('node:'), `${name} imports ${specifier}`);
      if (specifier === '@ax-harness/core') {
        assert.match(text, /import type [^;]+ from '@ax-harness\/core'/, `${name} may import only types from core`);
      }
    }
  }
  assert.ok(clients >= 3, 'the client components were found');
});

/** Type-only imports are erased by TypeScript, so they never reach a bundle. */
function stripTypeImports(text: string): string {
  return text.replace(/import\s+type\s[\s\S]*?from\s*['"][^'"]+['"]/g, '');
}

const referenceSource = join(repoRoot, 'packages', 'reference', 'src');

async function resolveLocal(fromFile: string, specifier: string): Promise<string | null> {
  let base: string;
  if (specifier.startsWith('@/')) base = join(appRoot, specifier.slice(2));
  // The shared reference package is followed too, or a client component could reach
  // the harness through it unseen. Its subpaths map onto src/ one to one.
  else if (specifier.startsWith('@ax-harness/reference/')) base = join(referenceSource, specifier.slice('@ax-harness/reference/'.length));
  else if (specifier.startsWith('.')) base = join(dirname(fromFile), specifier);
  else return null;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      // Not this candidate; try the next.
    }
  }
  return null;
}

/*
 * The direct check above misses an import two modules away: a client component that
 * imports a local helper which imports the harness, server code or a Node built-in drags
 * it into the browser bundle. The console had this check; the engineering reference
 * brought its catalog, graph and simulation modules here, so it applies here too.
 */
test('no client component reaches the harness, server modules or Node built-ins through another module', async () => {
  const files = [
    ...(await sources(join(appRoot, 'components'))), ...(await sources(join(appRoot, 'app'))), ...(await sources(join(appRoot, 'lib'))),
    ...(await sources(referenceSource)),
  ];
  let checked = 0;
  for (const file of files) {
    if (!/^\s*['"]use client['"]/.test(await readFile(file, 'utf8'))) continue;
    checked += 1;
    const seen = new Set<string>([file]);
    const queue = [file];
    while (queue.length > 0) {
      const current = queue.pop()!;
      const runtime = importsOf(stripTypeImports(await readFile(current, 'utf8')));
      const via = `${relative(appRoot, file)} via ${relative(appRoot, current)}`;
      for (const specifier of runtime) {
        assert.notEqual(specifier, '@ax-harness/core', `${via} imports the harness at runtime`);
        assert.ok(!specifier.startsWith('node:'), `${via} imports ${specifier}`);
        const resolved = await resolveLocal(current, specifier);
        if (!resolved) continue;
        assert.ok(!relative(appRoot, resolved).replaceAll('\\', '/').startsWith('lib/server/'), `${via} reaches ${relative(appRoot, resolved)}`);
        if (!seen.has(resolved)) {
          seen.add(resolved);
          queue.push(resolved);
        }
      }
    }
  }
  assert.ok(checked >= 10, `expected the client components to be checked, found ${checked}`);
});

/*
 * Axio replaced the public AX Engineering Console, which Vercel deployed from apps/web.
 * Nothing may quietly bring a public deployment of the repository back: the local
 * application reads records and repositories. The one public surface is apps/showcase,
 * a static export whose own tests prove it has no server, reads nothing and never imports
 * Axio; it is published by uploading its built files, so nothing builds this
 * repository remotely.
 */
test('the retired public console and its deployment configuration stay gone', async () => {
  for (const path of ['apps/web', 'vercel.json', '.vercel', '.vercelignore']) {
    assert.equal(existsSync(join(repoRoot, path)), false, `${path} must not exist`);
  }
  const root = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')) as { workspaces: string[] };
  assert.deepEqual(root.workspaces, ['harness', 'packages/cli', 'packages/reference', 'apps/workbench', 'apps/showcase']);
  for (const workspace of root.workspaces) {
    const manifest = JSON.parse(await readFile(join(repoRoot, workspace, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    assert.equal(manifest.scripts?.['vercel-build'], undefined, `${workspace} declares a deployment build`);
  }
});

test('the workbench is local only: no deployment configuration, loopback launcher', async () => {
  for (const file of ['vercel.json', '.vercel', 'Dockerfile']) {
    assert.equal(existsSync(join(appRoot, file)), false, `${file} must not exist`);
  }
  const manifest = JSON.parse(await readFile(join(appRoot, 'package.json'), 'utf8')) as { private?: boolean; scripts: Record<string, string> };
  assert.equal(manifest.private, true);
  assert.equal(manifest.scripts['vercel-build'], undefined);
  for (const script of ['dev', 'start']) assert.match(manifest.scripts[script]!, /scripts\/launch\.mjs/);

  const launcher = await readFile(join(appRoot, 'scripts', 'launch.mjs'), 'utf8');
  assert.match(launcher, /'--hostname', '127\.0\.0\.1'/);
  assert.doesNotMatch(launcher, /0\.0\.0\.0/);
});

test('the proxy gates every route except static assets', async () => {
  const proxy = await readFile(join(appRoot, 'proxy.ts'), 'utf8');
  assert.match(proxy, /matcher: \['\/\(\(\?!_next\/static\|_next\/image\|favicon\.ico\)\.\*\)'\]/);
});

test('every route handler and page that reads records checks access itself', async () => {
  for (const file of await sources(join(appRoot, 'app'))) {
    const text = await readFile(file, 'utf8');
    if (!text.includes('store()') && !text.includes('work()')) continue;
    const name = relative(appRoot, file);
    if (name.endsWith('route.ts')) {
      const handlers = [...text.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)\b/g)].length;
      const guards = [...text.matchAll(/const denied = refused\(request\);/g)].length;
      assert.equal(guards, handlers, `${name}: each handler must call refused()`);
    } else {
      assert.match(text, /await pageAccess\(\)/, `${name} must call pageAccess()`);
    }
  }
});


test('engineering reference pages use the local access guard and no direct filesystem or execution APIs', async () => {
  const root = join(appRoot, 'app', 'engineering');
  const pages = (await sources(root)).filter(file => file.endsWith('page.tsx'));
  assert.ok(pages.length >= 15, 'all migrated reference pages are present');
  for (const file of pages) {
    const source = await readFile(file, 'utf8');
    assert.match(source, /await pageAccess\(\)/, relative(appRoot, file));
    assert.doesNotMatch(source, /\b(?:store|sessions)\s*\(/, relative(appRoot, file));
    for (const name of importsOf(source)) {
      assert.ok(!name.startsWith('node:'), `${file} imports ${name}`);
    }
  }
});

test('only the AI client launcher, the task terminals, the WE-ADP relay, approved project services and open-in-app start a process, never through a shell', async () => {
  const allowed = new Set(['lib/server/providers/process.ts', 'lib/server/providers/claude-code.ts', 'lib/server/terminals.ts', 'lib/server/work/mcp-relay.ts', 'lib/server/services.ts', 'lib/server/open-app.ts']);
  const files = [...await sources(join(appRoot, 'lib')), ...await sources(join(appRoot, 'app')), ...await sources(join(appRoot, 'components'))];
  for (const file of files) {
    const code = await readFile(file, 'utf8');
    const name = relative(appRoot, file).replace(/\\/g, '/');
    if (/from 'node:child_process'/.test(code)) assert.ok(allowed.has(name), `${name} imports child_process`);
    if (/['"]node-pty['"]/.test(code)) assert.equal(name, 'lib/server/terminals.ts', `${name} uses node-pty`);
    assert.equal(/\bshell:\s*true\s*[,}\r\n]/.test(code), false, `${name} asks for a shell`);
  }
  // A terminal starts the person's shell with fixed arguments: no command line, and
  // nothing from the request chooses the program, its arguments, folder or environment.
  const terminals = await readFile(join(appRoot, 'lib/server/terminals.ts'), 'utf8');
  assert.equal(/'-(Command|c|e|EncodedCommand)'|'\/c'/i.test(terminals), false, 'a terminal is started with a command');
  const routes = [join(appRoot, 'app/api/terminals/route.ts'), join(appRoot, 'app/api/terminals/events/route.ts'), join(appRoot, 'app/api/terminals/[id]/[action]/route.ts'), join(appRoot, 'app/api/terminals/claude-build/route.ts')];
  for (const route of routes) {
    const code = await readFile(route, 'utf8');
    assert.doesNotMatch(code, /\b(shell|args|argv|cwd|env|command|program|file)\b['"]?\]/, `${relative(appRoot, route)} reads a launch setting from the request`);
    assert.match(code, /refused\(request\)/, `${relative(appRoot, route)} skips the access check`);
  }
  // Build in a terminal: Personal only on the server, the prompt never from the request,
  // and no permission flag anywhere in what starts it.
  const buildRoute = await readFile(join(appRoot, 'app/api/terminals/claude-build/route.ts'), 'utf8');
  assert.match(buildRoute, /personalOnly\(request\)/, 'the build route does not refuse Work mode');
  assert.doesNotMatch(buildRoute, /body\.value\[['"](prompt|text|message)['"]\]/, 'the build route reads the prompt from the request');
  const buildTerminal = await readFile(join(appRoot, 'lib/server/build-terminal.ts'), 'utf8');
  assert.doesNotMatch(buildTerminal, /'--?(permission-mode|dangerously-skip-permissions|allow-dangerously-skip-permissions|allowedTools|allowed-tools|add-dir|bare|mcp-config|p|print)'|'(acceptEdits|bypassPermissions)'/, 'the build terminal passes a permission flag');
  assert.doesNotMatch(buildTerminal, /node:child_process|node-pty/, 'build-terminal.ts starts a process itself');
  // Project services and open-in-app: a request names a project, an approved action or an
  // application id, never the program, its arguments, the folder or the environment.
  const serviceRoutes = ['app/api/services/route.ts', 'app/api/services/[id]/route.ts', 'app/api/projects/[id]/actions/route.ts', 'app/api/projects/[id]/open/route.ts'];
  for (const route of serviceRoutes) {
    const code = await readFile(join(appRoot, route), 'utf8');
    assert.doesNotMatch(code, /body\.value\[['"](shell|args|argv|cwd|env|command|program|file|root|path|executable)['"]\]/, `${route} reads a launch setting from the request`);
    assert.doesNotMatch(code, /\{\s*[^}]*\b(args|cwd|env|command|program|executable)\b[^}]*\}\s*=\s*body\.value/, `${route} destructures a launch setting from the request`);
    assert.match(code, /refused\(request\)/, `${route} skips the access check`);
  }
  // The only cmd.exe line is built from validated tokens (lib/server/actions/command.ts).
  const services = await readFile(join(appRoot, 'lib/server/services.ts'), 'utf8');
  assert.match(services, /shell: false/);
  assert.match(services, /clientEnvironment\(/, 'services withhold the token and API keys');
});

test('the file explorer only reads: no writes, no process but Git, and the access check on its route', async () => {
  const explorer = await readFile(join(appRoot, 'lib/server/project-files.ts'), 'utf8');
  assert.doesNotMatch(explorer, /\b(writeFile|appendFile|rename|unlink|rm|rmdir|mkdir|copyFile|truncate|chmod|createWriteStream|open)\s*\(/, 'project-files.ts writes or opens for writing');
  assert.doesNotMatch(explorer, /node:child_process/, 'project-files.ts starts a process itself');
  // The static preview is a file server inside this process: it starts nothing.
  const staticPreview = await readFile(join(appRoot, 'lib/server/static-preview.ts'), 'utf8');
  assert.doesNotMatch(staticPreview, /node:child_process|node-pty|\bspawn\(|\bexec(File)?\(/, 'static-preview.ts starts a process');
  assert.doesNotMatch(staticPreview, /\b(writeFile|appendFile|rename|unlink|rmdir|mkdir|copyFile|truncate|chmod|createWriteStream)\s*\(/, 'static-preview.ts writes');
  assert.doesNotMatch(staticPreview, /Access-Control-Allow/i, 'static-preview.ts sets CORS');
  const previewRoute = await readFile(join(appRoot, 'app/api/projects/[id]/preview/route.ts'), 'utf8');
  assert.match(previewRoute, /refused\(request\)/, 'the preview route skips the access check');
  assert.match(previewRoute, /personalOnly\(request\)/, 'the preview route does not refuse Work mode');
  // The only Git operations it asks for are reads.
  const operations = [...explorer.matchAll(/op: '([a-z-]+)'/g)].map(match => match[1]).sort();
  assert.deepEqual([...new Set(operations)], ['list-files', 'toplevel']);
  const route = await readFile(join(appRoot, 'app/api/tasks/[id]/files/route.ts'), 'utf8');
  assert.match(route, /refused\(request\)/, 'the files route skips the access check');
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/, 'the files route accepts a write');
});

test('the WE-ADP relay is read only, runs a fixed program and keeps its endpoint out of the repository', async () => {
  const relay = await readFile(join(appRoot, 'lib/server/work/mcp-relay.ts'), 'utf8');
  // The only program is this Node running npm's npx with the pinned relay package.
  assert.match(relay, /spawn\(command\.file, command\.args/);
  assert.match(relay, /file: process\.execPath, args: relayArguments\(cli, this\.options\.endpoint\)/);
  assert.match(relay, /export const READ_TOOLS = \['list_my_trds', 'get_trd', 'get_trd_review'\] as const;/);
  assert.match(relay, /assertReadTool\(name\);/);
  assert.match(relay, /env: clientEnvironment\(\)/);
  // No module names a write tool as something to call, and no route forwards a tool name.
  const files = [...await sources(join(appRoot, 'lib')), ...await sources(join(appRoot, 'app'))];
  for (const file of files) {
    const code = await readFile(file, 'utf8');
    const name = relative(appRoot, file).replace(/\\/g, '/');
    assert.doesNotMatch(code, /call\(\s*['"]update_trd_status['"]/, `${name} calls update_trd_status`);
    if (name.startsWith('app/api/work/')) assert.doesNotMatch(code, /\.call\(|body\.value\[['"](tool|name|method|arguments)['"]\]/, `${name} forwards an MCP call`);
  }
  // No internal endpoint is written into the workbench sources or the docs.
  const docs = (await readdir(join(repoRoot, 'docs'))).filter(name => name.endsWith('.md')).map(name => join(repoRoot, 'docs', name));
  for (const file of [...files, ...docs, join(repoRoot, 'README.md'), join(repoRoot, 'AGENTS.md')]) {
    const code = await readFile(file, 'utf8');
    assert.doesNotMatch(code, /172\.28\.\d+\.\d+/, `${relative(repoRoot, file)} contains an internal address`);
  }
});
