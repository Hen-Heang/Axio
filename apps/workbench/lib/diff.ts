/*
 * Parses the text of one `git diff` (unified format) into hunks and lines with their old
 * and new line numbers, and shapes them for the unified and side-by-side views. Pure: no
 * process, no filesystem, no React. Diff text may be cut off at the server's size limit,
 * so a hunk that ends early is kept as far as it goes rather than rejected.
 */

export type DiffStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflict';

export type DiffLineKind = 'context' | 'add' | 'del' | 'note';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  /** Line number in the old file; null for an added line or a note. */
  oldNumber: number | null;
  /** Line number in the new file; null for a removed line or a note. */
  newNumber: number | null;
}

export interface DiffHunk {
  header: string;
  /** Text after the second `@@`, often the enclosing function. */
  section: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface ParsedDiff {
  oldPath: string | null;
  newPath: string | null;
  status: DiffStatus;
  binary: boolean;
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

function stripPrefix(path: string): string | null {
  if (path === '/dev/null') return null;
  // git quotes a path with unusual characters; show it without the quotes.
  const unquoted = /^".*"$/.test(path) ? path.slice(1, -1) : path;
  return unquoted.replace(/^[ab]\//, '').replace(/\t.*$/, '');
}

/** Parses one file's unified diff. Text for several files keeps the first file only. */
export function parseUnifiedDiff(text: string): ParsedDiff {
  const result: ParsedDiff = { oldPath: null, newPath: null, status: 'modified', binary: false, hunks: [], additions: 0, deletions: 0 };
  let sawNew = false;
  let sawDeleted = false;
  let sawRename = false;
  let sawFileHeader = false;
  let hunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;

  const lines = text.split('\n');
  // A trailing newline ends the last line; it does not add an empty one.
  if (lines.at(-1) === '') lines.pop();

  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('diff --git ')) {
      if (sawFileHeader) break;
      sawFileHeader = true;
      hunk = null;
      continue;
    }
    if (hunk === null) {
      if (line.startsWith('new file mode')) sawNew = true;
      else if (line.startsWith('deleted file mode')) sawDeleted = true;
      else if (line.startsWith('rename from ')) { sawRename = true; result.oldPath = line.slice('rename from '.length); }
      else if (line.startsWith('rename to ')) { sawRename = true; result.newPath = line.slice('rename to '.length); }
      else if (line.startsWith('--- ')) result.oldPath = stripPrefix(line.slice(4));
      else if (line.startsWith('+++ ')) result.newPath = stripPrefix(line.slice(4));
      else if (/^Binary files .* differ$/.test(line) || line === 'GIT binary patch') result.binary = true;
    }
    const header = HUNK.exec(line);
    if (header) {
      hunk = {
        header: line,
        section: (header[5] ?? '').trim(),
        oldStart: Number(header[1]),
        oldLines: header[2] === undefined ? 1 : Number(header[2]),
        newStart: Number(header[3]),
        newLines: header[4] === undefined ? 1 : Number(header[4]),
        lines: [],
      };
      result.hunks.push(hunk);
      oldLine = hunk.oldStart;
      newLine = hunk.newStart;
      continue;
    }
    if (!hunk) continue;
    const marker = line[0];
    const body = line.slice(1);
    if (marker === '+') {
      hunk.lines.push({ kind: 'add', text: body, oldNumber: null, newNumber: newLine++ });
      result.additions += 1;
    } else if (marker === '-') {
      hunk.lines.push({ kind: 'del', text: body, oldNumber: oldLine++, newNumber: null });
      result.deletions += 1;
    } else if (marker === '\\') {
      hunk.lines.push({ kind: 'note', text: line.slice(2), oldNumber: null, newNumber: null });
    } else {
      // A context line starts with a space; an empty line in a cut-off diff counts as one.
      hunk.lines.push({ kind: 'context', text: marker === ' ' ? body : line, oldNumber: oldLine++, newNumber: newLine++ });
    }
  }

  if (sawRename) result.status = 'renamed';
  else if (sawNew || (result.oldPath === null && result.newPath !== null)) result.status = 'added';
  else if (sawDeleted || (result.newPath === null && result.oldPath !== null)) result.status = 'deleted';
  return result;
}

/** One row of the side-by-side view: the old line on the left, the new on the right. */
export interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

/**
 * Pairs a hunk's lines for side by side: a run of removed lines and the run of added
 * lines after it share rows; context sits on both sides; notes go with their side.
 */
export function splitRows(lines: readonly DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] as DiffLine;
    if (line.kind === 'context') {
      rows.push({ left: line, right: line });
      index += 1;
      continue;
    }
    if (line.kind === 'note') {
      rows.push({ left: line, right: null });
      index += 1;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    while (index < lines.length && (lines[index] as DiffLine).kind === 'del') removed.push(lines[index++] as DiffLine);
    while (index < lines.length && (lines[index] as DiffLine).kind === 'add') added.push(lines[index++] as DiffLine);
    for (let row = 0; row < Math.max(removed.length, added.length); row += 1) {
      rows.push({ left: removed[row] ?? null, right: added[row] ?? null });
    }
  }
  return rows;
}

/** A piece of a hunk as shown: visible lines, or a run of unchanged lines folded away. */
export type Segment =
  | { type: 'lines'; start: number; end: number }
  | { type: 'hidden'; start: number; end: number };

/**
 * Folds runs of unchanged lines longer than `keep * 2 + minHidden` so only `keep` lines
 * stay next to each change. Indices refer to `lines`, `end` exclusive.
 */
export function foldContext(lines: readonly DiffLine[], keep = 3, minHidden = 4): Segment[] {
  const segments: Segment[] = [];
  let index = 0;
  let visibleStart = 0;
  while (index < lines.length) {
    if ((lines[index] as DiffLine).kind !== 'context') { index += 1; continue; }
    const runStart = index;
    while (index < lines.length && (lines[index] as DiffLine).kind === 'context') index += 1;
    const runEnd = index;
    const head = runStart === 0 ? 0 : keep;
    const tail = runEnd === lines.length ? 0 : keep;
    const hiddenStart = runStart + head;
    const hiddenEnd = runEnd - tail;
    if (hiddenEnd - hiddenStart >= minHidden) {
      if (hiddenStart > visibleStart) segments.push({ type: 'lines', start: visibleStart, end: hiddenStart });
      segments.push({ type: 'hidden', start: hiddenStart, end: hiddenEnd });
      visibleStart = hiddenEnd;
    }
  }
  if (visibleStart < lines.length) segments.push({ type: 'lines', start: visibleStart, end: lines.length });
  return segments;
}

/** Index ranges (into `lines`) of each run of added or removed lines, in order. */
export function changeBlocks(lines: readonly DiffLine[]): Array<{ start: number; end: number }> {
  const blocks: Array<{ start: number; end: number }> = [];
  let index = 0;
  while (index < lines.length) {
    const kind = (lines[index] as DiffLine).kind;
    if (kind !== 'add' && kind !== 'del') { index += 1; continue; }
    const start = index;
    while (index < lines.length && ((lines[index] as DiffLine).kind === 'add' || (lines[index] as DiffLine).kind === 'del')) index += 1;
    blocks.push({ start, end: index });
  }
  return blocks;
}

/**
 * Unchanged lines between two hunks (or before the first), which git leaves out. With
 * the new file's text they can be shown: those lines are the same on both sides.
 */
export function gapBefore(hunks: readonly DiffHunk[], index: number): { newStart: number; count: number; oldStart: number } | null {
  const hunk = hunks[index];
  if (!hunk) return null;
  const previous = hunks[index - 1];
  const newStart = previous ? previous.newStart + previous.newLines : 1;
  const oldStart = previous ? previous.oldStart + previous.oldLines : 1;
  const count = hunk.newStart - newStart;
  return count > 0 ? { newStart, oldStart, count } : null;
}

/** Context lines rebuilt from the new file's lines for a gap that git left out. */
export function gapLines(fileLines: readonly string[], gap: { newStart: number; oldStart: number; count: number }): DiffLine[] {
  const result: DiffLine[] = [];
  for (let offset = 0; offset < gap.count; offset += 1) {
    const text = fileLines[gap.newStart - 1 + offset];
    if (text === undefined) break;
    result.push({ kind: 'context', text, oldNumber: gap.oldStart + offset, newNumber: gap.newStart + offset });
  }
  return result;
}

/** The first new-file line number a change touches, for "open at this line". */
export function firstChangedLine(diff: ParsedDiff): number | null {
  for (const hunk of diff.hunks) {
    // A removal sits just after the last new-side line before it.
    let previousNew = hunk.newStart - 1;
    for (const line of hunk.lines) {
      if (line.kind === 'add') return line.newNumber;
      if (line.kind === 'del') return Math.max(1, previousNew + 1);
      if (line.newNumber !== null) previousNew = line.newNumber;
    }
  }
  return null;
}
