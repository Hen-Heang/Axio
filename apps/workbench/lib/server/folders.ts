import { readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse } from 'node:path';

/*
 * The Add project dialog's folder browser: the names of the folders inside one folder,
 * so a person can click to the project they want instead of typing its path.
 *
 * Folder names only. No file is listed, no file is opened, nothing inside a folder is
 * read beyond whether it holds a `.git` entry (shown as "Git repository"). Hidden folders
 * (a leading dot, such as .ssh or .claude), Windows system folders and links are left out,
 * so the browser never leads into a client's settings or out through a junction. Network
 * shares and device paths are refused, as they are for a project root. It runs no
 * program: a native folder picker would need one, which Axio does not start.
 */

export interface FolderEntry { name: string; path: string; repository: boolean }
export interface FolderListing {
  /** The folder listed, or null for the list of starting places. */
  path: string | null;
  /** The folder above, or null at a drive or filesystem root (go back to the starting places). */
  parent: string | null;
  folders: FolderEntry[];
  /** More folders exist than were returned. */
  truncated: boolean;
}
export type FolderResult = { ok: true; value: FolderListing } | { ok: false; message: string };

export const MAX_FOLDERS = 500;
const REPOSITORY_CHECKS = 200;
const HIDDEN = /^(\.|\$)|^(System Volume Information|Recovery|Config\.Msi|PerfLogs|node_modules)$/i;

function refusal(input: unknown, platform: NodeJS.Platform): string | null {
  if (typeof input !== 'string' || input.trim() === '') return 'Choose a folder.';
  const typed = input.trim();
  if (typed.length > 1024) return 'The path is longer than 1024 characters.';
  if (/[\u0000-\u001f]/.test(typed)) return 'The path contains control characters.';
  if (platform === 'win32' && (typed.startsWith('\\\\') || typed.startsWith('//'))) return 'Network shares and device paths cannot be browsed.';
  if (!isAbsolute(typed)) return 'Use a full path.';
  return null;
}

async function isRepository(folder: string): Promise<boolean> {
  try {
    await stat(join(folder, '.git'));
    return true;
  } catch {
    return false;
  }
}

/** Where browsing starts: the home folder, then each drive that exists (Windows) or `/`. */
export async function startingPlaces(platform: NodeJS.Platform = process.platform, home = homedir()): Promise<FolderListing> {
  const places: FolderEntry[] = [{ name: 'Home', path: home, repository: false }];
  if (platform === 'win32') {
    const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const drives = await Promise.all(letters.map(async letter => {
      const root = `${letter}:\\`;
      try {
        return (await stat(root)).isDirectory() ? root : null;
      } catch {
        return null;
      }
    }));
    for (const drive of drives) if (drive) places.push({ name: drive, path: drive, repository: false });
  } else {
    places.push({ name: '/', path: '/', repository: false });
  }
  return { path: null, parent: null, folders: places, truncated: false };
}

export async function listFolders(input: unknown, platform: NodeJS.Platform = process.platform): Promise<FolderResult> {
  const refused = refusal(input, platform);
  if (refused) return { ok: false, message: refused };

  let folder: string;
  try {
    folder = await realpath((input as string).trim());
    if (!(await stat(folder)).isDirectory()) return { ok: false, message: 'That path is a file, not a folder.' };
  } catch {
    return { ok: false, message: 'No folder exists at that path, or it cannot be opened.' };
  }
  if (platform === 'win32' && folder.startsWith('\\\\')) return { ok: false, message: 'Network shares and device paths cannot be browsed.' };

  let names: string[];
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    // isDirectory() is false for links and junctions, so the browser never follows one.
    names = entries.filter(entry => entry.isDirectory() && !HIDDEN.test(entry.name)).map(entry => entry.name);
  } catch {
    return { ok: false, message: 'That folder cannot be opened.' };
  }
  names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
  const shown = names.slice(0, MAX_FOLDERS);
  const folders = await Promise.all(shown.map(async (name, index) => {
    const path = join(folder, name);
    return { name, path, repository: index < REPOSITORY_CHECKS ? await isRepository(path) : false };
  }));
  const atRoot = parse(folder).root === folder;
  return { ok: true, value: { path: folder, parent: atRoot ? null : dirname(folder), folders, truncated: names.length > shown.length } };
}
