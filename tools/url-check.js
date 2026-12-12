// 7.2: every address that worked before answers 200, or 301 to a 200, with one hop.
// Stage 1 runs it against the generated site and the generated redirect table;
// Stage 2 feeds it tools/generated/live-urls.txt, and Stage 4 the live domain.
import { existsSync, readFileSync } from 'node:fs';
import { existsInDist, report, isMain } from './lib/dist-pages.js';
import { repoPath } from '../src/build/collect.js';

function loadRedirects() {
  const file = repoPath('data/redirects.json');
  if (!existsSync(file)) return new Map();
  return new Map(JSON.parse(readFileSync(file, 'utf8')).redirects.map((r) => [r.from, r.to]));
}

function resolves(url) {
  const clean = url.split('#')[0].split('?')[0];
  return existsInDist(clean.endsWith('/') ? `${clean}index.html` : clean);
}

/** @param {string[]} urls addresses that must still work */
export function urlCheck(urls) {
  const redirects = loadRedirects();
  const problems = [];
  for (const raw of urls) {
    const url = raw.trim().replace(/^https?:\/\/[^/]+/, '') || '/';
    if (!url || url.startsWith('#')) continue;
    if (resolves(url)) continue;
    const to = redirects.get(url.toLowerCase());
    if (!to) { problems.push(`${url}: neither a page nor a redirect`); continue; }
    if (redirects.has(to.toLowerCase())) { problems.push(`${url}: redirects to ${to}, which also redirects (chain)`); continue; }
    if (!resolves(to)) problems.push(`${url}: redirects to ${to}, which does not exist`);
  }
  return { problems, checked: `${urls.length} addresses, ${redirects.size} redirects` };
}

export function loadLiveUrls() {
  const file = repoPath('tools/generated/live-urls.txt');
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
}

if (isMain(import.meta.url)) {
  const live = loadLiveUrls();
  if (!live) {
    console.log('url-check: skipped — tools/generated/live-urls.txt is not in the repository yet (Stage 2)');
    process.exit(0);
  }
  const { problems, checked } = urlCheck(live);
  process.exit(report('url-check', problems, { checked }));
}
