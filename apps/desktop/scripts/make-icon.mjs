// Draws the Axio mark (an "A" on a rounded dark square) without an image library:
//   src-tauri/app-icon.png  1024×1024, which `tauri icon` turns into the Tauri icon set
//   edge/axio.ico           16–256 px, for the Edge launcher's Windows shortcut
//   apps/workbench/app/icon.png  256 px, Axio's page icon (the Edge window's taskbar icon)
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SIZE = 1024;
const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');

const background = [17, 17, 19];
const accent = [139, 156, 246];

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function coverage(x, y) {
  // Rounded square.
  const radius = 220, inset = 40;
  const qx = Math.max(Math.abs(x - SIZE / 2) - (SIZE / 2 - inset - radius), 0);
  const qy = Math.max(Math.abs(y - SIZE / 2) - (SIZE / 2 - inset - radius), 0);
  const square = Math.hypot(qx, qy) - radius;
  // The "A": two legs and a bar, as thick round-capped strokes.
  const half = 46;
  const legs = Math.min(
    distanceToSegment(x, y, 512, 250, 300, 780),
    distanceToSegment(x, y, 512, 250, 724, 780),
    distanceToSegment(x, y, 392, 580, 632, 580),
  ) - half;
  return { inside: Math.min(1, Math.max(0, 0.5 - square)), mark: Math.min(1, Math.max(0, 0.5 - legs)) };
}

function pixels(size) {
  const scale = SIZE / size;
  const raw = Buffer.alloc((size * 4 + 1) * size);
for (let y = 0; y < size; y++) {
  const row = y * (size * 4 + 1);
  raw[row] = 0;
  for (let x = 0; x < size; x++) {
    const { inside, mark } = sample(x, y, scale);
    const color = background.map((channel, i) => Math.round(channel + (accent[i] - channel) * mark));
    const offset = row + 1 + x * 4;
    raw[offset] = color[0];
    raw[offset + 1] = color[1];
    raw[offset + 2] = color[2];
    raw[offset + 3] = Math.round(255 * inside);
  }
}
  return raw;
}

/** Averages 4×4 samples per pixel so small sizes stay smooth. */
function sample(x, y, scale) {
  let inside = 0, mark = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const hit = coverage((x + (i + 0.5) / 4) * scale, (y + (j + 0.5) / 4) * scale);
    inside += hit.inside; mark += hit.mark * hit.inside;
  }
  return { inside: inside / 16, mark: inside ? mark / inside : 0 };
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};
export function png(size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels(size), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A Windows icon holding PNG images (supported since Windows Vista). */
export function ico(sizes = [16, 24, 32, 48, 64, 128, 256]) {
  const images = sizes.map(png);
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((size, index) => {
    const entry = 6 + 16 * index;
    head[entry] = size >= 256 ? 0 : size;
    head[entry + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(images[index].length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    offset += images[index].length;
  });
  return Buffer.concat([head, ...images]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(join(desktop, 'edge', 'axio.ico'), ico());
  writeFileSync(join(desktop, '..', 'workbench', 'app', 'icon.png'), png(256));
  console.log('Wrote edge/axio.ico and apps/workbench/app/icon.png');
  // The Tauri shell, when present, takes a 1024 px source for `tauri icon`.
  if (existsSync(join(desktop, 'src-tauri'))) {
    writeFileSync(join(desktop, 'src-tauri', 'app-icon.png'), png(1024));
    console.log('Wrote src-tauri/app-icon.png');
  }
}
