// Uploads (12.6). Restricted by magic bytes, not by what the client claims, size
// capped, EXIF stripped, and the file name generated here — never taken from the
// client (Part 16).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dimensions } from '../../migrate/media.js';
import { writeLocalBinary, pushFile, removeLocal, deleteFile } from '../persist.js';
import { repoPath } from '../../build/collect.js';
import { DIST } from '../../build/index.js';
import { ApiError } from './items.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** What the bytes actually are. The declared content-type is never trusted. */
export function sniff(buffer) {
  const b = buffer;
  if (b.length > 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { ext: '.png', mime: 'image/png' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: '.jpg', mime: 'image/jpeg' };
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  if (b.length > 6 && b.toString('ascii', 0, 3) === 'GIF') return { ext: '.gif', mime: 'image/gif' };
  return null;
}

/**
 * Remove every APPn segment from a JPEG, which is where EXIF — including the GPS
 * coordinates of wherever the photo was taken — lives.
 */
export function stripJpegMetadata(buffer) {
  if (!(buffer[0] === 0xff && buffer[1] === 0xd8)) return buffer;
  const out = [buffer.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buffer.length) {
    if (buffer[i] !== 0xff) break;
    const marker = buffer[i + 1];
    if (marker === 0xda) { out.push(buffer.subarray(i)); return Buffer.concat(out); } // image data
    const size = buffer.readUInt16BE(i + 2);
    const isAppOrComment = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!isAppOrComment) out.push(buffer.subarray(i, i + 2 + size));
    i += 2 + size;
  }
  return Buffer.concat([...out, buffer.subarray(i)]);
}

function monthFolder(date = new Date()) {
  return `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * @param {{data: string, name?: string, alt?: string}} payload data is base64
 * @returns {Promise<{path: string, width?: number, height?: number, bytes: number, synced: boolean}>}
 */
export async function uploadMedia(payload, { env = process.env, now = new Date() } = {}) {
  if (!payload || typeof payload.data !== 'string' || payload.data === '') {
    throw new ApiError(400, 'the upload has no data');
  }
  let buffer;
  try {
    buffer = Buffer.from(payload.data, 'base64');
  } catch {
    throw new ApiError(400, 'the upload is not valid base64');
  }
  if (buffer.length === 0) throw new ApiError(400, 'the upload is empty');
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new ApiError(413, `that file is ${Math.round(buffer.length / 1024 / 1024)} MB; the limit is 10 MB`);
  }

  const kind = sniff(buffer);
  if (!kind) {
    // An SVG can carry script, so it is not an upload type at all (R6); logos are
    // added to the repository by an engineer.
    throw new ApiError(415, 'only PNG, JPEG, WebP and GIF images can be uploaded');
  }
  const clean = kind.ext === '.jpg' ? stripJpegMetadata(buffer) : buffer;
  const size = dimensions(clean) || {};

  // The name is generated: a client never chooses where a file lands.
  const base = String(payload.name || 'image')
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'image';
  const hash = createHash('sha256').update(clean).digest('hex').slice(0, 8);
  const rel = `assets/${monthFolder(now)}/${base}-${hash}${kind.ext}`;

  writeLocalBinary(rel, clean);
  // The site is served from dist/: without this copy the picture is a 404 in the
  // panel until the next build.
  mkdirSync(path.dirname(path.join(DIST, rel)), { recursive: true });
  writeFileSync(path.join(DIST, rel), clean);
  const sync = await pushFile(rel, clean, `panel: upload ${rel}`, env);
  return {
    path: `/${rel}`,
    mime: kind.mime,
    bytes: clean.length,
    ...size,
    synced: sync.synced,
    syncReason: sync.reason || null
  };
}


const VARIANT = /-(?:400|800)\.webp$|-share\.jpg$/;

function everyAsset(dir = repoPath('assets'), prefix = '/assets') {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = `${prefix}/${name}`;
    if (statSync(full).isDirectory()) out.push(...everyAsset(full, rel));
    else if (/\.(webp|png|jpe?g|gif|svg|mp4)$/i.test(name) && !VARIANT.test(name)) {
      out.push({ path: rel, bytes: statSync(full).size, file: full });
    }
  }
  return out;
}

/** Where each asset is referenced, so nothing is deleted blind (12.6). */
function references() {
  const used = new Map();
  const note = (asset, where) => {
    if (!used.has(asset)) used.set(asset, new Set());
    used.get(asset).add(where);
  };
  const scan = (text, where) => {
    for (const m of text.matchAll(/\/assets\/[A-Za-z0-9/._-]+\.(?:webp|png|jpe?g|gif|svg|mp4)/g)) {
      note(m[0].replace(VARIANT, '.webp'), where);
    }
  };
  for (const dir of ['news', 'projects', 'solutions', 'pages']) {
    const full = repoPath(`content/${dir}`);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) scan(readFileSync(path.join(full, name), 'utf8'), `content/${dir}/${name}`);
  }
  for (const name of ['site.json', 'clients.json']) {
    const file = repoPath(`data/${name}`);
    if (existsSync(file)) scan(readFileSync(file, 'utf8'), `data/${name}`);
  }
  return used;
}

/** The library: every asset, its size, its dimensions and what uses it. */
export function listMedia({ q = '', unused = false } = {}) {
  const used = references();
  let items = everyAsset().map((asset) => {
    const where = [...(used.get(asset.path) || [])];
    let size = {};
    try {
      size = dimensions(readFileSync(asset.file)) || {};
    } catch { size = {}; }
    return {
      path: asset.path,
      bytes: asset.bytes,
      width: size.width || null,
      height: size.height || null,
      usedOn: where,
      uses: where.length
    };
  });
  if (q) {
    const needle = q.toLowerCase();
    items = items.filter((i) => i.path.toLowerCase().includes(needle));
  }
  if (unused) items = items.filter((i) => i.uses === 0);
  return items.sort((a, b) => (a.path < b.path ? 1 : -1));
}

/** Deleting an asset that is still referenced is refused, never silently done. */
export async function deleteMedia(assetPath, { env = process.env } = {}) {
  if (!/^\/assets\/[A-Za-z0-9/._-]+$/.test(assetPath) || assetPath.includes('..')) {
    throw new ApiError(400, 'that is not an asset path');
  }
  const rel = assetPath.replace(/^\//, '');
  if (!existsSync(repoPath(rel))) throw new ApiError(404, `nothing at ${assetPath}`);

  const where = [...(references().get(assetPath) || [])];
  if (where.length) {
    throw new ApiError(409, `${assetPath} is still used by ${where.length} item(s)`, { usedOn: where });
  }

  const removed = [rel];
  for (const variant of [400, 800].map((w) => rel.replace(/\.webp$/, `-${w}.webp`)).concat(rel.replace(/\.webp$/, '-share.jpg'))) {
    if (variant !== rel && existsSync(repoPath(variant))) removed.push(variant);
  }
  const results = [];
  for (const file of removed) {
    removeLocal(file);
    results.push(await deleteFile(file, `panel: delete ${file}`, env));
  }
  return { deleted: removed, synced: results.every((r) => r.synced), syncReason: results.find((r) => !r.synced)?.reason || null };
}
