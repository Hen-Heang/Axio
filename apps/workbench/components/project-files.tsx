'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ChevronRight, Clock, File, Folder, RefreshCw, WrapText } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { HighlightedLine } from '@/components/code-highlight';
import { useCodeTarget } from '@/components/code-surface';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { get } from '@/lib/client/api';
import { highlightLines, languageFor } from '@/lib/highlight';
import { t, type MessageKey } from '@/lib/i18n';

/*
 * The Code view's read-only file explorer: the task project's files as Git lists them,
 * and one file's text with line numbers. Nothing here writes, and the server only
 * reads a path it finds in that same list.
 */

interface FileText { path: string; size: number; text: string }

interface FolderNode { name: string; path: string; folders: FolderNode[]; files: string[]; generated: boolean }

const MAX_MATCHES = 300;
const MAX_RECENT = 8;
const WRAP_KEY = 'axio.code.wrap';

/**
 * Folders that hold dependencies or build output. Git usually ignores them already; when
 * a project tracks one anyway, it stays out of the tree until the person asks for it.
 */
export const GENERATED_FOLDERS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', 'target', 'coverage', '.gradle', '.turbo', '.cache']);

function recentKey(scope: string): string {
  return `axio.code.recent.${scope}`;
}

function readRecent(scope: string): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(recentKey(scope)) ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function writeRecent(scope: string, paths: string[]): void {
  try {
    window.localStorage.setItem(recentKey(scope), JSON.stringify(paths.slice(0, MAX_RECENT)));
  } catch {
    // Storage blocked: the list lasts for this page view only.
  }
}

function ancestors(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
}

function splitLines(text: string): string[] {
  const split = text.split(/\r\n|\n|\r/);
  // A final newline ends the last line; it does not start an empty one.
  if (split.length > 1 && split.at(-1) === '') split.pop();
  return split;
}

function buildTree(files: readonly string[]): FolderNode {
  const root: FolderNode = { name: '', path: '', folders: [], files: [], generated: false };
  const index = new Map<string, FolderNode>([['', root]]);
  for (const file of files) {
    const parts = file.split('/');
    let parent = root;
    for (let depth = 0; depth < parts.length - 1; depth += 1) {
      const path = parts.slice(0, depth + 1).join('/');
      let folder = index.get(path);
      if (!folder) {
        folder = { name: parts[depth] ?? '', path, folders: [], files: [], generated: parent.generated || GENERATED_FOLDERS.has(parts[depth] ?? '') };
        index.set(path, folder);
        parent.folders.push(folder);
      }
      parent = folder;
    }
    parent.files.push(file);
  }
  const sort = (node: FolderNode) => {
    node.folders.sort((a, b) => a.name.localeCompare(b.name));
    node.files.sort((a, b) => a.localeCompare(b));
    node.folders.forEach(sort);
  };
  sort(root);
  return root;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function failure(error: string, size?: number): string {
  const key = `files.error.${error}` as MessageKey;
  const text = t(key, { size: size === undefined ? '' : formatSize(size) });
  return text === key ? t('files.error.unknown') : text;
}

const ROW = 'flex min-h-8 w-full min-w-0 items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring';

function Rows({ node, depth, expanded, toggle, selected, open, showGenerated }: {
  node: FolderNode;
  depth: number;
  expanded: ReadonlySet<string>;
  toggle: (path: string) => void;
  selected: string | null;
  open: (path: string) => void;
  showGenerated: boolean;
}) {
  const indent = { paddingLeft: `${0.5 + depth * 0.875}rem` };
  return (
    <>
      {node.folders.filter(folder => showGenerated || !folder.generated).map(folder => {
        const isOpen = expanded.has(folder.path);
        return (
          <li key={folder.path} className="min-w-0">
            <button type="button" aria-expanded={isOpen} onClick={() => toggle(folder.path)} className={ROW} style={indent}>
              <ChevronRight className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden />
              <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className={`min-w-0 truncate font-mono text-xs ${folder.generated ? 'text-muted-foreground' : ''}`}>{folder.name}</span>
            </button>
            {isOpen ? (
              <ul className="min-w-0">
                <Rows node={folder} depth={depth + 1} expanded={expanded} toggle={toggle} selected={selected} open={open} showGenerated={showGenerated} />
              </ul>
            ) : null}
          </li>
        );
      })}
      {node.files.map(file => (
        <li key={file} className="min-w-0">
          <button type="button" aria-pressed={selected === file} onClick={() => open(file)} className={`${ROW} aria-pressed:bg-muted`} style={{ paddingLeft: `${1.375 + depth * 0.875}rem` }} title={file}>
            <File className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 truncate font-mono text-xs">{file.slice(file.lastIndexOf('/') + 1)}</span>
          </button>
        </li>
      ))}
    </>
  );
}

function Viewer({ file, wrap, line }: { file: FileText; wrap: boolean; line: number | null }) {
  const id = useId().replace(/:/g, '');
  const lines = useMemo(() => splitLines(file.text), [file.text]);
  const tokens = useMemo(() => highlightLines(lines, languageFor(file.path)), [lines, file.path]);
  const width = `${String(lines.length).length + 2}ch`;

  useEffect(() => {
    if (line === null) return;
    document.getElementById(`${id}-L${line}`)?.scrollIntoView({ block: 'center' });
  }, [id, line, file]);

  return (
    <div className="max-h-[70vh] min-w-0 overflow-auto rounded-md border bg-muted/30" tabIndex={0} role="region" aria-label={file.path} data-wrap={wrap ? 'on' : 'off'}>
      <div className={`py-2 font-mono text-xs leading-5 ${wrap ? 'min-w-0' : 'w-max min-w-full'}`}>
        {lines.map((text, index) => {
          const number = index + 1;
          const active = number === line;
          return (
            <div key={index} id={`${id}-L${number}`} data-line={number} aria-current={active ? 'location' : undefined} className={`flex ${active ? 'bg-warning/10' : ''}`}>
              <span aria-hidden className={`sticky left-0 shrink-0 select-none border-r px-2 text-right tabular-nums text-muted-foreground ${active ? 'bg-warning/25 font-semibold text-foreground' : 'bg-muted'}`} style={{ width }}>{number}</span>
              <code className={`px-3 ${wrap ? 'min-w-0 whitespace-pre-wrap break-all' : 'whitespace-pre'}`}><HighlightedLine tokens={tokens[index] ?? []} /></code>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ProjectFiles({ taskId }: { taskId: string }) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [file, setFile] = useState<FileText | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [scope, setScope] = useState(taskId);
  const [recent, setRecent] = useState<string[]>([]);
  const [showGenerated, setShowGenerated] = useState(false);
  const [line, setLine] = useState<number | null>(null);
  const [lineInput, setLineInput] = useState('');
  const readSequence = useRef(0);
  const handledTarget = useRef(0);
  const target = useCodeTarget();
  const wrap = usePreference(WRAP_KEY) === 'on';
  const base = `/api/tasks/${encodeURIComponent(taskId)}/files`;

  const loadList = useCallback(async () => {
    setLoading(true);
    const reply = await get<{ files: string[]; truncated: boolean; project?: string }>(base);
    if (reply.ok) {
      // Recently viewed files are kept per project, so tasks of one project share them.
      const nextScope = reply.data.project ?? taskId;
      const listed = new Set(reply.data.files);
      setScope(nextScope);
      setRecent(readRecent(nextScope).filter(path => listed.has(path)));
      setFiles(reply.data.files);
      setTruncated(reply.data.truncated);
      setListError(null);
    } else {
      setListError(failure(reply.error));
    }
    setLoading(false);
  }, [base, taskId]);

  useEffect(() => {
    // The list is read once when the tab first shows; Refresh reads it again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadList();
  }, [loadList]);

  const open = useCallback(async (path: string, atLine: number | null = null) => {
    const request = ++readSequence.current;
    setSelected(path);
    setLine(atLine);
    setLineInput(atLine === null ? '' : String(atLine));
    // The address names the open file, so a reload or a shared link opens it again.
    const url = new URL(window.location.href);
    url.searchParams.set('path', path);
    if (atLine === null) url.searchParams.delete('line'); else url.searchParams.set('line', String(atLine));
    window.history.replaceState(window.history.state, '', url);
    setReading(true);
    setFileError(null);
    const response = await fetch(`${base}?path=${encodeURIComponent(path)}`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) as Partial<FileText> & { error?: string; size?: number } : { error: 'unknown' };
    if (request !== readSequence.current) return;
    if (response?.ok && typeof body.text === 'string') {
      setFile({ path, size: body.size ?? 0, text: body.text });
      setRecent(current => {
        const next = [path, ...current.filter(item => item !== path)].slice(0, MAX_RECENT);
        writeRecent(scope, next);
        return next;
      });
    } else {
      setFile(null);
      setFileError(failure(body.error ?? 'unknown', body.size));
    }
    setReading(false);
  }, [base, scope]);

  // A diff's "Open in Code", or a link with ?path=…&line=…, opens that file once the list is here.
  useEffect(() => {
    if (!target || !files || handledTarget.current === target.nonce) return;
    handledTarget.current = target.nonce;
    setFilter('');
    setExpanded(current => new Set([...current, ...ancestors(target.path)]));
    void open(target.path, target.line);
  }, [target, files, open]);

  function goToLine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const wanted = Number(lineInput);
    if (!Number.isInteger(wanted) || wanted < 1) return;
    const bounded = Math.min(wanted, Math.max(1, lineCount));
    setLine(bounded);
    setLineInput(String(bounded));
    const url = new URL(window.location.href);
    url.searchParams.set('line', String(bounded));
    window.history.replaceState(window.history.state, '', url);
  }

  const toggle = useCallback((path: string) => {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  }, []);

  const tree = useMemo(() => buildTree(files ?? []), [files]);
  const query = filter.trim().toLocaleLowerCase();
  const matches = useMemo(() => (query === '' || !files ? [] : files.filter(path => path.toLocaleLowerCase().includes(query))), [files, query]);
  const lineCount = file ? file.text.split(/\r\n|\n|\r/).length - (/(\r\n|\n|\r)$/.test(file.text) ? 1 : 0) : 0;
  const generatedCount = useMemo(() => {
    let count = 0;
    const walk = (node: FolderNode) => node.folders.forEach(folder => { if (folder.generated && !node.generated) count += 1; else walk(folder); });
    walk(tree);
    return count;
  }, [tree]);

  return (
    <section aria-labelledby={`files-heading-${taskId}`} className="grid min-w-0 gap-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`files-heading-${taskId}`} className="text-sm font-semibold">{t('files.heading')}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{t('files.note')}</p>
        </div>
        <button type="button" onClick={() => void loadList()} disabled={loading} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          {t('files.refresh')}
        </button>
      </div>

      {listError ? <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">{listError}</p> : null}
      {loading && !files ? <p role="status" className="text-sm text-muted-foreground">{t('files.loading')}</p> : null}

      {files ? (
        <div className="grid min-w-0 gap-4 @3xl:grid-cols-[minmax(15rem,22rem)_minmax(0,1fr)] @3xl:items-start">
          <div className="grid min-w-0 gap-3">
            <label className="grid gap-1 text-xs font-medium" htmlFor={`file-search-${taskId}`}>
              {t('files.filter')}
              <input id={`file-search-${taskId}`} value={filter} onChange={event => setFilter(event.target.value)} placeholder={t('files.filterPlaceholder')} className="min-h-9 min-w-0 rounded-md border bg-background px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
            <p className="text-xs text-muted-foreground">
              {t('files.count', { count: files.length.toLocaleString('en-US') })}
              {truncated ? ` · ${t('files.truncated', { count: files.length.toLocaleString('en-US') })}` : ''}
            </p>
            {query === '' && recent.length > 0 ? (
              <div className="grid min-w-0 gap-1">
                <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Clock className="size-3.5" aria-hidden /> Recently viewed</h3>
                <ul aria-label="Recently viewed files" className="grid min-w-0 gap-0.5">
                  {recent.map(path => (
                    <li key={path} className="min-w-0">
                      <button type="button" aria-pressed={selected === path} onClick={() => void open(path)} title={path} className={`${ROW} px-2 aria-pressed:bg-muted`}>
                        <File className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 truncate font-mono text-xs">{path}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {generatedCount > 0 && query === '' ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={showGenerated} onChange={event => setShowGenerated(event.target.checked)} />
                Show dependency and build output folders ({generatedCount})
              </label>
            ) : null}
            {files.length === 0 ? (
              <p className="rounded-lg border px-3 py-4 text-sm text-muted-foreground">{t('files.empty')}</p>
            ) : query !== '' ? (
              <ul aria-label={t('files.tree')} className="grid max-h-[70vh] min-w-0 gap-0.5 overflow-auto rounded-lg border p-1">
                {matches.slice(0, MAX_MATCHES).map(path => (
                  <li key={path} className="min-w-0">
                    <button type="button" aria-pressed={selected === path} onClick={() => void open(path)} className={`${ROW} px-2 aria-pressed:bg-muted`}>
                      <span className="min-w-0 break-all font-mono text-xs">{path}</span>
                    </button>
                  </li>
                ))}
                {matches.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">{t('files.noMatch')}</li> : null}
                {matches.length > MAX_MATCHES ? <li className="px-3 py-2 text-xs text-muted-foreground">{t('files.moreMatches', { count: MAX_MATCHES })}</li> : null}
              </ul>
            ) : (
              <ul aria-label={t('files.tree')} className="max-h-[70vh] min-w-0 overflow-auto rounded-lg border p-1">
                <Rows node={tree} depth={0} expanded={expanded} toggle={toggle} selected={selected} open={path => void open(path)} showGenerated={showGenerated} />
              </ul>
            )}
          </div>

          {selected ? (
            <div className="grid min-w-0 gap-3 rounded-lg border p-3 sm:p-4">
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-all font-mono text-xs font-semibold">{selected}</h3>
                  {file && file.path === selected ? <p className="mt-1 text-xs text-muted-foreground">{t('files.size', { size: formatSize(file.size), lines: lineCount.toLocaleString('en-US') })}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <CopyButton value={selected} label={`Copy path ${selected}`} />
                  {file && file.path === selected ? <CopyButton value={file.text} label={`Copy contents of ${selected}`} /> : null}
                </div>
              </div>
              {file && file.path === selected && !reading ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" aria-pressed={wrap} onClick={() => setPreference(WRAP_KEY, wrap ? 'off' : 'on')} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium">
                    <WrapText className="size-3.5" aria-hidden /> Wrap lines
                  </button>
                  <form onSubmit={goToLine} className="flex items-center gap-1">
                    <label htmlFor={`go-to-line-${taskId}`} className="text-xs text-muted-foreground">Go to line</label>
                    <input id={`go-to-line-${taskId}`} type="number" inputMode="numeric" min={1} max={Math.max(1, lineCount)} value={lineInput} onChange={event => setLineInput(event.target.value)} className="min-h-8 w-20 rounded-md border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    <button type="submit" className="inline-flex min-h-8 items-center rounded-md border px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">Go</button>
                  </form>
                </div>
              ) : null}
              {reading ? <p role="status" className="text-sm text-muted-foreground">{t('files.reading')}</p> : null}
              {!reading && fileError ? <p role="status" className="text-sm text-muted-foreground">{fileError}</p> : null}
              {!reading && file && file.path === selected ? <Viewer file={file} wrap={wrap} line={line} /> : null}
            </div>
          ) : (
            <p role="status" className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">{t('files.pick')}</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
