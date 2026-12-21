// The authoritative list of what has to be migrated, assembled from the live site
// itself: the REST API where it is exposed, and our own crawl of the archives where
// it is not. Never the WordPress sitemap (17.1). Cached on disk, re-runnable offline.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { repoPath } from '../build/collect.js';
import { ORIGIN, cached, cacheFile } from './crawl.js';

const CACHE = repoPath('tools/cache');
const FILE = path.join(CACHE, 'inventory.json');

/** Post types the REST API exposes, mapped to our types. */
const REST_TYPES = [
  { rest: 'posts', type: 'news' },
  { rest: 'pages', type: 'page' },
  { rest: 'solution', type: 'solutions' }
];

/** Archives we have to read as HTML because REST does not expose them. */
const ARCHIVES = [
  { base: '/xperiences/', type: 'projects' },
  { base: '/elementor_reflogo/', type: 'clientLogo' }
];

async function getJson(url) {
  // The whole URL, hashed: two REST URLs that differ only in their path must not
  // share a cache file.
  const file = path.join(CACHE, 'rest', `${createHash('sha1').update(url).digest('hex').slice(0, 16)}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const res = await fetch(url, { headers: { 'user-agent': 'xr-masters-migration/1.0' } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const data = await res.json();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data), 'utf8');
  return data;
}

async function getHtml(url) {
  const file = cacheFile(url);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const res = await fetch(url, { headers: { 'user-agent': 'xr-masters-migration/1.0' } });
  if (!res.ok) return null;
  const html = await res.text();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, html, 'utf8');
  return html;
}

async function restItems(rest, type, log) {
  const out = [];
  for (let page = 1; page <= 20; page += 1) {
    let batch;
    try {
      batch = await getJson(`${ORIGIN}/wp-json/wp/v2/${rest}?per_page=100&page=${page}&_embed=wp:featuredmedia`);
    } catch {
      break;
    }
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const p of batch) {
      out.push({
        type,
        wpId: p.id,
        slug: p.slug,
        title: decodeEntities(p.title?.rendered || ''),
        date: String(p.date || '').slice(0, 10),
        modified: String(p.modified || '').slice(0, 10),
        legacyUrl: new URL(p.link).pathname,
        excerpt: stripTags(p.excerpt?.rendered || ''),
        contentHtml: p.content?.rendered || '',
        cover: p._embedded?.['wp:featuredmedia']?.[0]?.source_url || null,
        coverAlt: p._embedded?.['wp:featuredmedia']?.[0]?.alt_text || '',
        // The resized variants WordPress actually generated. Guessing their file
        // names does not work: the suffix carries the real pixel size.
        coverSizes: Object.values(p._embedded?.['wp:featuredmedia']?.[0]?.media_details?.sizes || {})
          .map((s) => ({ width: s.width, url: s.source_url })),
        status: p.status
      });
    }
    log(`${rest}: ${out.length}`);
    if (batch.length < 100) break;
  }
  return out;
}

/**
 * The archive card's own picture, per item path. The item page's og:image is no
 * use for this: for 38 of 52 projects WordPress filled it with the site's default
 * picture, so every one of those cards came out as the same dark XR logo. The
 * card loads lazily, so the real addresses are in data-lazy-srcset, not src.
 * @returns {Map<string, string>} item path (e.g. /xperiences/x/) -> largest image URL
 */
export function cardCovers(html, base) {
  const out = new Map();
  const origin = ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const card = new RegExp(`<a href="${origin}(${base}[a-z0-9-]+/)">\\s*<picture>([\\s\\S]*?)</picture>`, 'gi');
  for (const [, item, picture] of html.matchAll(card)) {
    if (out.has(item)) continue;
    const img = picture.slice(picture.indexOf('<img'));
    const set = img.match(/\s(?:data-lazy-srcset|srcset)="([^"]+)"/)?.[1] || '';
    const best = set.split(',').map((c) => c.trim().split(/\s+/))
      .map(([url, w]) => ({ url, w: parseInt(w, 10) || 0 }))
      .filter((c) => c.url && !c.url.startsWith('data:'))
      .sort((a, b) => b.w - a.w)[0]?.url ||
      img.match(/\s(?:data-lazy-src|src)="((?!data:)[^"]+)"/)?.[1];
    if (best) out.set(item, best);
  }
  return out;
}

async function archiveItems(base, type, log) {
  const urls = new Set();
  const covers = new Map();
  for (let page = 1; page <= 20; page += 1) {
    const url = page === 1 ? `${ORIGIN}${base}` : `${ORIGIN}${base}page/${page}/`;
    const html = await getHtml(url);
    if (!html) break;
    const before = urls.size;
    const re = new RegExp(`href="${ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(${base}[a-z0-9-]+/)"`, 'gi');
    for (const m of html.matchAll(re)) urls.add(m[1]);
    for (const [item, url] of cardCovers(html, base)) if (!covers.has(item)) covers.set(item, url);
    if (urls.size === before) break;
  }
  const items = [];
  for (const legacyUrl of [...urls].sort()) {
    const html = cached(`${ORIGIN}${legacyUrl}`) || await getHtml(`${ORIGIN}${legacyUrl}`);
    if (!html) continue;
    items.push({
      type,
      slug: legacyUrl.replace(base, '').replace(/\/$/, ''),
      title: pageTitle(html),
      date: pageDate(html),
      legacyUrl,
      contentHtml: html,
      fromHtml: true,
      cover: covers.get(legacyUrl) || ogImage(html),
      coverAlt: '',
      excerpt: metaDescription(html)
    });
  }
  log(`${base}: ${items.length}`);
  return items;
}

export function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}

export function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—' };
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (named[n] !== undefined ? named[n] : m));
}

const meta = (html, prop, attr = 'property') =>
  (new RegExp(`<meta[^>]+${attr}=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html) ||
   new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*${attr}=["']${prop}["']`, 'i').exec(html) || [])[1] || null;

export const ogImage = (html) => meta(html, 'og:image');
export const metaDescription = (html) => meta(html, 'description', 'name') || '';
export const pageTitle = (html) =>
  decodeEntities((meta(html, 'og:title') || (/<title>([^<]*)<\/title>/i.exec(html) || [])[1] || '')
    .replace(/\s*[|·-]\s*XR Masters.*$/i, '').trim());
export const pageDate = (html) =>
  (meta(html, 'article:published_time') || (/"datePublished"\s*:\s*"([^"]+)"/.exec(html) || [])[1] || '').slice(0, 10) || null;

/** @returns {Promise<{items: object[], counts: object}>} */
export async function buildInventory({ log = () => {} } = {}) {
  if (existsSync(FILE)) return JSON.parse(readFileSync(FILE, 'utf8'));
  const items = [];
  for (const { rest, type } of REST_TYPES) items.push(...await restItems(rest, type, log));
  for (const { base, type } of ARCHIVES) items.push(...await archiveItems(base, type, log));
  const counts = {};
  for (const i of items) counts[i.type] = (counts[i.type] || 0) + 1;
  const inventory = { items, counts, origin: ORIGIN };
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(FILE, JSON.stringify(inventory), 'utf8');
  return inventory;
}

if (process.argv[1]?.endsWith(path.join('migrate', 'inventory.js'))) {
  const { items, counts } = await buildInventory({ log: (l) => process.stdout.write(`${l}\r`) });
  console.log('\n', counts, `total ${items.length}`);
}
