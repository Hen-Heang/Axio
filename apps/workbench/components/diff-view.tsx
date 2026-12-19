'use client';

import { Fragment, useCallback, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Code2, Columns2, Rows3 } from 'lucide-react';
import { HighlightedLine } from '@/components/code-highlight';
import { setPreference, usePreference } from '@/components/shell/preferences';
import {
  changeBlocks, firstChangedLine, foldContext, gapBefore, gapLines, parseUnifiedDiff, splitRows,
  type DiffLine, type DiffStatus, type ParsedDiff,
} from '@/lib/diff';
import { highlightLine, highlightLines, languageFor, type Language, type Token } from '@/lib/highlight';

/*
 * A read-only view of one file's diff: unified or side by side, with old and new line
 * numbers, +/- markers that screen readers hear as words, syntax colours, folded
 * unchanged lines, and buttons (or [ and ] in the diff) to step between changes.
 */

export const DIFF_MODE_KEY = 'axio.diff.mode';
type Mode = 'unified' | 'split';

export const STATUS_LABEL: Record<DiffStatus, string> = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
  renamed: 'Renamed',
  untracked: 'Untracked',
  conflict: 'Conflict',
};

const CONTROL = 'inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:bg-muted aria-pressed:font-medium';
const NUMBER = 'w-11 shrink-0 select-none px-2 text-right text-muted-foreground tabular-nums';

export interface DiffViewProps {
  path: string;
  text: string;
  /** Overrides the status read from the diff text (for example untracked or conflict). */
  status?: DiffStatus | undefined;
  /** Which part of the change this is, such as Staged or Unstaged. */
  label?: string | undefined;
  binary?: boolean | undefined;
  truncated?: boolean | undefined;
  /** Reads the new side's full text, so unchanged lines git left out can be shown. */
  loadFileText?: (() => Promise<string | null>) | undefined;
  /** Shows the file in the Code view, at the first changed line. */
  onOpenInCode?: ((path: string, line: number | null) => void) | undefined;
}

interface Highlighted { old: Map<DiffLine, Token[]>; next: Map<DiffLine, Token[]> }

function highlightHunks(diff: ParsedDiff, language: Language | null): Highlighted {
  const old = new Map<DiffLine, Token[]>();
  const next = new Map<DiffLine, Token[]>();
  for (const hunk of diff.hunks) {
    const oldSide = hunk.lines.filter(line => line.kind === 'context' || line.kind === 'del');
    const newSide = hunk.lines.filter(line => line.kind === 'context' || line.kind === 'add');
    highlightLines(oldSide.map(line => line.text), language).forEach((tokens, index) => old.set(oldSide[index] as DiffLine, tokens));
    highlightLines(newSide.map(line => line.text), language).forEach((tokens, index) => next.set(newSide[index] as DiffLine, tokens));
  }
  return { old, next };
}

function tokensFor(line: DiffLine, highlighted: Highlighted, language: Language | null): readonly Token[] {
  return (line.kind === 'del' ? highlighted.old.get(line) : highlighted.next.get(line))
    ?? highlightLine(line.text, line.kind === 'note' ? null : language).tokens;
}

function srLabel(line: DiffLine): string {
  if (line.kind === 'add') return `Added, new line ${line.newNumber}: `;
  if (line.kind === 'del') return `Removed, old line ${line.oldNumber}: `;
  if (line.kind === 'note') return 'Note: ';
  return '';
}

function rowTone(kind: DiffLine['kind'] | undefined): string {
  if (kind === 'add') return 'bg-success/10';
  if (kind === 'del') return 'bg-destructive/10';
  if (kind === 'note') return 'italic text-muted-foreground';
  return '';
}

function Marker({ kind }: { kind: DiffLine['kind'] | undefined }) {
  const sign = kind === 'add' ? '+' : kind === 'del' ? '-' : ' ';
  const tone = kind === 'add' ? 'text-success' : kind === 'del' ? 'text-destructive' : 'text-muted-foreground';
  return <span aria-hidden className={`w-5 shrink-0 select-none text-center font-semibold ${tone}`}>{sign}</span>;
}

export function DiffView({ path, text, status, label, binary = false, truncated = false, loadFileText, onOpenInCode }: DiffViewProps) {
  const id = useId().replace(/:/g, '');
  const stored = usePreference(DIFF_MODE_KEY);
  const mode: Mode = stored === 'split' ? 'split' : 'unified';
  const diff = useMemo(() => parseUnifiedDiff(text), [text]);
  const shownStatus = status ?? diff.status;
  const language = useMemo(() => languageFor(path), [path]);
  const highlighted = useMemo(() => highlightHunks(diff, language), [diff, language]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [fileLines, setFileLines] = useState<string[] | null>(null);
  const [fileError, setFileError] = useState(false);
  const [current, setCurrent] = useState(-1);
  const [announce, setAnnounce] = useState('');

  // Each run of changed lines, in order, named by an anchor on its first row.
  const anchors = useMemo(() => {
    const list: Array<{ hunk: number; start: number; key: string }> = [];
    diff.hunks.forEach((hunk, hunkIndex) => {
      for (const block of changeBlocks(hunk.lines)) list.push({ hunk: hunkIndex, start: block.start, key: `${id}-change-${list.length}` });
    });
    return list;
  }, [diff, id]);
  const anchorAt = useMemo(() => new Map(anchors.map((anchor, index) => [`${anchor.hunk}:${anchor.start}`, { ...anchor, index }])), [anchors]);

  const go = useCallback((step: 1 | -1) => {
    if (anchors.length === 0) return;
    const next = current < 0 ? (step === 1 ? 0 : anchors.length - 1) : Math.min(anchors.length - 1, Math.max(0, current + step));
    setCurrent(next);
    setAnnounce(`Change ${next + 1} of ${anchors.length}`);
    const element = document.getElementById((anchors[next] as { key: string }).key);
    if (element) {
      element.scrollIntoView({ block: 'center', behavior: 'auto' });
      element.focus({ preventScroll: true });
    }
  }, [anchors, current]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLButtonElement && (event.key === 'Enter' || event.key === ' ')) return;
    const next = event.key === ']' || (event.altKey && event.key === 'ArrowDown');
    const previous = event.key === '[' || (event.altKey && event.key === 'ArrowUp');
    if (!next && !previous) return;
    event.preventDefault();
    go(next ? 1 : -1);
  }

  async function revealGap(key: string) {
    if (!fileLines && loadFileText) {
      const textOfFile = await loadFileText().catch(() => null);
      if (textOfFile === null) { setFileError(true); return; }
      const lines = textOfFile.split(/\r\n|\n|\r/);
      if (lines.length > 1 && lines.at(-1) === '') lines.pop();
      setFileLines(lines);
    }
    setExpanded(currentSet => new Set(currentSet).add(key));
  }

  const toggleMode = (next: Mode) => setPreference(DIFF_MODE_KEY, next);
  const canReveal = Boolean(loadFileText) && shownStatus !== 'deleted' && shownStatus !== 'added' && shownStatus !== 'untracked' && !truncated;
  const openLine = firstChangedLine(diff);

  const renderLines = (lines: readonly DiffLine[], hunkIndex: number | null, offset = 0): ReactNode => {
    if (mode === 'split') {
      return splitRows(lines).map((row, index) => {
        const source = row.left ?? row.right;
        const position = source ? lines.indexOf(source) : -1;
        const anchor = hunkIndex === null ? undefined : anchorAt.get(`${hunkIndex}:${position + offset}`);
        const leftChanged = row.left && row.left.kind !== 'context';
        const firstOfBlock = anchor && (leftChanged || (row.right && row.right.kind !== 'context'));
        return (
          <div key={index} id={firstOfBlock ? anchor.key : undefined} tabIndex={firstOfBlock ? -1 : undefined} data-change={firstOfBlock ? anchor.index : undefined}
            className="grid grid-cols-[2.75rem_1.25rem_minmax(0,1fr)_2.75rem_1.25rem_minmax(0,1fr)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <Side line={row.left} side="old" highlighted={highlighted} language={language} />
            <Side line={row.right} side="new" highlighted={highlighted} language={language} />
          </div>
        );
      });
    }
    return lines.map((line, index) => {
      const anchor = hunkIndex === null ? undefined : anchorAt.get(`${hunkIndex}:${index + offset}`);
      return (
        <div key={index} id={anchor?.key} tabIndex={anchor ? -1 : undefined} data-change={anchor?.index}
          className={`flex min-w-full w-max outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${rowTone(line.kind)}`}>
          <span className="sr-only">{srLabel(line)}</span>
          <span aria-hidden className={NUMBER}>{line.oldNumber ?? ''}</span>
          <span aria-hidden className={NUMBER}>{line.newNumber ?? ''}</span>
          <Marker kind={line.kind} />
          <code className="whitespace-pre pr-4">
            <HighlightedLine tokens={tokensFor(line, highlighted, language)} />
          </code>
        </div>
      );
    });
  };

  const gapRow = (key: string, count: number | null, lines: DiffLine[] | null) => {
    if (lines && expanded.has(key)) return renderLines(lines, null);
    const text = count === null ? 'Show the rest of the file' : `Show ${count} hidden line${count === 1 ? '' : 's'}`;
    return (
      <div className="flex min-w-full items-center gap-2 border-y border-dashed bg-muted/40 px-2 py-0.5 text-muted-foreground">
        {canReveal || lines ? (
          <button type="button" onClick={() => void revealGap(key)} className="inline-flex min-h-7 items-center gap-1 rounded px-2 text-xs outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronDown className="size-3.5" aria-hidden /> {text}
          </button>
        ) : (
          <span className="px-2 text-xs">{count === null ? '' : `${count} unchanged line${count === 1 ? '' : 's'} not shown`}</span>
        )}
      </div>
    );
  };

  return (
    <section className="grid min-w-0 gap-2" aria-label={label ? `${label} diff` : `Diff of ${path}`} data-testid="diff-view">
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          {label ? <span className="text-xs font-semibold text-muted-foreground">{label}</span> : null}
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{STATUS_LABEL[shownStatus]}</span>
          {diff.status === 'renamed' && diff.oldPath ? <span className="min-w-0 break-all font-mono text-xs text-muted-foreground">from {diff.oldPath}</span> : null}
          <span className="font-mono text-xs">
            <span className="text-success" aria-hidden>+{diff.additions}</span>{' '}
            <span className="text-destructive" aria-hidden>−{diff.deletions}</span>
            <span className="sr-only">{diff.additions} added line{diff.additions === 1 ? '' : 's'}, {diff.deletions} removed line{diff.deletions === 1 ? '' : 's'}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label="Diff layout" className="inline-flex gap-0.5 rounded-md border p-0.5">
            <button type="button" aria-pressed={mode === 'unified'} onClick={() => toggleMode('unified')} className="inline-flex min-h-7 items-center gap-1 rounded px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium">
              <Rows3 className="size-3.5" aria-hidden /> Unified
            </button>
            <button type="button" aria-pressed={mode === 'split'} onClick={() => toggleMode('split')} className="inline-flex min-h-7 items-center gap-1 rounded px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium">
              <Columns2 className="size-3.5" aria-hidden /> Side by side
            </button>
          </div>
          <button type="button" className={CONTROL} onClick={() => go(-1)} disabled={anchors.length === 0} aria-label="Previous change" title="Previous change ([ or Alt+↑)">
            <ChevronUp className="size-3.5" aria-hidden />
          </button>
          <button type="button" className={CONTROL} onClick={() => go(1)} disabled={anchors.length === 0} aria-label="Next change" title="Next change (] or Alt+↓)">
            <ChevronDown className="size-3.5" aria-hidden />
          </button>
          {onOpenInCode && shownStatus !== 'deleted' ? (
            <button type="button" className={CONTROL} onClick={() => onOpenInCode(path, openLine)} aria-label={`Open ${path} in Code`}>
              <Code2 className="size-3.5" aria-hidden /> Open in Code
            </button>
          ) : null}
        </div>
        <span aria-live="polite" className="sr-only">{announce}</span>
      </header>

      {truncated ? <p className="text-xs text-muted-foreground">Diff output reached the 128 KiB limit and is truncated.</p> : null}
      {fileError ? <p className="text-xs text-muted-foreground">The file could not be read, so hidden lines stay hidden.</p> : null}
      {binary ? (
        <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">Binary file; a text diff is unavailable.</p>
      ) : diff.hunks.length === 0 ? (
        <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">{text.trim() === '' ? 'No text changes.' : 'No line changes (for example, only the file mode changed).'}</p>
      ) : (
        <div
          role="region"
          tabIndex={0}
          aria-label={`${path} changes${label ? `, ${label.toLowerCase()}` : ''}. Press ] for the next change and [ for the previous.`}
          onKeyDown={onKeyDown}
          className="max-h-[70vh] min-w-0 overflow-auto rounded-md border bg-muted/20 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className={mode === 'split' ? 'min-w-0' : 'w-max min-w-full'}>
            {diff.hunks.map((hunk, hunkIndex) => {
              const gap = gapBefore(diff.hunks, hunkIndex);
              const gapKey = `gap:${hunkIndex}`;
              return (
                <Fragment key={hunkIndex}>
                  {gap ? gapRow(gapKey, gap.count, fileLines ? gapLines(fileLines, gap) : null) : null}
                  <div className="sticky left-0 border-y bg-muted/60 px-3 py-0.5 text-muted-foreground">
                    <span className="sr-only">Hunk {hunkIndex + 1}: </span>{hunk.header}
                  </div>
                  {foldContext(hunk.lines).map(segment => {
                    if (segment.type === 'lines') return <Fragment key={segment.start}>{renderLines(hunk.lines.slice(segment.start, segment.end), hunkIndex, segment.start)}</Fragment>;
                    const key = `fold:${hunkIndex}:${segment.start}`;
                    const lines = hunk.lines.slice(segment.start, segment.end);
                    if (expanded.has(key)) return <Fragment key={key}>{renderLines(lines, hunkIndex, segment.start)}</Fragment>;
                    return (
                      <div key={key} className="flex min-w-full items-center border-y border-dashed bg-muted/40 px-2 py-0.5">
                        <button type="button" onClick={() => setExpanded(currentSet => new Set(currentSet).add(key))} className="inline-flex min-h-7 items-center gap-1 rounded px-2 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                          <ChevronDown className="size-3.5" aria-hidden /> Show {lines.length} hidden lines
                        </button>
                      </div>
                    );
                  })}
                </Fragment>
              );
            })}
            {canReveal && diff.hunks.length > 0 ? (() => {
              const last = diff.hunks.at(-1)!;
              const after = { newStart: last.newStart + last.newLines, oldStart: last.oldStart + last.oldLines, count: fileLines ? Math.max(0, fileLines.length - (last.newStart + last.newLines - 1)) : 0 };
              if (fileLines && after.count === 0) return null;
              return gapRow('gap:end', fileLines ? after.count : null, fileLines ? gapLines(fileLines, after) : null);
            })() : null}
          </div>
        </div>
      )}
    </section>
  );
}

function Side({ line, side, highlighted, language }: { line: DiffLine | null; side: 'old' | 'new'; highlighted: Highlighted; language: Language | null }) {
  if (!line) return <><span aria-hidden className="bg-muted/40" /><span aria-hidden className="bg-muted/40" /><span aria-hidden className="bg-muted/40" /></>;
  const number = side === 'old' ? line.oldNumber : line.newNumber;
  const tone = rowTone(line.kind);
  return (
    <>
      <span aria-hidden className={`${NUMBER} w-auto ${tone} ${side === 'new' ? 'border-l' : ''}`}>{number ?? ''}</span>
      <span aria-hidden className={`flex ${tone}`}><Marker kind={line.kind} /></span>
      {/* An unchanged line is read once, on the old side. */}
      <code aria-hidden={side === 'new' && line.kind === 'context' ? true : undefined} className={`min-w-0 whitespace-pre-wrap break-all pr-2 ${tone}`}>
        <span className="sr-only">{srLabel(line)}</span>
        <HighlightedLine tokens={tokensFor(line, highlighted, language)} />
      </code>
    </>
  );
}
