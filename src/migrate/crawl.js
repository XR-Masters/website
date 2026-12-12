// Fetch every page of the live site and cache the raw HTML on disk, so every later
// step is re-runnable offline (17.2). The page list comes from our own crawl, not
// from the WordPress sitemap (17.1).
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { repoPath } from '../build/collect.js';

export const ORIGIN = process.env.LEGACY_ORIGIN || 'https://www.xr-masters.com';
export const CACHE = repoPath('tools/cache/pages');
const URL_LIST = repoPath('tools/generated/live-urls.txt');

const SKIP = /\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|css|js|ico|woff2?)$/i;
const SKIP_PATH = /^\/(wp-|feed|comments|author|tag|category|page\/\d)/i;

export function cacheFile(url) {
  return path.join(CACHE, `${createHash('sha1').update(url).digest('hex').slice(0, 16)}.html`);
}

export function cached(url) {
  const f = cacheFile(url);
  return existsSync(f) ? readFileSync(f, 'utf8') : null;
}

function normalise(href, from) {
  let u;
  try {
    u = new URL(href, from);
  } catch {
    return null;
  }
  if (u.origin !== new URL(ORIGIN).origin) return null;
  if (SKIP.test(u.pathname) || SKIP_PATH.test(u.pathname)) return null;
  u.hash = '';
  u.search = '';
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.toString();
}

function links(html, from) {
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"']+)["']/gi)) {
    const u = normalise(m[1], from);
    if (u) out.add(u);
  }
  return out;
}

async function fetchPage(url, attempt = 1) {
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'xr-masters-migration/1.0' } });
    return { status: res.status, finalUrl: res.url, html: res.status === 200 ? await res.text() : '' };
  } catch (err) {
    if (attempt < 3) return fetchPage(url, attempt + 1);
    return { status: 0, finalUrl: url, html: '', error: String(err.message) };
  }
}

/** Breadth-first over the live site. Returns one record per address. */
export async function crawl({ limit = 1000, log = () => {} } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const queue = [`${ORIGIN}/`];
  const seen = new Set(queue);
  const records = [];

  while (queue.length && records.length < limit) {
    const url = queue.shift();
    const file = cacheFile(url);
    let html = existsSync(file) ? readFileSync(file, 'utf8') : null;
    let status = 200;
    if (html === null) {
      const res = await fetchPage(url);
      status = res.status;
      html = res.html;
      if (status === 200) writeFileSync(file, html, 'utf8');
    }
    records.push({ url, status, bytes: html.length });
    log(`${records.length} ${status} ${new URL(url).pathname}`);
    if (status !== 200) continue;
    for (const next of links(html, url)) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }

  const urls = records.map((r) => r.url).sort();
  mkdirSync(path.dirname(URL_LIST), { recursive: true });
  writeFileSync(URL_LIST, `${urls.join('\n')}\n`, 'utf8');
  return records;
}

if (process.argv[1]?.endsWith(path.join('migrate', 'crawl.js'))) {
  const records = await crawl({ log: (line) => process.stdout.write(`${line}\n`) });
  const bad = records.filter((r) => r.status !== 200);
  console.log(`\ncrawled ${records.length} addresses, ${bad.length} not 200`);
  for (const r of bad) console.log(`  ${r.status} ${r.url}`);
}
