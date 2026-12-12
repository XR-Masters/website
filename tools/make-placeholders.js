// Writes the Stage 1 placeholder covers. Deterministic: the same inputs always
// produce the same bytes, so the build stays idempotent (R3).
// Stage 2 replaces every one of these with a real migrated WebP.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { repoPath } from '../src/build/collect.js';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A diagonal two-tone gradient, so a placeholder looks deliberate, not broken. */
function png(width, height, from, to) {
  const raw = Buffer.alloc(height * (1 + width * 3));
  let o = 0;
  for (let y = 0; y < height; y += 1) {
    raw[o] = 0; // filter: none
    o += 1;
    for (let x = 0; x < width; x += 1) {
      const t = (x / width) * 0.65 + (y / height) * 0.35;
      raw[o] = Math.round(from[0] + (to[0] - from[0]) * t);
      raw[o + 1] = Math.round(from[1] + (to[1] - from[1]) * t);
      raw[o + 2] = Math.round(from[2] + (to[2] - from[2]) * t);
      o += 3;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const NAVY = [0, 65, 101];
const BLUE = [0, 104, 163];
const SKY = [110, 193, 228];
const ORANGE = [254, 79, 6];

const covers = [
  ['assets/2026/12/placeholder-wayfinding.png', 1600, 900, NAVY, SKY],
  ['assets/2026/12/placeholder-agents.png', 1600, 900, NAVY, BLUE],
  ['assets/2026/12/placeholder-presentations.png', 1600, 900, BLUE, SKY],
  ['assets/2026/12/placeholder-press.png', 1600, 900, NAVY, ORANGE],
  ['assets/2026/12/placeholder-project-museum.png', 1600, 900, BLUE, NAVY],
  ['assets/2026/12/placeholder-project-factory.png', 1600, 900, SKY, BLUE],
  ['assets/2026/12/placeholder-solution-wayfinding.png', 1600, 900, NAVY, SKY],
  ['assets/2026/12/placeholder-solution-agents.png', 1600, 900, BLUE, NAVY],
  ['assets/2026/12/placeholder-hero.png', 1200, 900, NAVY, SKY]
];

let total = 0;
for (const [rel, w, h, from, to] of covers) {
  const file = repoPath(rel);
  mkdirSync(path.dirname(file), { recursive: true });
  const bytes = png(w, h, from, to);
  writeFileSync(file, bytes);
  total += bytes.length;
  console.log(`${rel} — ${w}x${h}, ${Math.round(bytes.length / 1024)} KB`);
}
console.log(`${covers.length} placeholder images, ${Math.round(total / 1024)} KB total`);
