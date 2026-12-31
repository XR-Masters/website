// Covers are shown as 800 px cards and 390 px phone images, but the file served
// was the full 1600 px original — 219 KB to paint a thumbnail. This writes the
// 400 and 800 px variants 8.6 asks for, beside each cover, so the browser can
// choose. Dev-only, like the rest of tools/; re-runnable and idempotent.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { repoPath } from '../src/build/collect.js';

const WIDTHS = [400, 800];

/** The suffix rule the renderer relies on: cover.webp -> cover-800.webp */
function variantPath(src, width) {
  return src.replace(/\.webp$/, `-${width}.webp`);
}

function coversInContent() {
  const covers = new Set();
  for (const dir of ['news', 'projects', 'solutions', 'pages']) {
    const full = repoPath(`content/${dir}`);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) {
      const text = readFileSync(`${full}/${name}`, 'utf8');
      const m = /^cover: (.+)$/m.exec(text);
      if (m) covers.add(m[1].trim());
    }
  }
  const site = JSON.parse(readFileSync(repoPath('data/site.json'), 'utf8'));
  if (site.hero?.visual) covers.add(site.hero.visual);
  if (site.defaultCover) covers.add(site.defaultCover);
  return [...covers].filter((c) => c.endsWith('.webp'));
}

async function buildVariants({ log = () => {} } = {}) {
  let made = 0;
  let bytes = 0;
  const covers = coversInContent();
  // What exists, written down: a cover smaller than 800 px has no 800 px variant,
  // and the renderer must not promise one (the link check catches it if it does).
  const manifest = {};
  for (const cover of covers) {
    const source = [repoPath(cover.slice(1)), repoPath('public' + cover)].find(existsSync);
    if (!source) continue;
    const input = readFileSync(source);
    // The JPEG a shared link shows: link previews show no WebP (templates/shell.js).
    const share = source.replace(/\.webp$/, '-share.jpg');
    if (!existsSync(share)) {
      const out = await sharp(input).resize({ width: 1200, withoutEnlargement: true }).flatten({ background: 'white' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
      writeFileSync(share, out);
      made += 1;
      bytes += out.length;
    }
    // Width variants are for covers under assets/ only; the default cover stays as it is.
    if (source !== repoPath(cover.slice(1))) continue;
    const meta = await sharp(input).metadata();
    for (const width of WIDTHS) {
      const target = repoPath(variantPath(cover, width).replace(/^\//, ''));
      if (existsSync(target)) continue;
      // Never upscale: a 500 px cover has no 800 px version to give.
      if (meta.width && meta.width < width) continue;
      (manifest[cover] ||= []).push(width);
      const out = await sharp(input).resize({ width }).webp({ quality: 76 }).toBuffer();
      writeFileSync(target, out);
      made += 1;
      bytes += out.length;
    }
    for (const width of WIDTHS) {
      const target = repoPath(variantPath(cover, width).replace(/^\//, ''));
      if (existsSync(target) && !(manifest[cover] || []).includes(width)) (manifest[cover] ||= []).push(width);
    }
    if (manifest[cover]) manifest[cover].sort((a, b) => a - b);
    log(cover);
  }
  const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
  writeFileSync(repoPath('data/image-variants.json'), `${JSON.stringify(sorted, null, 2)}
`, 'utf8');
  return { covers: covers.length, made, bytes, manifest };
}

if (process.argv[1]?.endsWith('responsive-images.js')) {
  const { covers, made, bytes } = await buildVariants();
  console.log(`${covers} covers, ${made} variants written, ${Math.round(bytes / 1024)} KB`);
  const total = readdirSync(repoPath('assets'), { recursive: true })
    .filter((f) => String(f).endsWith('.webp')).length;
  console.log(`${total} webp files in assets`);
  void statSync;
}
