/*
 * Finds a query in a list of text pieces (the text nodes of one rendered
 * conversation), case-insensitively. Pure, so it is unit-tested apart from the DOM.
 * A match never spans two pieces: text split by formatting (a bold word inside a
 * phrase) is found only up to the split. That keeps every match a simple range.
 */

export interface TextMatch {
  /** Index of the piece the match is in. */
  piece: number;
  start: number;
  end: number;
}

export const MAX_MATCHES = 1000;

/** Lower-cases when that keeps the length, so offsets in the copy are offsets in the original. */
function fold(text: string): { text: string; folded: boolean } {
  const lower = text.toLocaleLowerCase();
  return lower.length === text.length ? { text: lower, folded: true } : { text, folded: false };
}

export function findMatches(pieces: readonly string[], query: string, limit: number = MAX_MATCHES): TextMatch[] {
  const needle = query.normalize('NFC').trim();
  if (!needle) return [];
  const foldedNeedle = fold(needle);
  const matches: TextMatch[] = [];
  for (let piece = 0; piece < pieces.length; piece += 1) {
    const haystack = fold(pieces[piece]!);
    // Case-insensitive when both sides fold cleanly; otherwise an exact match.
    const target = haystack.folded && foldedNeedle.folded ? foldedNeedle.text : needle;
    const text = haystack.folded && foldedNeedle.folded ? haystack.text : pieces[piece]!;
    for (let from = text.indexOf(target); from !== -1; from = text.indexOf(target, from + target.length)) {
      matches.push({ piece, start: from, end: from + target.length });
      if (matches.length >= limit) return matches;
    }
  }
  return matches;
}
