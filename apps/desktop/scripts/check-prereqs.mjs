// Reports what the Axio desktop build needs and what this computer has. Read-only:
// it installs nothing, changes no setting and prints no secret.
//
//   node apps/desktop/scripts/check-prereqs.mjs [--json]
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(desktop, '..', '..');
const windows = process.platform === 'win32';

function run(file, args) {
  const result = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, shell: false, timeout: 15_000 });
  return result.status === 0 ? `${result.stdout}`.trim() : null;
}

/** A program on PATH, found the way a shell would (PATHEXT on Windows), without running it. */
export function onPath(name, env = process.env) {
  const extensions = windows ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const dir of (env.PATH || env.Path || '').split(windows ? ';' : ':').filter(Boolean)) {
    for (const ext of extensions) {
      const candidate = join(dir, name + ext.toLowerCase());
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function version(text) {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text ?? '');
  return match ? match.slice(1, 4).map(Number) : null;
}

const atLeast = (have, want) => !!have && (have[0] - want[0] || have[1] - want[1] || have[2] - want[2]) >= 0;

export function checks() {
  const results = [];
  const add = (name, ok, found, fix, required = true) => results.push({ name, ok, found, fix, required });

  const node = version(process.version);
  add('Node.js 24 or later', atLeast(node, [24, 0, 0]), process.version, 'Install Node 24 LTS.');

  const rustc = run('rustc', ['--version']);
  add('Rust 1.94 or later (rustc)', atLeast(version(rustc), [1, 94, 0]), rustc ?? 'not found',
    windows ? 'winget install --id Rustlang.Rustup, then: rustup default stable-msvc' : 'Install Rust with rustup (https://rustup.rs).');
  const cargo = run('cargo', ['--version']);
  add('Cargo', !!cargo, cargo ?? 'not found', 'Comes with rustup.');

  if (windows) {
    const vswhere = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    const tools = existsSync(vswhere)
      ? run(vswhere, ['-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-latest', '-property', 'displayName'])
      : null;
    add('Microsoft C++ Build Tools (Desktop development with C++)', !!tools, tools || 'not found',
      'Install "Build Tools for Visual Studio" with the "Desktop development with C++" workload (an administrator install).');
    const kits = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10', 'Lib');
    const sdks = existsSync(kits) ? readdirSync(kits).filter((name) => /^10\./.test(name)).sort() : [];
    add('Windows 10/11 SDK', sdks.length > 0, sdks.at(-1) ?? 'not found', 'Selected by default in the "Desktop development with C++" workload.');
    const key = 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
    const webview = run('reg', ['query', key, '/v', 'pv']) ?? run('reg', ['query', key.replace('HKLM', 'HKCU').replace('\\WOW6432Node', ''), '/v', 'pv']);
    const webviewVersion = /pv\s+REG_SZ\s+(\S+)/.exec(webview ?? '')?.[1];
    add('WebView2 Runtime', !!webviewVersion, webviewVersion ?? 'not found', 'Preinstalled on Windows 11; otherwise the Evergreen installer from Microsoft.');
  }

  const cli = existsSync(join(desktop, 'node_modules', '@tauri-apps', 'cli', 'package.json'));
  add('Tauri CLI (@tauri-apps/cli)', cli, cli ? 'installed in apps/desktop' : 'not installed', 'npm install --prefix apps/desktop');

  const build = existsSync(join(repo, 'apps', 'workbench', '.next', 'BUILD_ID'));
  add('Axio production build (for the start mode)', build, build ? 'apps/workbench/.next' : 'not built', 'npm run axio once, or npm run build --workspace @ax-harness/workbench', false);

  const git = run('git', ['--version']);
  add('Git', !!git, git ?? 'not found', 'Install Git for Windows.', false);
  const claude = onPath('claude');
  add('Claude Code (claude)', !!claude, claude ?? 'not found', 'Optional: install Claude Code to start Agent sessions from Axio.', false);
  if (windows) {
    const shell = onPath('pwsh') ?? onPath('powershell');
    add('PowerShell (pwsh, else Windows PowerShell)', !!shell, shell ?? 'not found', 'Terminals need PowerShell.', false);
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const results = checks();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const { name, ok, found, fix, required } of results) {
      console.log(`${ok ? 'ok     ' : required ? 'MISSING' : 'missing'}  ${name}: ${found}${ok ? '' : `\n         → ${fix}`}`);
    }
    const blocked = results.filter((result) => result.required && !result.ok);
    console.log(blocked.length ? `\n${blocked.length} required item(s) missing: the desktop app cannot be built yet. Nothing was installed.` : '\nEverything required is present.');
  }
  process.exitCode = results.some((result) => result.required && !result.ok) ? 1 : 0;
}
