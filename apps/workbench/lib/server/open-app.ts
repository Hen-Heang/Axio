import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

/*
 * Opening a registered project folder in an application the person has installed, by
 * the person's decision of 2026-12-17 (V2.7): the file manager, VS Code or IntelliJ IDEA.
 * Each is found at its usual install location (never searched for widely) and started
 * with a fixed argument vector whose only variable part is the project's registered
 * root, checked again by the caller. No shell, no request-supplied program or argument.
 * The application then runs on its own; Axio does not track or stop it.
 */

export type AppId = 'files' | 'vscode' | 'idea';
export const APP_IDS: readonly AppId[] = ['files', 'vscode', 'idea'];
export const isAppId = (value: unknown): value is AppId => typeof value === 'string' && (APP_IDS as readonly string[]).includes(value);

export interface AppTarget {
  id: AppId;
  label: string;
  file: string;
  /** Arguments before the folder. */
  args: string[];
}

export type Probe = (path: string, kind: 'file' | 'directory') => Promise<boolean>;
const defaultProbe: Probe = async (path, kind) => {
  try {
    const info = await stat(path);
    return kind === 'file' ? info.isFile() : info.isDirectory();
  } catch {
    return false;
  }
};

async function firstExisting(paths: string[], kind: 'file' | 'directory', probe: Probe): Promise<string | null> {
  for (const path of paths) if (await probe(path, kind)) return path;
  return null;
}

const MAC_VSCODE = ['Visual Studio Code.app'];
const MAC_IDEA = ['IntelliJ IDEA.app', 'IntelliJ IDEA Ultimate.app', 'IntelliJ IDEA CE.app', 'IntelliJ IDEA Community Edition.app'];

export async function availableApps(
  platform: NodeJS.Platform = process.platform,
  env: Readonly<Record<string, string | undefined>> = process.env,
  home: string = homedir(),
  probe: Probe = defaultProbe,
  list: (dir: string) => Promise<string[]> = dir => readdir(dir).catch(() => []),
): Promise<AppTarget[]> {
  const apps: AppTarget[] = [];
  if (platform === 'darwin') {
    apps.push({ id: 'files', label: 'Finder', file: '/usr/bin/open', args: [] });
    const roots = ['/Applications', posix.join(home, 'Applications')];
    const vscode = await firstExisting(roots.flatMap(root => MAC_VSCODE.map(name => posix.join(root, name))), 'directory', probe);
    if (vscode) apps.push({ id: 'vscode', label: 'VS Code', file: '/usr/bin/open', args: ['-a', vscode] });
    const idea = await firstExisting(roots.flatMap(root => MAC_IDEA.map(name => posix.join(root, name))), 'directory', probe);
    if (idea) apps.push({ id: 'idea', label: 'IntelliJ IDEA', file: '/usr/bin/open', args: ['-a', idea] });
    return apps;
  }
  if (platform === 'win32') {
    const system = env['SystemRoot'] ?? 'C:\\Windows';
    apps.push({ id: 'files', label: 'File Explorer', file: win32.join(system, 'explorer.exe'), args: [] });
    const local = env['LOCALAPPDATA'];
    const programFiles = env['ProgramFiles'] ?? 'C:\\Program Files';
    const vscode = await firstExisting([
      ...(local ? [win32.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe')] : []),
      win32.join(programFiles, 'Microsoft VS Code', 'Code.exe'),
    ], 'file', probe);
    if (vscode) apps.push({ id: 'vscode', label: 'VS Code', file: vscode, args: [] });
    const jetbrains = win32.join(programFiles, 'JetBrains');
    const ideaDirs = (await list(jetbrains)).filter(name => /^IntelliJ IDEA/i.test(name)).sort().reverse();
    const idea = await firstExisting(ideaDirs.map(name => win32.join(jetbrains, name, 'bin', 'idea64.exe')), 'file', probe);
    if (idea) apps.push({ id: 'idea', label: 'IntelliJ IDEA', file: idea, args: [] });
    return apps;
  }
  const xdg = await firstExisting(['/usr/bin/xdg-open', '/usr/local/bin/xdg-open'], 'file', probe);
  if (xdg) apps.push({ id: 'files', label: 'Files', file: xdg, args: [] });
  return apps;
}

export type Spawner = (file: string, args: string[], options: SpawnOptions) => ChildProcess;

/** Starts the application on the folder and lets it run on its own. */
export function openWith(app: AppTarget, folder: string, spawn: Spawner = nodeSpawn): Promise<{ ok: true } | { ok: false; error: string }> {
  return new Promise(resolve => {
    let child: ChildProcess;
    try {
      child = spawn(app.file, [...app.args, folder], { detached: true, stdio: 'ignore', windowsHide: false, shell: false });
    } catch (error) {
      resolve({ ok: false, error: `${app.label} could not be opened: ${(error as Error).message}` });
      return;
    }
    child.once('error', error => resolve({ ok: false, error: `${app.label} could not be opened: ${error.message}` }));
    child.once('spawn', () => {
      child.unref();
      resolve({ ok: true });
    });
  });
}
