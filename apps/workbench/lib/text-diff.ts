/*
 * A unified diff of two texts, for a checkpoint's before and after: what one AI turn
 * changed, whether or not Git tracks the file. Myers' O(ND) line diff, bounded: inputs are
 * checkpoint files (512 KB at most) and the edit distance is capped, so a pathological pair
 * reports "too different" instead of spending the server's time.
 *
 * The output is the same unified format `git diff` writes, so the existing DiffView and
 * parseUnifiedDiff render it unchanged.
 */

export interface TextDiff {
  /** Unified diff text with a/ and b/ headers, or '' when the texts are equal. */
  text: string;
  additions: number;
  deletions: number;
  /** The edit distance exceeded the cap: the diff is not shown. */
  tooLarge: boolean;
}

const MAX_EDITS = 20_000;
const CONTEXT = 3;

function lines(text: string): string[] {
  if (text === '') return [];
  const parts = text.split('\n');
  if (parts.at(-1) === '') parts.pop();
  return parts;
}

type Op = { kind: ' ' | '-' | '+'; line: string; a: number; b: number };

/** The edit script from a to b (Myers), or null past the cap. */
function script(a: readonly string[], b: readonly string[]): Op[] | null {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= Math.min(max, MAX_EDITS); d += 1) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? v[offset + k + 1]! : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x += 1; y += 1; }
      v[offset + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    if (found >= 0) break;
  }
  if (found < 0) return null;
  // Walk back through the trace.
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d -= 1) {
    const prev = trace[d]!;
    const k = x - y;
    const down = k === -d || (k !== d && prev[offset + k - 1]! < prev[offset + k + 1]!);
    const prevK = down ? k + 1 : k - 1;
    const prevX = prev[offset + prevK]!;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { x -= 1; y -= 1; ops.push({ kind: ' ', line: a[x]!, a: x, b: y }); }
    if (down) { y -= 1; ops.push({ kind: '+', line: b[y]!, a: x, b: y }); }
    else { x -= 1; ops.push({ kind: '-', line: a[x]!, a: x, b: y }); }
  }
  while (x > 0 && y > 0) { x -= 1; y -= 1; ops.push({ kind: ' ', line: a[x]!, a: x, b: y }); }
  return ops.reverse();
}

/** `before` null means the file did not exist; `after` null means it was deleted. */
export function unifiedDiff(path: string, before: string | null, after: string | null): TextDiff {
  const a = lines(before ?? '');
  const b = lines(after ?? '');
  const ops = script(a, b);
  if (!ops) return { text: '', additions: 0, deletions: 0, tooLarge: true };
  const additions = ops.filter(op => op.kind === '+').length;
  const deletions = ops.filter(op => op.kind === '-').length;
  if (additions === 0 && deletions === 0) return { text: '', additions, deletions, tooLarge: false };

  // Group changes into hunks with three lines of context.
  const changed = ops.map((op, index) => (op.kind === ' ' ? -1 : index)).filter(index => index >= 0);
  const hunks: [number, number][] = [];
  for (const index of changed) {
    const start = Math.max(0, index - CONTEXT);
    const end = Math.min(ops.length - 1, index + CONTEXT);
    const last = hunks.at(-1);
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else hunks.push([start, end]);
  }
  const out = [
    `diff --git a/${path} b/${path}`,
    ...(before === null ? ['new file mode 100644'] : after === null ? ['deleted file mode 100644'] : []),
    `--- ${before === null ? '/dev/null' : `a/${path}`}`,
    `+++ ${after === null ? '/dev/null' : `b/${path}`}`,
  ];
  for (const [start, end] of hunks) {
    const slice = ops.slice(start, end + 1);
    const first = slice[0]!;
    const oldCount = slice.filter(op => op.kind !== '+').length;
    const newCount = slice.filter(op => op.kind !== '-').length;
    const oldStart = oldCount === 0 ? first.a : first.a + 1;
    const newStart = newCount === 0 ? first.b : first.b + 1;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) out.push(`${op.kind}${op.line}`);
  }
  return { text: `${out.join('\n')}\n`, additions, deletions, tooLarge: false };
}
