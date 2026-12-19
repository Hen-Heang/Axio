'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Info, Maximize2, Minimize2, Monitor, RotateCw, Scan, Smartphone, Square, Tablet } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { CopyButton } from '@/components/copy-button';
import { Select, TextInput } from '@/components/fields';
import { IconButton } from '@/components/icon-button';
import { cn } from '@ax-harness/reference/lib/utils';
import { clampSize, PREVIEW_SANDBOX, previewPath, previewStatus, previewUrl, QUICK_VIEWPORTS, VIEWPORTS, ZOOMS, zoomScale, type Viewport, type Zoom } from '@/lib/preview';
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
 *
 * `version` is a change token (the static preview's): when it changes, the frame reloads
 * at the same path. `onStop`, when given, adds a Stop preview button.
 */
const SIMULATION_NOTE = 'A viewport simulation, not a real device. If the page stays blank it may refuse to be shown in a frame: open it in the browser.';

export function LivePreview({ candidates, defaultServiceId, version = null, onStop, fill = false }: {
  candidates: PreviewCandidate[];
  defaultServiceId?: string | null;
  version?: string | null;
  onStop?: (service: PreviewCandidate['service']) => void | Promise<void>;
  /** Fill the height of the container (the side panel) rather than a share of the window. */
  fill?: boolean;
}) {
  const host = useSyncExternalStore(subscribeHost, () => window.location.host, () => '');
  const [chosen, setChosen] = useState<string | null>(defaultServiceId ?? null);
  const current = candidates.find(candidate => candidate.service.id === chosen) ?? candidates[0] ?? null;
  const [history, setHistory] = useState<{ paths: string[]; index: number }>({ paths: ['/'], index: 0 });
  const [typed, setTyped] = useState('/');
  const [invalid, setInvalid] = useState(false);
  // "Fit pane" by default: the app at its own CSS size in the space there is, unscaled, so
  // it stays readable in a narrow pane. A device size is one click away.
  const [viewportId, setViewportId] = useState<Viewport['id'] | 'pane'>('pane');
  const [custom, setCustom] = useState({ width: 1024, height: 768 });
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [maximized, setMaximized] = useState(false);
  // Whether the frame reported loading, for the current address; a frame that never
  // loads gets a short hint instead of staying blank without a word.
  const [loaded, setLoaded] = useState<string | null>(null);
  const [slow, setSlow] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [refreshed, setRefreshed] = useState<string | null>(null);
  const seenVersion = useRef<string | null>(version);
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
  const pane = viewportId === 'pane';
  const viewport = pane
    ? { width: Math.max(320, Math.floor(space.width) || 320), height: Math.max(320, Math.floor(space.height) || 320) }
    : viewportId === 'custom' ? { ...clampSize(custom.width, custom.height) } : VIEWPORTS.find(entry => entry.id === viewportId)!;
  const scale = pane ? 1 : zoomScale(zoom, viewport, space);
  const frameKey = url ? `${url}:${reload}` : null;
  const status = current ? previewStatus(current.service) : null;

  useEffect(() => {
    if (!frameKey) return;
    const timer = window.setTimeout(() => setSlow(frameKey), 10_000);
    return () => window.clearTimeout(timer);
  }, [frameKey]);

  // The files changed: reload the frame at the same path, and say so once.
  useEffect(() => {
    if (version === null) return;
    if (seenVersion.current !== null && seenVersion.current !== version) {
      setReload(value => value + 1);
      setRefreshed(new Date().toLocaleTimeString());
    }
    seenVersion.current = version;
  }, [version]);

  // Escape leaves the maximized preview.
  useEffect(() => {
    if (!maximized) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') setMaximized(false); };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [maximized]);
  const sizeName = pane ? 'Fit pane' : viewportId === 'custom' ? 'Custom' : VIEWPORTS.find(entry => entry.id === viewportId)?.label ?? QUICK_VIEWPORTS.find(entry => entry.id === viewportId)?.label ?? '';
  // Short: the size and scale only. The explanation is in the info tooltip, and the
  // framing advice appears only when a page does not load.
  const sizeLabel = useMemo(() => `${sizeName} · ${viewport.width} × ${viewport.height}${scale < 1 ? ` · ${Math.round(scale * 100)}%` : ''}`, [sizeName, viewport.width, viewport.height, scale]);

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
    return (
      <div className="grid gap-1 rounded-md border border-dashed p-4 text-sm" data-testid="live-preview-empty">
        <p className="font-medium">No frontend running</p>
        <p className="text-muted-foreground">Start the project’s dev or start command. Only a service Axio started, whose port answers, can be previewed.</p>
      </div>
    );
  }

  return (
    <div
      className={cn('grid min-w-0 gap-2', fill && !maximized && 'flex h-full flex-col', maximized && 'fixed inset-0 z-50 grid-rows-[auto_auto_minmax(0,1fr)] bg-background p-3')}
      data-testid="live-preview"
      role={maximized ? 'dialog' : undefined}
      aria-modal={maximized || undefined}
      aria-label={maximized ? 'Preview, maximized' : undefined}
    >
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Preview">
        {candidates.length > 1 ? (
          <Select aria-label="Service to preview" value={current?.service.id ?? ''} onChange={event => { setChosen(event.target.value); setHistory({ paths: ['/'], index: 0 }); setTyped('/'); }} className="h-8 w-auto">
            {candidates.map(candidate => <option key={candidate.service.id} value={candidate.service.id}>{candidate.name}</option>)}
          </Select>
        ) : null}
        <IconButton label="Back" compact disabled={history.index === 0} onClick={() => step(-1)}><ArrowLeft aria-hidden /></IconButton>
        <IconButton label="Forward" compact disabled={history.index >= history.paths.length - 1} onClick={() => step(1)}><ArrowRight aria-hidden /></IconButton>
        <IconButton label="Refresh" compact onClick={() => setReload(value => value + 1)}><RotateCw aria-hidden /></IconButton>
        <form className="min-w-40 flex-1" onSubmit={event => { event.preventDefault(); go(typed); }}>
          <TextInput aria-label="Preview path" aria-invalid={invalid || undefined} value={typed} onChange={event => { setTyped(event.target.value); setInvalid(false); }} className="h-8 font-mono text-xs" spellCheck={false} />
        </form>
        {url ? (
          <>
            <a href={url} target="_blank" rel="noreferrer" aria-label="Open in browser" title="Open in browser" className="inline-grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <CopyButton value={url} label="Copy preview address" />
          </>
        ) : null}
        <span className="inline-flex items-center gap-0.5" role="group" aria-label="Device size">
          <IconButton label="Fit pane size" compact aria-pressed={pane} onClick={() => setViewportId('pane')} className="aria-pressed:bg-muted aria-pressed:text-foreground">
            <Scan aria-hidden />
          </IconButton>
          {QUICK_VIEWPORTS.map(entry => {
            const Icon = entry.id === 'desktop' ? Monitor : entry.id === 'tablet' ? Tablet : Smartphone;
            return (
              <IconButton key={entry.id} label={`${entry.label} size`} compact aria-pressed={viewportId === entry.id} onClick={() => setViewportId(entry.id)} className="aria-pressed:bg-muted aria-pressed:text-foreground">
                <Icon aria-hidden />
              </IconButton>
            );
          })}
        </span>
        <Select aria-label="Viewport" value={viewportId} onChange={event => setViewportId(event.target.value as Viewport['id'] | 'pane')} className="h-8 w-auto">
          <option value="pane">Fit pane</option>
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
        {pane ? null : (
          <Select aria-label="Zoom" value={zoom} onChange={event => setZoom(event.target.value as Zoom)} className="h-8 w-auto">
            {ZOOMS.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </Select>
        )}
        <IconButton label={maximized ? 'Restore preview size (Escape)' : 'Maximize preview'} compact onClick={() => setMaximized(value => !value)} aria-pressed={maximized}>
          {maximized ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </IconButton>
        {onStop && current ? (
          <IconButton
            label={stopping ? 'Stopping the preview…' : 'Stop preview'}
            compact
            disabled={stopping || current.service.state === 'stopping'}
            onClick={() => { setStopping(true); void Promise.resolve(onStop(current.service)).finally(() => setStopping(false)); }}
          >
            <Square className="fill-current" aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        {url ? <span className="min-w-0 truncate font-mono" title={url}><span className="sr-only">Preview address: </span><span data-testid="preview-url">{url}</span></span> : null}
        {url ? <span aria-hidden>·</span> : null}
        <span className="shrink-0" data-testid="preview-size">{sizeLabel}</span>
        <span className="shrink-0" title={SIMULATION_NOTE}><Info className="size-3.5" aria-hidden /><span className="sr-only">{SIMULATION_NOTE}</span></span>
      </p>
      <p className="sr-only" role="status" aria-live="polite">{refreshed ? `The files changed; the preview reloaded at ${refreshed}.` : ''}</p>
      {invalid ? <p role="alert" className="text-xs text-destructive">Type a path on this application, starting with /.</p> : null}
      {frameKey && slow === frameKey && loaded !== frameKey ? (
        <p role="status" className="text-xs text-muted-foreground">
          The page has not finished loading. It may be slow, or it may refuse to be framed (X-Frame-Options or frame-ancestors); Axio does not change its headers. Open it in the browser to check.
        </p>
      ) : null}
      <div ref={stage} className={cn('min-h-80 rounded-md border bg-muted/30', pane ? 'overflow-hidden' : 'overflow-auto', maximized ? 'h-full' : fill ? 'flex-1' : 'h-[min(70vh,56rem)]')}>
        {url ? (
          <div style={{ width: viewport.width * scale, height: viewport.height * scale }} className="mx-auto">
            <iframe
              key={frameKey!}
              onLoad={() => setLoaded(frameKey)}
              src={url}
              title={`Preview of ${current?.name ?? 'the application'}`}
              sandbox={PREVIEW_SANDBOX}
              referrerPolicy="no-referrer"
              style={{ width: viewport.width, height: viewport.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}
              className="border-0 bg-white"
            />
          </div>
        ) : (
          <div className="grid gap-1 p-4 text-sm" role="status">
            <p className="font-medium">{status?.title ?? 'No address yet'}</p>
            <p className="text-muted-foreground">{status?.detail ?? 'This service has no confirmed address yet.'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
