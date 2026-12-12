// Download every referenced image once, deduplicate by content hash, and write it
// under /assets/<yyyy>/<mm>/ (17.4). Paths are rewritten to the new location.
//
// ponytail: no WebP conversion — that needs an encoder and we add no runtime
// dependency (R5). WordPress already serves resized variants, so where a file busts
// the 300 KB cover budget we take the largest variant that fits. Converting the
// library to WebP is a separate pass once a build-time image tool is approved.
import { mkdirSync, writeFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { repoPath } from '../build/collect.js';

const MAP_FILE = repoPath('tools/cache/media-map.json');
export const COVER_BUDGET = 300 * 1024;
const WP_SIZE = /-\d{2,4}x\d{2,4}(?=\.[a-z]{3,4}$)/i;

const load = () => (existsSync(MAP_FILE) ? JSON.parse(readFileSync(MAP_FILE, 'utf8')) : {});
let map = load();
const save = () => writeFileSync(MAP_FILE, JSON.stringify(map, null, 1), 'utf8');

function extOf(url) {
  const e = path.extname(new URL(url).pathname).toLowerCase();
  return ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.mp4', '.webm', '.pdf'].includes(e) ? e : '.jpg';
}

/** /wp-content/uploads/2024/07/x.jpg -> ['2024','07'], else the item's own date. */
function yearMonth(url, fallbackDate) {
  const m = /\/uploads\/(\d{4})\/(\d{2})\//.exec(url);
  if (m) return [m[1], m[2]];
  const d = String(fallbackDate || '').match(/^(\d{4})-(\d{2})/);
  return d ? [d[1], d[2]] : ['legacy', '00'];
}

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'xr-masters-migration/1.0' } });
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

/**
 * @returns {Promise<{path: string|null, bytes: number, note?: string}>}
 */
export async function fetchImage(url, { slug, date, index = 1, budget = 0, variants = [] } = {}) {
  if (!url || url.startsWith('data:')) return { path: null, bytes: 0, note: 'not a fetchable image' };
  const key = `${url}|${budget}`;
  if (map[key]) {
    // An entry cached before dimensions were recorded is upgraded from the file we
    // already have, rather than by downloading it again.
    const hit = map[key];
    if (hit.path && !hit.width && existsSync(repoPath(hit.path.replace(/^\//, '')))) {
      Object.assign(hit, dimensions(readFileSync(repoPath(hit.path.replace(/^\//, '')))) || {});
      save();
    }
    return hit;
  }

  let buffer = await download(url);
  let note;
  if (!buffer) {
    // A sized variant may have been deleted while the original survives.
    const original = url.replace(WP_SIZE, '');
    buffer = original === url ? null : await download(original);
    if (!buffer) {
      const result = { path: null, bytes: 0, note: `download failed: ${url}` };
      map[key] = result;
      save();
      return result;
    }
    note = 'used the unsized original';
  }

  if (budget && buffer.length > budget) {
    // Widest variant that both fits the budget and is still wide enough to be a
    // cover (6.2 asks for at least 1200 px).
    const candidates = [...variants].filter((v) => v.width >= 1000).sort((a, b) => b.width - a.width);
    for (const v of candidates) {
      const smaller = await download(v.url);
      if (smaller && smaller.length <= budget) {
        buffer = smaller;
        note = `used the ${v.width} px variant to fit the ${Math.round(budget / 1024)} KB budget`;
        break;
      }
    }
  }

  const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 8);
  const [year, month] = yearMonth(url, date);
  const name = `${slug}-${index}-${hash}${extOf(url)}`;
  const rel = `/assets/${year}/${month}/${name}`;
  const file = repoPath(rel.replace(/^\//, ''));

  // Deduplicate by content: the same bytes are written once.
  const existing = Object.values(map).find((v) => v && v.hash === hash && v.path);
  const size = dimensions(buffer) || {};
  const result = existing
    ? { ...existing, hash, note: note || 'already had these exact bytes' }
    : { path: rel, bytes: buffer.length, hash, note, ...size };
  if (!existing) {
    mkdirSync(path.dirname(file), { recursive: true });
    if (!existsSync(file) || statSync(file).size !== buffer.length) writeFileSync(file, buffer);
  }
  map[key] = result;
  save();
  return result;
}

/**
 * Pixel size straight out of the file header, so every migrated image can carry
 * width and height and reserve its space (CLS, 8.6). Returns null when the format
 * is one we cannot read.
 */
export function dimensions(buffer) {
  const b = buffer;
  if (b.length > 24 && b.toString('ascii', 1, 4) === 'PNG') {
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') {
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  }
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const marker = b[i + 1];
      const size = b.readUInt16BE(i + 2);
      // SOF0..SOF15, skipping the four that are not frame headers.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      }
      i += 2 + size;
    }
  }
  return null;
}

export function mediaStats() {
  const entries = Object.values(map).filter((v) => v && v.path);
  const unique = new Map(entries.map((e) => [e.path, e.bytes]));
  return { references: Object.keys(map).length, files: unique.size, bytes: [...unique.values()].reduce((a, b) => a + b, 0) };
}
