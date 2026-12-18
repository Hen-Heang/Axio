/*
 * The embedded preview of a running local service. Pure helpers, shared by the page and
 * the tests.
 *
 * Only a service Axio started, whose port a connection confirmed, is ever previewed, and
 * only on loopback. The frame uses the *other* loopback name than the one Axio is open on
 * (localhost when Axio is on 127.0.0.1, and the reverse), so the browser never sends
 * Axio's host-only access cookie to the application. The application runs in a sandboxed
 * frame of its own origin: it cannot reach Axio's page, and Axio's API refuses its origin.
 * Axio's pages also send `frame-src` limited to loopback, so even a link inside the app
 * cannot load a remote site into the frame.
 */

export interface Viewport {
  id: 'desktop' | 'laptop' | 'tablet' | 'phone' | 'custom';
  label: string;
  width: number;
  height: number;
}

export const VIEWPORTS: Viewport[] = [
  { id: 'desktop', label: 'Desktop', width: 1440, height: 900 },
  { id: 'laptop', label: 'Laptop', width: 1280, height: 800 },
  { id: 'tablet', label: 'Tablet', width: 820, height: 1180 },
  // The CSS viewport of an iPhone 15 Pro Max (430 × 932 points); a simulation, not the device.
  { id: 'phone', label: 'iPhone 15 Pro Max', width: 430, height: 932 },
];

export const MIN_SIZE = 320;
export const MAX_WIDTH = 3840;
export const MAX_HEIGHT = 2400;

export function clampSize(width: number, height: number): { width: number; height: number } {
  const clamp = (value: number, max: number) => Math.round(Math.min(max, Math.max(MIN_SIZE, Number.isFinite(value) ? value : MIN_SIZE)));
  return { width: clamp(width, MAX_WIDTH), height: clamp(height, MAX_HEIGHT) };
}

/** The scale that fits a viewport into the space available, never above 1. */
export function fitScale(viewport: { width: number; height: number }, space: { width: number; height: number }): number {
  if (space.width <= 0 || space.height <= 0) return 1;
  return Math.min(1, space.width / viewport.width, space.height / viewport.height);
}

/** The loopback name the preview uses: the one Axio is not open on. */
export function previewHost(axioHost: string): 'localhost' | '127.0.0.1' {
  return axioHost.split(':')[0] === 'localhost' ? '127.0.0.1' : 'localhost';
}

/**
 * A path typed in the preview's address field: same origin only. No scheme, no
 * `//host`, no backslash, no control characters. Returns the path or null.
 */
export function previewPath(input: string): string | null {
  const value = input.trim() || '/';
  if (value.length > 500 || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f\u007f\s]/.test(value)) return null;
  return value;
}

export interface PreviewSource {
  url: string | null;
  port: number | null;
  portConfirmed: boolean;
  service: boolean;
  state: string;
}

/** The address to frame for a service, or null when it may not be previewed. */
export function previewUrl(source: PreviewSource, axioHost: string, path = '/'): string | null {
  if (!source.service || !source.portConfirmed || !source.url || source.port === null) return null;
  if (!['running', 'unhealthy', 'starting'].includes(source.state)) return null;
  if (!Number.isInteger(source.port) || source.port < 1024 || source.port > 65535) return null;
  const checkedPath = previewPath(path);
  if (!checkedPath) return null;
  return `http://${previewHost(axioHost)}:${source.port}${checkedPath}`;
}

/** The sandbox the frame runs in: scripts and forms of its own origin; no top navigation. */
export const PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-same-origin allow-popups allow-modals';
