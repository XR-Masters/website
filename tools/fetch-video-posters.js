// Every video block renders a poster (no JS: a still that links to the player),
// but the migration never filled one in, so 62 articles showed a play button on
// nothing. This fetches the YouTube still once, as WebP in our own assets, and
// writes the path into the block. The site asks Google for nothing at runtime.
//
// Re-runnable: a block that already has a poster, or a file already written, is
// left alone.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { repoPath } from '../src/build/collect.js';

const DIR = 'assets/video-posters';
// Best first. maxres is the clean 16:9 frame; the other two are 4:3 with black
// bars, so they get cropped back to the frame.
const SIZES = ['maxresdefault', 'sddefault', 'hqdefault'];

function contentFiles() {
  const out = [];
  for (const dir of ['news', 'projects', 'solutions', 'pages']) {
    const full = repoPath(`content/${dir}`);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) out.push(`content/${dir}/${name}`);
  }
  return out;
}

/** Walk every block, columns included, and hand back the video ones. */
function videoBlocks(blocks, out = []) {
  for (const b of blocks || []) {
    if (b?.type === 'video') out.push(b);
    if (b?.type === 'columns') for (const col of b.props?.columns || []) videoBlocks(col, out);
  }
  return out;
}

async function fetchPoster(id) {
  const target = `/${DIR}/${id}.webp`;
  const file = repoPath(`${DIR}/${id}.webp`);
  if (existsSync(file)) return { target, skipped: true };

  for (const size of SIZES) {
    const res = await fetch(`https://i.ytimg.com/vi/${id}/${size}.jpg`);
    // A missing size answers 404; a deleted video answers a 120x90 grey tile,
    // which is why the dimensions are checked rather than just the status.
    if (!res.ok) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    let image = sharp(buf);
    const meta = await image.metadata();
    if (!meta.width || meta.width < 300) continue;

    // 4:3 still of a 16:9 video: letterboxed. Take the frame out of the middle.
    if (meta.height / meta.width > 0.7) {
      const height = Math.round((meta.width * 9) / 16);
      image = image.extract({
        left: 0, width: meta.width,
        top: Math.round((meta.height - height) / 2), height
      });
    }

    mkdirSync(path.dirname(file), { recursive: true });
    const out = await image.webp({ quality: 82 }).toBuffer();
    writeFileSync(file, out);
    return { target, bytes: out.length, size };
  }
  return null;
}

const written = [];
const missing = [];

for (const rel of contentFiles()) {
  const text = readFileSync(repoPath(rel), 'utf8');
  const end = text.indexOf('\n---\n', 3);
  if (end === -1) continue;
  const head = text.slice(0, end + 5);
  const body = text.slice(end + 5);

  let doc;
  try { doc = JSON.parse(body); } catch { continue; }

  let changed = false;
  for (const block of videoBlocks(doc.blocks)) {
    const p = block.props || {};
    if (p.poster || p.provider !== 'youtube') continue;
    const got = await fetchPoster(p.id);
    if (!got) { missing.push(`${rel} (${p.id})`); continue; }
    p.poster = got.target;
    changed = true;
    if (!got.skipped) written.push(`${got.target} ${(got.bytes / 1024).toFixed(0)} KB (${got.size})`);
  }

  if (changed) writeFileSync(repoPath(rel), head + JSON.stringify(doc) + '\n', 'utf8');
}

console.log(`${written.length} poster(s) written:`);
for (const line of written) console.log(`  ${line}`);
if (missing.length) {
  console.log(`\n${missing.length} video(s) with no usable still — the video is probably gone from YouTube:`);
  for (const line of missing) console.log(`  ${line}`);
}
