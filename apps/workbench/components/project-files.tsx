'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, File, Folder, RefreshCw } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { get } from '@/lib/client/api';
import { t, type MessageKey } from '@/lib/i18n';

/*
 * The Code view's read-only file explorer: the task project's files as Git lists them,
 * and one file's text with line numbers. Nothing here writes, and the server only
 * reads a path it finds in that same list.
 */

interface FileText { path: string; size: number; text: string }

interface FolderNode { name: string; path: string; folders: FolderNode[]; files: string[] }

const MAX_MATCHES = 300;

function buildTree(files: readonly string[]): FolderNode {
  const root: FolderNode = { name: '', path: '', folders: [], files: [] };
  const index = new Map<string, FolderNode>([['', root]]);
  for (const file of files) {
    const parts = file.split('/');
    let parent = root;
    for (let depth = 0; depth < parts.length - 1; depth += 1) {
      const path = parts.slice(0, depth + 1).join('/');
      let folder = index.get(path);
      if (!folder) {
        folder = { name: parts[depth] ?? '', path, folders: [], files: [] };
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

function Rows({ node, depth, expanded, toggle, selected, open }: {
  node: FolderNode;
  depth: number;
  expanded: ReadonlySet<string>;
  toggle: (path: string) => void;
  selected: string | null;
  open: (path: string) => void;
}) {
  const indent = { paddingLeft: `${0.5 + depth * 0.875}rem` };
  return (
    <>
      {node.folders.map(folder => {
        const isOpen = expanded.has(folder.path);
        return (
          <li key={folder.path} className="min-w-0">
            <button type="button" aria-expanded={isOpen} onClick={() => toggle(folder.path)} className={ROW} style={indent}>
              <ChevronRight className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden />
              <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate font-mono text-xs">{folder.name}</span>
            </button>
            {isOpen ? (
              <ul className="min-w-0">
                <Rows node={folder} depth={depth + 1} expanded={expanded} toggle={toggle} selected={selected} open={open} />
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

function Viewer({ file }: { file: FileText }) {
  const lines = useMemo(() => {
    const split = file.text.split(/\r\n|\n|\r/);
    // A final newline ends the last line; it does not start an empty one.
    if (split.length > 1 && split.at(-1) === '') split.pop();
    return split;
  }, [file.text]);
  const numbers = useMemo(() => lines.map((_, index) => index + 1).join('\n'), [lines]);
  return (
    <div className="max-h-[70vh] min-w-0 overflow-auto rounded-md border bg-muted/30" tabIndex={0} role="region" aria-label={file.path}>
      <div className="flex min-w-max font-mono text-xs leading-5">
        <pre aria-hidden className="sticky left-0 select-none border-r bg-muted px-3 py-2 text-right text-muted-foreground">{numbers}</pre>
        <pre className="px-3 py-2"><code>{lines.join('\n')}</code></pre>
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
  const readSequence = useRef(0);
  const base = `/api/tasks/${encodeURIComponent(taskId)}/files`;

  const loadList = useCallback(async () => {
    setLoading(true);
    const reply = await get<{ files: string[]; truncated: boolean }>(base);
    if (reply.ok) {
      setFiles(reply.data.files);
      setTruncated(reply.data.truncated);
      setListError(null);
    } else {
      setListError(failure(reply.error));
    }
    setLoading(false);
  }, [base]);

  useEffect(() => {
    // The list is read once when the tab first shows; Refresh reads it again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadList();
  }, [loadList]);

  const open = useCallback(async (path: string) => {
    const request = ++readSequence.current;
    setSelected(path);
    setReading(true);
    setFileError(null);
    const response = await fetch(`${base}?path=${encodeURIComponent(path)}`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) as Partial<FileText> & { error?: string; size?: number } : { error: 'unknown' };
    if (request !== readSequence.current) return;
    if (response?.ok && typeof body.text === 'string') {
      setFile({ path, size: body.size ?? 0, text: body.text });
    } else {
      setFile(null);
      setFileError(failure(body.error ?? 'unknown', body.size));
    }
    setReading(false);
  }, [base]);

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
                <Rows node={tree} depth={0} expanded={expanded} toggle={toggle} selected={selected} open={path => void open(path)} />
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
                <CopyButton value={selected} label={`Copy path ${selected}`} />
              </div>
              {reading ? <p role="status" className="text-sm text-muted-foreground">{t('files.reading')}</p> : null}
              {!reading && fileError ? <p role="status" className="text-sm text-muted-foreground">{fileError}</p> : null}
              {!reading && file && file.path === selected ? <Viewer file={file} /> : null}
            </div>
          ) : (
            <p role="status" className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">{t('files.pick')}</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
