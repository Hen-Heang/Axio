/*
 * Find in a terminal's output, over the lines xterm.js keeps (screen and scrollback).
 * Pure, so it is tested without a browser. Case-insensitive, plain text (no patterns);
 * a match that a long line wraps across two rows is not found, a limitation of reading
 * row by row.
 */

export interface TerminalMatch {
  row: number;
  col: number;
  length: number;
}

/** At most this many matches are counted, so a huge scrollback stays quick. */
export const MAX_MATCHES = 1000;

export function findInLines(lines: readonly string[], query: string): TerminalMatch[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  const matches: TerminalMatch[] = [];
  for (let row = 0; row < lines.length && matches.length < MAX_MATCHES; row += 1) {
    const line = lines[row]!.toLowerCase();
    let from = 0;
    for (;;) {
      const col = line.indexOf(needle, from);
      if (col < 0 || matches.length >= MAX_MATCHES) break;
      matches.push({ row, col, length: needle.length });
      from = col + Math.max(1, needle.length);
    }
  }
  return matches;
}

/** The next match index, wrapping around; -1 when there are none. */
export function stepMatch(count: number, current: number, direction: 1 | -1): number {
  if (count === 0) return -1;
  if (current < 0) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}

/** The first match at or after a row (the visible top), so Find starts where the person is reading. */
export function firstFrom(matches: readonly TerminalMatch[], row: number): number {
  if (!matches.length) return -1;
  const index = matches.findIndex(match => match.row >= row);
  return index < 0 ? 0 : index;
}
