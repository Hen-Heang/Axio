/*
 * One tool call as a short sentence: "Reads src/app.ts", "Searches for cancel".
 *
 * The input is what the session recorded: the tool's name and one summary value (the
 * first of its file path, path, pattern, command, URL, query, description or prompt),
 * already clipped. Nothing is invented: an unknown tool keeps its own name, and an
 * empty summary gives just the verb.
 */

export interface ToolLine {
  /** Plain words, e.g. "Reads". */
  verb: string;
  /** The machine part (a path, pattern or command), shortened; empty when unknown. */
  target: string;
  /** The full target, for a tooltip when it was shortened. */
  full: string;
}

const VERBS: Record<string, { verb: string; path?: boolean }> = {
  read: { verb: 'Reads', path: true },
  grep: { verb: 'Searches for' },
  glob: { verb: 'Finds files matching' },
  ls: { verb: 'Lists', path: true },
  bash: { verb: 'Runs' },
  edit: { verb: 'Edits', path: true },
  multiedit: { verb: 'Edits', path: true },
  write: { verb: 'Writes', path: true },
  notebookedit: { verb: 'Edits', path: true },
  webfetch: { verb: 'Fetches' },
  websearch: { verb: 'Searches the web for' },
  task: { verb: 'Asks a helper to' },
  agent: { verb: 'Asks a helper to' },
  todowrite: { verb: 'Updates its plan' },
};

/** The last two parts of a path, so a long absolute path still names the file. */
export function shortPathOf(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return path;
  return `…/${parts.slice(-2).join('/')}`;
}

export function toolLine(name: string, summary: string): ToolLine {
  const known = VERBS[name.toLowerCase()];
  const full = summary.trim();
  if (!known) return { verb: name, target: full, full };
  if (known.verb === 'Updates its plan') return { verb: known.verb, target: '', full: '' };
  const target = known.path && full ? shortPathOf(full) : full;
  return { verb: known.verb, target, full };
}

/** The same line as plain text, for summaries and screen readers. */
export function toolLineText(name: string, summary: string): string {
  const line = toolLine(name, summary);
  return line.target ? `${line.verb} ${line.target}` : line.verb;
}
