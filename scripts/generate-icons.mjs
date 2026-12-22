// Draws the extension icons (an arrow leaving a box) and writes them as PNG
// files to packages/extension/icons. Run after changing the design:
//   node scripts/generate-icons.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';

const SUPERSAMPLING = 4;
// The "on" icon is also the extension's icon (all manifest sizes); the "off"
// icon only appears in the toolbar (16 and 32).
const THEMES = {
  on: { color: [0x25, 0x63, 0xeb], sizes: [16, 32, 48, 128] },
  off: { color: [0x9c, 0xa3, 0xaf], sizes: [16, 32] },
};
const WHITE = [0xff, 0xff, 0xff];
const OPAQUE = 255;
const outDir = new URL('../packages/extension/icons/', import.meta.url);

// Shapes in a unit square, as signed distance functions (negative inside).
function roundedBox(x, y, cx, cy, halfWidth, halfHeight, radius) {
  const qx = Math.abs(x - cx) - halfWidth + radius;
  const qy = Math.abs(y - cy) - halfHeight + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function segment(x, y, ax, ay, bx, by) {
  const px = x - ax;
  const py = y - ay;
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * t, py - dy * t);
}

const STROKE = 0.085;
const TIP = [0.78, 0.22];

function isBackground(x, y) {
  return roundedBox(x, y, 0.5, 0.5, 0.5, 0.5, 0.2) <= 0;
}

function isForeground(x, y) {
  // Open box: a rounded outline with a gap towards the top right corner.
  const outline = Math.abs(roundedBox(x, y, 0.44, 0.56, 0.24, 0.24, 0.06)) <= STROKE / 2;
  const gap = x > 0.48 && y < 0.52;
  const arrow =
    segment(x, y, 0.44, 0.56, TIP[0], TIP[1]) <= STROKE / 2 ||
    segment(x, y, TIP[0], TIP[1], 0.56, TIP[1]) <= STROKE / 2 ||
    segment(x, y, TIP[0], TIP[1], TIP[0], 0.44) <= STROKE / 2;
  return (outline && !gap) || arrow;
}

function render(size, background) {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = SUPERSAMPLING * SUPERSAMPLING;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let covered = 0;
      let white = 0;
      for (let sy = 0; sy < SUPERSAMPLING; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLING; sx += 1) {
          const x = (column + (sx + 0.5) / SUPERSAMPLING) / size;
          const y = (row + (sy + 0.5) / SUPERSAMPLING) / size;
          if (isBackground(x, y)) {
            covered += 1;
            if (isForeground(x, y)) {
              white += 1;
            }
          }
        }
      }
      const mix = covered === 0 ? 0 : white / covered;
      const offset = (row * size + column) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[offset + channel] = Math.round(
          background[channel] * (1 - mix) + WHITE[channel] * mix,
        );
      }
      pixels[offset + 3] = Math.round((OPAQUE * covered) / samples);
    }
  }
  return pixels;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rows = [];
  for (let row = 0; row < size; row += 1) {
    rows.push(Buffer.from([0]), pixels.subarray(row * size * 4, (row + 1) * size * 4));
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

await mkdir(outDir, { recursive: true });
for (const [theme, { color, sizes }] of Object.entries(THEMES)) {
  for (const size of sizes) {
    const file = new URL(`icon-${theme}-${size}.png`, outDir);
    await writeFile(file, encodePng(size, render(size, color)));
  }
}
process.stdout.write(`Icons written to ${outDir.pathname}\n`);
