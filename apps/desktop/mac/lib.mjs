// Pure helpers for the macOS launcher (Chrome app window). No process is started here.

/** Marks the start and end of the login shell's environment in its output. */
export const ENV_MARK = '__AXIO_ENV_7f3a__';

/** Only these settings are taken from the person's login shell. */
const KEPT = /^(PATH|AX_WORKBENCH_[A-Z0-9_]+|LANG|LC_[A-Z]+)$/;

/**
 * The environment printed by `printf MARK; env -0; printf MARK` in a login shell,
 * reduced to PATH, Axio's own settings and the locale. Anything a profile prints
 * before or after the marks is ignored.
 */
export function shellEnvFrom(output) {
  const start = output.indexOf(ENV_MARK);
  const end = output.lastIndexOf(ENV_MARK);
  if (start < 0 || end <= start) return {};
  const kept = {};
  for (const entry of output.slice(start + ENV_MARK.length, end).split('\0')) {
    const at = entry.indexOf('=');
    if (at <= 0) continue;
    const name = entry.slice(0, at).trim();
    if (KEPT.test(name)) kept[name] = entry.slice(at + 1);
  }
  return kept;
}

/** Process ids from `lsof -t` output, one per line. */
export function pidsFrom(output) {
  return [...new Set(String(output).split(/\s+/).map(Number).filter(pid => Number.isInteger(pid) && pid > 0))];
}

/** [{pid, parent}] from `ps -A -o pid= -o ppid=`. */
export function processRows(output) {
  return String(output).split('\n').map(line => line.trim().split(/\s+/).map(Number))
    .filter(([pid, parent]) => Number.isInteger(pid) && Number.isInteger(parent))
    .map(([pid, parent]) => ({ pid, parent }));
}

/** The installed browsers that can open an app window, most preferred first. */
export function browserCandidates(home) {
  const bundles = [
    ['Google Chrome.app', 'Google Chrome'],
    ['Microsoft Edge.app', 'Microsoft Edge'],
    ['Chromium.app', 'Chromium'],
  ];
  return bundles.flatMap(([bundle, binary]) => [
    `/Applications/${bundle}/Contents/MacOS/${binary}`,
    `${home}/Applications/${bundle}/Contents/MacOS/${binary}`,
  ]);
}

/** A path that can sit inside double quotes in a sh script without being interpreted. */
export function safeForScript(path) {
  return typeof path === 'string' && path.startsWith('/') && !/["$`\\\n\r\0]/.test(path);
}

/**
 * The executable of an app bundle: runs the launcher with this Node, nothing else.
 * The launcher is started in the background and the app quits at once, because
 * macOS does not start a running app again: a second click must be a new process
 * that asks the resident launcher to open the window.
 */
export function appScript({ node, launcher, args = [] }) {
  for (const path of [node, launcher]) {
    if (!safeForScript(path)) throw new Error(`This path cannot be used in the app: ${path}`);
  }
  for (const arg of args) {
    if (!/^--[a-z-]+$/.test(arg)) throw new Error(`Unexpected argument: ${arg}`);
  }
  return [
    '#!/bin/sh',
    '# Axio (Chrome app window). Created by apps/desktop/mac/install-app.mjs; holds only paths.',
    `"${node}" "${launcher}"${args.map(arg => ` ${arg}`).join('')} </dev/null >/dev/null 2>&1 &`,
    '',
  ].join('\n');
}

const xml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Info.plist for a background (no Dock icon) launcher app. */
export function infoPlist({ name, id, icon }) {
  const entries = {
    CFBundleName: name,
    CFBundleDisplayName: name,
    CFBundleIdentifier: id,
    CFBundleExecutable: 'axio',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: '0.1.0',
    CFBundleVersion: '1',
    LSMinimumSystemVersion: '12.0',
    ...(icon ? { CFBundleIconFile: icon } : {}),
  };
  const body = Object.entries(entries).map(([key, value]) => `  <key>${xml(key)}</key>\n  <string>${xml(value)}</string>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
`;
}

/** The button a `display dialog` answer names ("button returned:Yes"), or null. */
export function dialogAnswer(output) {
  const match = /button returned:([^,\n]+)/.exec(String(output));
  return match ? match[1].trim() : null;
}
