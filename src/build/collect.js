// content/ + data/ -> the index. The single input to every listing and section.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPES } from '../lib/types.js';
import { parseFrontmatter } from '../lib/frontmatter.js';
import { validateItem, validateIndex } from '../lib/validate.js';
import { itemUrl, redirectFor, assertNoChains, normaliseLegacy } from '../lib/urls.js';
import { byDateDesc } from '../lib/index-query.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function repoPath(...parts) {
  return path.join(ROOT, ...parts);
}

/**
 * Resolve a root-relative content path ("/assets/x.png") to a repo file. Anything
 * the build copies wholesale - /brand, /fonts - lives under public/, so a path
 * that is not in the repo root is looked for there before it is called missing.
 */
function assetFile(p) {
  const rel = String(p).replace(/^\//, '');
  const direct = repoPath(rel);
  return existsSync(direct) ? direct : repoPath(path.join('public', rel));
}

const exists = (p) => existsSync(assetFile(p));
const sizeOf = (p) => (existsSync(assetFile(p)) ? statSync(assetFile(p)).size : 0);

function readJson(rel) {
  const file = repoPath(rel);
  const text = readFileSync(file, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) throw new Error(`${rel}: file starts with a UTF-8 BOM (L13)`);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${rel}: ${err.message}`);
  }
}

function listFiles(dir) {
  const full = repoPath('content', dir);
  if (!existsSync(full)) return [];
  return readdirSync(full).filter((f) => f.endsWith('.md')).sort();
}

/**
 * A signature of everything collect() reads: how many files there are and when the
 * newest one changed. Cheap to compute, and it changes the moment anything does.
 */
function signature() {
  let newest = 0;
  let count = 0;
  for (const type of Object.values(TYPES)) {
    const dir = repoPath('content', type.contentDir);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      count += 1;
      const at = statSync(path.join(dir, name)).mtimeMs;
      if (at > newest) newest = at;
    }
  }
  for (const name of ['site.json', 'navigation.json', 'clients.json', 'forms.json', 'image-variants.json']) {
    const file = repoPath('data', name);
    if (!existsSync(file)) continue;
    count += 1;
    const at = statSync(file).mtimeMs;
    if (at > newest) newest = at;
  }
  return `${count}:${newest}`;
}

let cache = null;

/**
 * Read every content file, validate it, and return the index plus whatever went
 * wrong. Nothing is ever dropped silently (R11).
 *
 * The result is cached against that signature: the panel asks for it three times
 * to draw one screen, and parsing 273 files three times took two seconds.
 */
export function collect({ today } = {}) {
  const key = `${signature()}|${today || ''}`;
  if (cache && cache.key === key) return cache.value;
  const value = collectFresh({ today });
  cache = { key, value };
  return value;
}

function collectFresh({ today } = {}) {
  const errors = [];
  const warnings = [];
  const items = [];

  for (const type of Object.values(TYPES)) {
    for (const name of listFiles(type.contentDir)) {
      const rel = `content/${type.contentDir}/${name}`;
      let parsed;
      try {
        parsed = parseFrontmatter(readFileSync(repoPath(rel), 'utf8'), rel);
      } catch (err) {
        errors.push(err.message);
        continue;
      }
      const { data, body } = parsed;
      if (data.type !== type.key) {
        errors.push(`${rel} [type]: file lives in content/${type.contentDir}/ but says type ${JSON.stringify(data.type)}`);
        continue;
      }
      // The file name carries the date and the slug, so the two cannot drift.
      const expected = type.key === 'page' ? `${data.slug}.md` : `${data.date}-${data.slug}.md`;
      if (name !== expected) {
        errors.push(`${rel}: file should be named ${expected} (from its date and slug)`);
      }
      const res = validateItem({ data, body }, { where: rel, exists, sizeOf, today });
      errors.push(...res.errors);
      warnings.push(...res.warnings);
      if (res.errors.length) continue;

      items.push({
        ...data,
        type: type.key,
        url: itemUrl(type.key, data.slug),
        file: rel,
        blocks: res.blocks,
        tags: data.tags || [],
        sections: data.sections || []
      });
    }
  }

  // A dated-ahead item is scheduled, not published: it stays out of dist until the
  // day arrives, and the panel shows it as Scheduled (12.4).
  const todayIs = today || new Date().toISOString().slice(0, 10);
  const scheduled = items.filter((i) => !i.draft && i.date > todayIs);
  const published = items.filter((i) => !i.draft && i.date <= todayIs).sort(byDateDesc);
  const cross = validateIndex(published);
  errors.push(...cross.errors);
  warnings.push(...cross.warnings);

  const site = readJson('data/site.json');
  const nav = readJson('data/navigation.json');
  const forms = readJson('data/forms.json');
  const variants = existsSync(repoPath('data/image-variants.json')) ? readJson('data/image-variants.json') : {};
  const clientsFile = readJson('data/clients.json');
  const clients = (clientsFile.clients || []).filter((c) => {
    if (c.logo && !exists(c.logo)) {
      warnings.push(`data/clients.json: ${c.slug} logo not found (${c.logo}) — brand skipped`);
      return false;
    }
    return Boolean(c.logo);
  });
  const clientsBySlug = Object.fromEntries(clients.map((c) => [c.slug, c]));

  // Internal nav labels must point somewhere real; a dead nav item is a bug, not
  // a warning (10.3).
  const knownUrls = new Set([
    ...published.map((i) => i.url), '/', '/news/', '/projects/', '/solutions/',
    ...(forms.forms || []).map((f) => `/${f.slug}/`)
  ]);
  for (const entry of nav.primary || []) {
    if (/^https?:/.test(entry.href)) continue;
    if (!knownUrls.has(entry.href)) {
      warnings.push(`data/navigation.json: "${entry.label}" points at ${entry.href}, which no page produces yet`);
    }
  }

  const redirects = buildRedirects(published, errors);

  return {
    index: published,
    drafts: items.filter((i) => i.draft),
    scheduled,
    site,
    nav,
    forms,
    variants,
    formsEndpoint: process.env.FORMS_ENDPOINT || '',
    // With only an access key there is no third-party address to put in the
    // action, so the form posts to its own page and the server forwards it -
    // which is also the only way the server gets to validate it again (R2).
    formsConnected: Boolean(process.env.FORMS_ENDPOINT || process.env.FORMS_ACCESS_KEY),
    clients,
    clientsBySlug,
    redirects,
    errors,
    warnings
  };
}

/** redirects.json is generated from legacyUrl; 301 only, one hop, no chains (7.2). */
export function buildRedirects(index, errors = []) {
  const redirects = [];
  const live = new Set(index.map((i) => i.url));
  for (const item of index) {
    if (!item.legacyUrl) continue;
    const r = redirectFor(item.legacyUrl, item.type, item.slug);
    if (!r) continue;
    // The homepage is generated; whatever WordPress served at "/" never redirects
    // away from it.
    if (r.from === '/') continue;
    if (live.has(r.from)) {
      errors.push(`${item.file} [legacyUrl]: ${r.from} is also a page on the new site`);
      continue;
    }
    redirects.push(r);
  }
  // Whole-pattern redirects from Appendix C that are not tied to one item.
  for (const [from, to] of [['/our-solutions-2-2/', '/solutions/'], ['/_news/', '/news/']]) {
    if (!live.has(normaliseLegacy(from))) redirects.push({ from: normaliseLegacy(from), to, status: 301 });
  }
  // Addresses the migration retired: brand pages and WordPress test records (7.2).
  if (existsSync(repoPath('data/legacy-redirects.json'))) {
    const extra = JSON.parse(readFileSync(repoPath('data/legacy-redirects.json'), 'utf8')).redirects || [];
    for (const r of extra) {
      // An old page that sat at the address the build now generates needs no
      // redirect at all: the address already answers.
      if (r.from === r.to || live.has(r.from)) continue;
      if (!redirects.some((x) => x.from === r.from)) redirects.push(r);
    }
  }
  redirects.sort((a, b) => (a.from < b.from ? -1 : 1));
  try {
    assertNoChains(redirects);
  } catch (err) {
    errors.push(err.message);
  }
  return redirects;
}
