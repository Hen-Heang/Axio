'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { Select, TextInput } from '@/components/fields';
import { IconButton } from '@/components/icon-button';
import { clampSize, fitScale, PREVIEW_SANDBOX, previewPath, previewUrl, VIEWPORTS, type Viewport } from '@/lib/preview';
import type { ServiceView } from '@/lib/services-view';

export interface PreviewCandidate {
  service: ServiceView;
  /** What to call it: the repository's name. */
  name: string;
}

const subscribeHost = () => () => {};

/**
 * A running local service in a sandboxed frame, at a chosen viewport size. Axio keeps its
 * own address history (paths typed or reloaded here); navigation inside the application
 * is the application's own, so Back and Forward walk Axio's list, not the frame's.
 * Mounted only while shown: a closed preview loads nothing.
 */
export function LivePreview({ candidates, defaultServiceId }: { candidates: PreviewCandidate[]; defaultServiceId?: string | null }) {
  const host = useSyncExternalStore(subscribeHost, () => window.location.host, () => '');
  const [chosen, setChosen] = useState<string | null>(defaultServiceId ?? null);
  const current = candidates.find(candidate => candidate.service.id === chosen) ?? candidates[0] ?? null;
  const [history, setHistory] = useState<{ paths: string[]; index: number }>({ paths: ['/'], index: 0 });
  const [typed, setTyped] = useState('/');
  const [invalid, setInvalid] = useState(false);
  const [viewportId, setViewportId] = useState<Viewport['id']>('desktop');
  const [custom, setCustom] = useState({ width: 1024, height: 768 });
  const [zoom, setZoom] = useState<'fit' | '100'>('fit');
  const [reload, setReload] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSpace({ width: entry!.contentRect.width, height: entry!.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const path = history.paths[history.index] ?? '/';
  const url = current && host ? previewUrl(current.service, host, path) : null;
  const viewport = viewportId === 'custom' ? { ...clampSize(custom.width, custom.height) } : VIEWPORTS.find(entry => entry.id === viewportId)!;
  const scale = zoom === 'fit' ? fitScale(viewport, space) : 1;
  const sizeLabel = useMemo(() => `${viewport.width} × ${viewport.height}${scale < 1 ? ` at ${Math.round(scale * 100)}%` : ''}`, [viewport.width, viewport.height, scale]);

  const go = (input: string) => {
    const next = previewPath(input);
    setInvalid(next === null);
    if (!next) return;
    setTyped(next);
    setHistory(current => ({ paths: [...current.paths.slice(0, current.index + 1), next].slice(-50), index: Math.min(current.index + 1, 49) }));
  };
  const step = (delta: number) => setHistory(current => {
    const index = Math.max(0, Math.min(current.paths.length - 1, current.index + delta));
    setTyped(current.paths[index] ?? '/');
    return { ...current, index };
  });

  if (candidates.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing to preview yet: start a service. Only a service Axio started, whose port answers, can be previewed.</p>;
  }

  return (
    <div className="grid min-w-0 gap-2" data-testid="live-preview">
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Preview">
        {candidates.length > 1 ? (
          <Select aria-label="Service to preview" value={current?.service.id ?? ''} onChange={event => { setChosen(event.target.value); setHistory({ paths: ['/'], index: 0 }); setTyped('/'); }} className="h-8 w-auto">
            {candidates.map(candidate => <option key={candidate.service.id} value={candidate.service.id}>{candidate.name}</option>)}
          </Select>
        ) : null}
        <IconButton label="Back" compact disabled={history.index === 0} onClick={() => step(-1)}><ArrowLeft aria-hidden /></IconButton>
        <IconButton label="Forward" compact disabled={history.index >= history.paths.length - 1} onClick={() => step(1)}><ArrowRight aria-hidden /></IconButton>
        <IconButton label="Reload" compact onClick={() => setReload(value => value + 1)}><RotateCw aria-hidden /></IconButton>
        <form className="min-w-40 flex-1" onSubmit={event => { event.preventDefault(); go(typed); }}>
          <TextInput aria-label="Preview path" aria-invalid={invalid || undefined} value={typed} onChange={event => { setTyped(event.target.value); setInvalid(false); }} className="h-8 font-mono text-xs" spellCheck={false} />
        </form>
        {url ? (
          <>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <ExternalLink className="size-3.5" aria-hidden />Open in browser
            </a>
            <CopyButton value={url} label="Copy preview address" />
          </>
        ) : null}
        <Select aria-label="Viewport" value={viewportId} onChange={event => setViewportId(event.target.value as Viewport['id'])} className="h-8 w-auto">
          {VIEWPORTS.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          <option value="custom">Custom…</option>
        </Select>
        {viewportId === 'custom' ? (
          <span className="inline-flex items-center gap-1 text-xs">
            <TextInput aria-label="Viewport width" type="number" min={320} max={3840} value={custom.width} onChange={event => setCustom(value => ({ ...value, width: Number(event.target.value) }))} className="h-8 w-20" />
            ×
            <TextInput aria-label="Viewport height" type="number" min={320} max={2400} value={custom.height} onChange={event => setCustom(value => ({ ...value, height: Number(event.target.value) }))} className="h-8 w-20" />
          </span>
        ) : null}
        <Select aria-label="Zoom" value={zoom} onChange={event => setZoom(event.target.value as 'fit' | '100')} className="h-8 w-auto">
          <option value="fit">Fit</option>
          <option value="100">100%</option>
        </Select>
      </div>
      {invalid ? <p role="alert" className="text-xs text-destructive">Type a path on this application, starting with /.</p> : null}
      <p className="text-xs text-muted-foreground">
        {sizeLabel} · a viewport simulation, not a real device. If it stays blank, the application may refuse to be shown in a frame: open it in the browser.
      </p>
      <div ref={stage} className="h-[min(70vh,56rem)] min-h-80 overflow-auto rounded-md border bg-muted/30">
        {url ? (
          <div style={{ width: viewport.width * scale, height: viewport.height * scale }} className="mx-auto">
            <iframe
              key={`${url}:${reload}`}
              src={url}
              title={`Preview of ${current?.name ?? 'the application'}`}
              sandbox={PREVIEW_SANDBOX}
              referrerPolicy="no-referrer"
              style={{ width: viewport.width, height: viewport.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}
              className="border-0 bg-white"
            />
          </div>
        ) : <p className="p-4 text-sm text-muted-foreground">This service has no confirmed address yet.</p>}
      </div>
    </div>
  );
}
