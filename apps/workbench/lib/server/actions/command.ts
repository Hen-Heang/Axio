import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { posix, win32 } from 'node:path';
import { SAFE_TOKEN, type ActionProgram } from './detect';

/*
 * Turns an approved action into the exact program and argument vector that runs, with
 * no shell parsing a string:
 *
 * - A wrapper in the project (gradlew, mvnw) on macOS and Linux runs as `/bin/sh <path>
 *   <args>`, so it works even when Git did not keep its execute bit.
 * - A tool on PATH (pnpm, npm, gradle, mvn) is looked up in PATH and run directly.
 * - On Windows, package managers and wrappers are .cmd or .bat files, which Node runs
 *   only through cmd.exe. They run as `cmd.exe /d /s /c "<file> <args>"`, and only when
 *   the file path and every argument hold no character cmd.exe treats specially, so the
 *   line cannot be anything but that one command.
 */

export interface Launch {
  file: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
  /** What actually runs, for the log's first line. */
  display: string;
}

export type LaunchResult = { ok: true; launch: Launch } | { ok: false; error: string };

export type Exists = (path: string, executable: boolean) => Promise<boolean>;

export const defaultExists: Exists = async (path, executable) => {
  try {
    // PATH tools are often links (Homebrew, pnpm), so the target is what must be a file.
    if (!(await stat(path)).isFile()) return false;
    if (executable) await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** Characters cmd.exe interprets even inside a quoted /s /c line. */
const CMD_SPECIAL = /["%^&|<>!\r\n]/;

/** Extra places macOS GUI launches leave out of PATH, where Homebrew and Node managers install. */
function extraPath(platform: NodeJS.Platform, home: string | undefined): string[] {
  if (platform !== 'darwin') return [];
  return ['/opt/homebrew/bin', '/usr/local/bin', ...(home ? [posix.join(home, 'Library', 'pnpm'), posix.join(home, '.bun', 'bin')] : [])];
}

async function findOnPath(name: string, platform: NodeJS.Platform, env: Readonly<Record<string, string | undefined>>, exists: Exists): Promise<string | null> {
  const path = platform === 'win32' ? win32 : posix;
  const dirs = [...(env['PATH'] ?? env['Path'] ?? '').split(path.delimiter), ...extraPath(platform, env['HOME'])]
    .filter(dir => dir && path.isAbsolute(dir));
  const names = platform === 'win32' ? ['.exe', '.cmd', '.bat'].map(ext => name + ext) : [name];
  for (const dir of dirs) {
    for (const candidate of names) {
      const full = path.join(dir, candidate);
      if (await exists(full, platform !== 'win32')) return full;
    }
  }
  return null;
}

function throughCmd(file: string, args: string[], env: Readonly<Record<string, string | undefined>>): LaunchResult {
  if (CMD_SPECIAL.test(file) || args.some(arg => !SAFE_TOKEN.test(arg))) {
    return { ok: false, error: 'This command contains characters that cannot be passed safely on Windows. Run it in a terminal instead.' };
  }
  const cmd = env['ComSpec'] ?? env['COMSPEC'] ?? win32.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'cmd.exe');
  const line = [`"${file}"`, ...args].join(' ');
  return { ok: true, launch: { file: cmd, args: ['/d', '/s', '/c', `"${line}"`], windowsVerbatimArguments: true, display: `${file} ${args.join(' ')}` } };
}

export async function resolveLaunch(
  program: ActionProgram,
  root: string,
  platform: NodeJS.Platform = process.platform,
  env: Readonly<Record<string, string | undefined>> = process.env,
  exists: Exists = defaultExists,
): Promise<LaunchResult> {
  if (program.args.some(arg => !SAFE_TOKEN.test(arg))) return { ok: false, error: 'The command has an argument Axio does not pass.' };
  const path = platform === 'win32' ? win32 : posix;
  if (program.inProject) {
    const wrapper = path.join(root, program.file);
    if (!(await exists(wrapper, false))) return { ok: false, error: `${program.file} is no longer in the project.` };
    if (platform === 'win32') return throughCmd(wrapper, program.args, env);
    return { ok: true, launch: { file: '/bin/sh', args: [wrapper, ...program.args], display: `${wrapper} ${program.args.join(' ')}` } };
  }
  const found = await findOnPath(program.file, platform, env, exists);
  if (!found) return { ok: false, error: `${program.file} was not found on PATH. Install it, or run the command in a terminal.` };
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(found)) return throughCmd(found, program.args, env);
  return { ok: true, launch: { file: found, args: program.args, display: `${found} ${program.args.join(' ')}` } };
}
