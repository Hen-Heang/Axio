/*
 * How terminals look: font, size, spacing, cursor, colours, scrollback and padding.
 * A per-browser preference, like the theme: stored in localStorage, never a record, and
 * never sent anywhere. Pure, so the Settings dialog, the terminal view and the unit tests
 * share the rules; anything stored that is out of range or unknown falls back to the
 * default rather than reaching xterm.
 *
 * Fonts are local only: Axio loads nothing from the network, so each choice is a stack
 * that ends in the platform's own monospace when the named face is not installed.
 */

export const TERMINAL_SETTINGS_KEY = 'ax-workbench-terminal-settings';

export const TERMINAL_FONTS = [
  { id: 'jetbrains', label: 'JetBrains Mono', stack: '"JetBrains Mono", "Cascadia Code", Consolas, ui-monospace, monospace' },
  { id: 'cascadia', label: 'Cascadia Code', stack: '"Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace' },
  { id: 'fira', label: 'Fira Code', stack: '"Fira Code", "Cascadia Code", Consolas, ui-monospace, monospace' },
  { id: 'consolas', label: 'Consolas', stack: 'Consolas, "Cascadia Mono", ui-monospace, monospace' },
  { id: 'system', label: 'System monospace', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
] as const;
export type TerminalFont = (typeof TERMINAL_FONTS)[number]['id'];

export interface TerminalPalette {
  background: string; foreground: string; cursor: string; cursorAccent: string; selectionBackground: string;
  black: string; red: string; green: string; yellow: string; blue: string; magenta: string; cyan: string; white: string;
  brightBlack: string; brightRed: string; brightGreen: string; brightYellow: string;
  brightBlue: string; brightMagenta: string; brightCyan: string; brightWhite: string;
}

/** The terminal's own surfaces, around the screen: tab strip, pane header, borders. */
export interface TerminalChrome { bg: string; head: string; line: string; lineStrong: string; fg: string; muted: string; accent: string }

export interface TerminalTheme { id: string; label: string; palette: TerminalPalette; chrome: TerminalChrome }

export const TERMINAL_THEMES = [
  {
    id: 'axio-dark',
    label: 'Axio Dark',
    palette: {
      background: '#0b0e14', foreground: '#d5dce6', cursor: '#d5dce6', cursorAccent: '#0b0e14', selectionBackground: '#2b4a74',
      black: '#1c2129', red: '#f07178', green: '#9ece6a', yellow: '#e6c07b', blue: '#6ea8ff', magenta: '#c792ea', cyan: '#73d0d0', white: '#c8d0da',
      brightBlack: '#5c6773', brightRed: '#ff8b92', brightGreen: '#b5e48c', brightYellow: '#ffd88a',
      brightBlue: '#8fbcff', brightMagenta: '#dcb0f5', brightCyan: '#95e6e6', brightWhite: '#f2f5f8',
    },
    chrome: { bg: '#0b0e14', head: '#11161e', line: '#232a35', lineStrong: '#3a4556', fg: '#d5dce6', muted: '#8b95a5', accent: '#6ea8ff' },
  },
  {
    id: 'graphite',
    label: 'Graphite',
    palette: {
      background: '#0d0f12', foreground: '#e5e7eb', cursor: '#60a5fa', cursorAccent: '#0d0f12', selectionBackground: '#1e3a5f',
      black: '#15181d', red: '#ef4444', green: '#22c55e', yellow: '#eab308', blue: '#60a5fa', magenta: '#c084fc', cyan: '#22d3ee', white: '#d1d5db',
      brightBlack: '#6b7280', brightRed: '#f87171', brightGreen: '#4ade80', brightYellow: '#facc15',
      brightBlue: '#93c5fd', brightMagenta: '#d8b4fe', brightCyan: '#67e8f9', brightWhite: '#f9fafb',
    },
    chrome: { bg: '#0d0f12', head: '#15181d', line: '#252931', lineStrong: '#3a404b', fg: '#e5e7eb', muted: '#9ca3af', accent: '#60a5fa' },
  },
  {
    id: 'light',
    label: 'Light',
    palette: {
      background: '#fbfbfc', foreground: '#1f2328', cursor: '#1f2328', cursorAccent: '#fbfbfc', selectionBackground: '#cfe1ff',
      black: '#24292f', red: '#c4302b', green: '#1a7f37', yellow: '#8a5300', blue: '#0a58ca', magenta: '#8250df', cyan: '#0e7490', white: '#6e7781',
      brightBlack: '#57606a', brightRed: '#a40e26', brightGreen: '#116329', brightYellow: '#6b4100',
      brightBlue: '#033d8b', brightMagenta: '#622cbc', brightCyan: '#0b5563', brightWhite: '#8c959f',
    },
    chrome: { bg: '#fbfbfc', head: '#f1f2f4', line: '#dcdfe4', lineStrong: '#b8bec7', fg: '#1f2328', muted: '#57606a', accent: '#0a58ca' },
  },
] as const satisfies readonly TerminalTheme[];
export type TerminalThemeId = (typeof TERMINAL_THEMES)[number]['id'];

export const CURSOR_STYLES = ['block', 'bar', 'underline'] as const;
export type CursorStyle = (typeof CURSOR_STYLES)[number];

export const SCROLLBACK_OPTIONS = [1000, 5000, 10000, 25000] as const;

export const LIMITS = {
  fontSize: { min: 10, max: 24, step: 1 },
  lineHeight: { min: 1, max: 2, step: 0.1 },
  padding: { min: 0, max: 24, step: 2 },
} as const;

export interface TerminalSettings {
  font: TerminalFont;
  fontSize: number;
  lineHeight: number;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  theme: TerminalThemeId;
  scrollback: number;
  padding: number;
}

export const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  font: 'jetbrains',
  fontSize: 14,
  lineHeight: 1.4,
  cursorStyle: 'block',
  cursorBlink: true,
  theme: 'axio-dark',
  scrollback: 5000,
  padding: 12,
};

function inRange(value: unknown, range: { min: number; max: number }): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max;
}

function oneOf<T extends string | number>(value: unknown, options: readonly T[]): value is T {
  return (options as readonly unknown[]).includes(value);
}

/** Every field checked on its own: one bad value resets only itself. */
export function parseTerminalSettings(raw: string | null | undefined): TerminalSettings {
  const settings = { ...DEFAULT_TERMINAL_SETTINGS };
  if (!raw) return settings;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return settings;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return settings;
  const stored = value as Record<string, unknown>;
  if (oneOf(stored['font'], TERMINAL_FONTS.map(font => font.id))) settings.font = stored['font'];
  if (inRange(stored['fontSize'], LIMITS.fontSize)) settings.fontSize = Math.round(stored['fontSize']);
  if (inRange(stored['lineHeight'], LIMITS.lineHeight)) settings.lineHeight = Math.round(stored['lineHeight'] * 10) / 10;
  if (oneOf(stored['cursorStyle'], CURSOR_STYLES)) settings.cursorStyle = stored['cursorStyle'];
  if (typeof stored['cursorBlink'] === 'boolean') settings.cursorBlink = stored['cursorBlink'];
  if (oneOf(stored['theme'], TERMINAL_THEMES.map(theme => theme.id))) settings.theme = stored['theme'];
  if (oneOf(stored['scrollback'], SCROLLBACK_OPTIONS)) settings.scrollback = stored['scrollback'];
  if (inRange(stored['padding'], LIMITS.padding)) settings.padding = Math.round(stored['padding']);
  return settings;
}

export function serializeTerminalSettings(settings: TerminalSettings): string {
  return JSON.stringify(settings);
}

export function sameTerminalSettings(a: TerminalSettings, b: TerminalSettings): boolean {
  return serializeTerminalSettings(a) === serializeTerminalSettings(b);
}

export function fontStack(font: TerminalFont): string {
  return TERMINAL_FONTS.find(item => item.id === font)?.stack ?? TERMINAL_FONTS[0].stack;
}

export function terminalTheme(id: TerminalThemeId): TerminalTheme {
  return TERMINAL_THEMES.find(theme => theme.id === id) ?? TERMINAL_THEMES[0];
}

/** The options handed to xterm; changing any of them re-renders without a restart. */
export function xtermOptions(settings: TerminalSettings) {
  return {
    fontFamily: fontStack(settings.font),
    fontSize: settings.fontSize,
    lineHeight: settings.lineHeight,
    cursorStyle: settings.cursorStyle,
    cursorBlink: settings.cursorBlink,
    scrollback: settings.scrollback,
    theme: { ...terminalTheme(settings.theme).palette },
  };
}

/** CSS custom properties for the terminal's surroundings (see --term-* in globals.css). */
export function chromeVariables(id: TerminalThemeId): Record<string, string> {
  const chrome = terminalTheme(id).chrome;
  return {
    '--term-bg': chrome.bg,
    '--term-head': chrome.head,
    '--term-line': chrome.line,
    '--term-line-strong': chrome.lineStrong,
    '--term-fg': chrome.fg,
    '--term-muted': chrome.muted,
    '--term-accent': chrome.accent,
  };
}
