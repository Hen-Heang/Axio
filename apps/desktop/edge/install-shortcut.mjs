// Creates (or with --remove deletes) the Axio shortcuts for the Edge launcher:
//   Desktop\Axio.lnk
//   Start menu\Programs\Axio\Axio.lnk and Stop Axio.lnk
//
// A shortcut holds only paths: this Node, the launcher script and the icon. No
// secret, port or address. The launcher runs under `conhost --headless`, so no
// console window appears.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const launcher = join(here, 'axio-launcher.mjs');
const icon = join(here, 'axio.ico');
const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
const conhost = join(system32, 'conhost.exe');
const remove = process.argv.includes('--remove');
const MARK = 'Axio (Edge launcher)';

if (process.platform !== 'win32') {
  console.error('Shortcuts are created on Windows only.');
  process.exit(1);
}
if (!existsSync(icon)) {
  console.error('The icon is missing: run `node apps/desktop/scripts/make-icon.mjs` first.');
  process.exit(1);
}

// Values travel as environment variables, never pasted into the script text.
const script = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$programs = Join-Path ([Environment]::GetFolderPath('Programs')) 'Axio'
$targets = @(
  @{ Path = (Join-Path $desktop 'Axio.lnk'); Args = '' },
  @{ Path = (Join-Path $programs 'Axio.lnk'); Args = '' },
  @{ Path = (Join-Path $programs 'Stop Axio.lnk'); Args = ' --stop' }
)
foreach ($t in $targets) {
  if ($env:AXIO_REMOVE -eq '1') {
    if (Test-Path -LiteralPath $t.Path) {
      $existing = $shell.CreateShortcut($t.Path)
      if ($existing.Description -like "$env:AXIO_MARK*") { Remove-Item -LiteralPath $t.Path; "removed $($t.Path)" }
    }
    continue
  }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $t.Path) | Out-Null
  $link = $shell.CreateShortcut($t.Path)
  $link.TargetPath = $env:AXIO_CONHOST
  $link.Arguments = '--headless "' + $env:AXIO_NODE + '" "' + $env:AXIO_LAUNCHER + '"' + $t.Args
  $link.WorkingDirectory = $env:AXIO_REPO
  $link.IconLocation = $env:AXIO_ICON + ',0'
  $link.Description = $env:AXIO_MARK + $(if ($t.Args) { ': stop' } else { ': open' })
  $link.WindowStyle = 7
  $link.Save()
  "created $($t.Path)"
}
if ($env:AXIO_REMOVE -eq '1' -and (Test-Path -LiteralPath $programs) -and -not (Get-ChildItem -LiteralPath $programs)) { Remove-Item -LiteralPath $programs }
`;

const result = spawnSync(join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
  encoding: 'utf8',
  windowsHide: true,
  env: {
    ...process.env,
    AXIO_REMOVE: remove ? '1' : '0',
    AXIO_MARK: MARK,
    AXIO_CONHOST: conhost,
    AXIO_NODE: process.execPath,
    AXIO_LAUNCHER: launcher,
    AXIO_REPO: repo,
    AXIO_ICON: icon,
  },
});
process.stdout.write(result.stdout ?? '');
if (result.status !== 0) {
  process.stderr.write(result.stderr ?? '');
  process.exit(result.status ?? 1);
}
if (!remove) console.log('\nDouble-click "Axio" to open it. "Stop Axio" (Start menu) stops it. `npm run axio` keeps working as before.');
