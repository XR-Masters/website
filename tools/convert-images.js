// Convert the migrated library to WebP (17.4, 8.6): quality 82, at most 1600 px
// wide, EXIF dropped by the encoder. Re-runnable and idempotent — a file already
// converted is left alone.
//
// sharp is a dev dependency: it runs here and in the migration, never in the
// server (R5 forbids a new *runtime* dependency; the site still ships with none).
import { readFileSync, writeFileSync, statSync, existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { repoPath } from '../src/build/collect.js';

const COVER_BUDGET = 300 * 1024;
const MAX_WIDTH = 1600;
const MIN_WIDTH = 1200; // 6.2 asks a cover to be at least this wide

function contentFiles() {
  const out = [];
  for (const dir of ['news', 'projects', 'solutions', 'pages']) {
    const full = repoPath(`content/${dir}`);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) out.push(`content/${dir}/${name}`);
  }
  return out;
}

/** Every image path any content file mentions, with the files that mention it. */
function referencedImages() {
  const refs = new Map();
  for (const rel of contentFiles()) {
    const text = readFileSync(repoPath(rel), 'utf8');
    for (const m of text.matchAll(/\/assets\/[A-Za-z0-9/._-]+\.(?:png|jpe?g|gif)/g)) {
      if (!refs.has(m[0])) refs.set(m[0], new Set());
      refs.get(m[0]).add(rel);
    }
  }
  return refs;
}

async function convert(assetPath, { isCover }) {
  const source = repoPath(assetPath.replace(/^\//, ''));
  const target = assetPath.replace(/\.(png|jpe?g|gif)$/i, '.webp');
  const targetFile = repoPath(target.replace(/^\//, ''));
  // The converted file is checked first on purpose. Running the migration again
  // writes the original .jpg names back into the content, but this tool deleted
  // those originals the first time round - looking at the source first would
  // leave every one of those references pointing at a file that is not there.
  if (existsSync(targetFile)) return { target, bytes: statSync(targetFile).size, skipped: true };
  if (!existsSync(source)) return null;

  const image = sharp(source, { animated: assetPath.endsWith('.gif') });
  const meta = await image.metadata();
  const width = Math.min(meta.width || MAX_WIDTH, MAX_WIDTH);

  let quality = 82;
  let output = await image.resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer();
  // A cover is above the fold, so it has a budget to meet (15.1). Quality first,
  // then width, and never below the 1200 px a cover is supposed to be.
  if (isCover) {
    let tryWidth = width;
    while (output.length > COVER_BUDGET && quality > 60) {
      quality -= 8;
      output = await sharp(source).resize({ width: tryWidth, withoutEnlargement: true }).webp({ quality }).toBuffer();
    }
    while (output.length > COVER_BUDGET && tryWidth > MIN_WIDTH) {
      tryWidth = Math.max(MIN_WIDTH, Math.round(tryWidth * 0.8));
      output = await sharp(source).resize({ width: tryWidth, withoutEnlargement: true }).webp({ quality }).toBuffer();
    }
  }
  writeFileSync(targetFile, output);
  return { target, bytes: output.length, before: statSync(source).size, quality, width };
}

const refs = referencedImages();
const covers = new Set();
for (const rel of contentFiles()) {
  const m = /^cover: (.+)$/m.exec(readFileSync(repoPath(rel), 'utf8'));
  if (m) covers.add(m[1].trim());
}

let converted = 0;
let saved = 0;
let stillOver = 0;
const rewrites = new Map();

for (const [assetPath, files] of refs) {
  const result = await convert(assetPath, { isCover: covers.has(assetPath) });
  if (!result) continue;
  rewrites.set(assetPath, result.target);
  if (!result.skipped) {
    converted += 1;
    saved += (result.before || 0) - result.bytes;
    if (covers.has(assetPath) && result.bytes > COVER_BUDGET) {
      stillOver += 1;
      console.log(`still over budget: ${result.target} at ${Math.round(result.bytes / 1024)} KB`);
    }
  }
  void files;
}

// Point the content at the WebP files and drop the originals.
let touched = 0;
for (const rel of contentFiles()) {
  const file = repoPath(rel);
  const before = readFileSync(file, 'utf8');
  let after = before;
  for (const [from, to] of rewrites) after = after.split(from).join(to);
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    touched += 1;
  }
}
for (const from of rewrites.keys()) {
  const old = repoPath(from.replace(/^\//, ''));
  if (existsSync(old)) rmSync(old);
}

// clients.json points at logos too.
const clientsFile = repoPath('data/clients.json');
const clientsBefore = readFileSync(clientsFile, 'utf8');
let clientsAfter = clientsBefore;
for (const [from, to] of rewrites) clientsAfter = clientsAfter.split(from).join(to);
if (clientsAfter !== clientsBefore) writeFileSync(clientsFile, clientsAfter, 'utf8');

console.log(`${converted} images converted, ${rewrites.size} references rewritten in ${touched} files`);
console.log(`saved ${(saved / 1024 / 1024).toFixed(1)} MB; ${stillOver} cover(s) still over the 300 KB budget`);
