// Content validation (6.4). Pure: the caller injects `exists` and `sizeOf` so the
// panel and the build can run exactly the same rules.
import { isType, getType, SECTIONS, LISTED_TYPES } from './types.js';
import { isValidSlug } from './urls.js';
import { isDateString } from './frontmatter.js';
import { hasMarkup } from './richtext.js';
import { parseBlockDocument, validateBlocks } from './blocks.js';

export const COVER_MAX_BYTES = 300 * 1024;
const SERVICES_PLACEHOLDER = []; // 6.3: controlled list, pending Ege (Part 23 Q10)

const COMMON = ['title', 'slug', 'type', 'date', 'updated', 'published', 'teaser',
  'description', 'cover', 'coverAlt', 'draft', 'noindex', 'legacyUrl', 'author', 'lang'];
// The site is English; an item written in Turkish says so (the accessibility list in the master prompt).
const LANGS = ['en', 'tr'];
const PER_TYPE = {
  news: ['tags', 'sections', 'source', 'sourceUrl'],
  projects: ['client', 'clientLogo', 'year', 'services', 'relatedSolutions', 'results', 'tags'],
  solutions: ['summary', 'icon', 'heroImage', 'order', 'ctaLabel', 'ctaHref', 'tags'],
  page: ['layout', 'navLabel']
};
const LAYOUTS = ['default', 'wide', 'legal'];

/** Addresses the build generates itself; no page may claim one. */
export const RESERVED_PAGE_SLUGS = new Set([
  ...LISTED_TYPES, 'assets', 'admin', 'api', '404', 'sitemap', 'robots', 'feed',
  'contact-us', 'newsletter', 'become-a-tester'
]);

/**
 * @param {{data: object, body: string}} file
 * @param {{where: string, exists?: (p: string) => boolean, sizeOf?: (p: string) => number, today?: string}} opts
 * @returns {{errors: string[], warnings: string[], blocks: array}}
 */
export function validateItem(file, opts = {}) {
  const { data, body } = file;
  const where = opts.where || 'item';
  const exists = opts.exists || (() => true);
  const sizeOf = opts.sizeOf || (() => 0);
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const errors = [];
  const warnings = [];
  const err = (field, msg) => errors.push(`${where} [${field}]: ${msg}`);

  if (!isType(data.type)) {
    err('type', `must be one of news, projects, solutions, page (got ${JSON.stringify(data.type)})`);
    return { errors, warnings, blocks: [] };
  }
  const type = getType(data.type);
  const allowed = new Set([...COMMON, ...PER_TYPE[type.key]]);
  for (const key of Object.keys(data)) {
    if (!allowed.has(key)) warnings.push(`${where} [${key}]: unknown field for type ${type.key} — ignored`);
  }

  if (typeof data.title !== 'string' || data.title.trim() === '') err('title', 'is required');
  else if (data.title.length > 120) err('title', `is ${data.title.length} chars, the limit is 120`);

  if (!isValidSlug(data.slug)) err('slug', 'must be lowercase words joined by single hyphens, max 96 chars');

  if (!isDateString(data.date)) err('date', 'must be a real YYYY-MM-DD date');
  else if (data.date > today) {
    // Not a fault: a future date is how something is scheduled (12.4).
    warnings.push(`${where} [date]: ${data.date} is in the future — scheduled, not published`);
  }
  if (data.updated !== undefined && !isDateString(data.updated)) err('updated', 'must be YYYY-MM-DD');
  if (data.lang !== undefined && !LANGS.includes(data.lang)) err('lang', `must be one of ${LANGS.join(', ')}`);
  if (data.published !== undefined && typeof data.published !== 'string') err('published', 'must be a datetime string');

  // A draft is work in progress: what it still lacks is reported, not fatal. It
  // never reaches dist either way.
  const todo = data.draft
    ? (field, msg) => warnings.push(`${where} [${field}]: ${msg} (draft)`)
    : err;

  if (type.listed) {
    if (typeof data.teaser !== 'string' || data.teaser.trim() === '') todo('teaser', 'is required for listed types');
    else if (data.teaser.length < 40 || data.teaser.length > 200) {
      err('teaser', `is ${data.teaser.length} chars, must be 40–200`);
    }
  }
  for (const field of ['teaser', 'description']) {
    if (data[field] && hasMarkup(data[field])) err(field, 'must be plain text, no markup');
  }
  if (data.description && data.description.length > 160) {
    warnings.push(`${where} [description]: ${data.description.length} chars, Google truncates past 160`);
  }

  if (type.listed && !data.cover) todo('cover', 'is required for listed types');
  if (data.cover) {
    if (!String(data.cover).startsWith('/')) err('cover', 'must be a root-relative path (R14)');
    else if (!exists(data.cover)) err('cover', `file not found: ${data.cover}`);
    else {
      // Over budget is reported, never fatal: the migrated library is still the
      // JPEG/PNG WordPress served, and re-encoding it needs an image tool nobody
      // has approved yet (R5). Tracked in the migration report.
      const bytes = sizeOf(data.cover);
      if (bytes > COVER_MAX_BYTES) {
        warnings.push(`${where} [cover]: ${Math.round(bytes / 1024)} KB, over the 300 KB budget — needs re-encoding`);
      }
    }
    // The field must be present; an empty value is the deliberate "this image is
    // decorative" of WCAG, and the panel still blocks a human publish without it
    // (12.4). Migrated covers that WordPress never gave alt text to land here and
    // are listed in the migration report.
    if (data.coverAlt === undefined || data.coverAlt === null) err('coverAlt', 'is required when cover is set');
    else if (String(data.coverAlt).trim() !== '' &&
      String(data.coverAlt).trim().toLowerCase() === String(data.title).trim().toLowerCase()) {
      err('coverAlt', 'repeats the title; describe the image instead');
    }
  }

  for (const [field, kind] of [['draft', 'boolean'], ['noindex', 'boolean']]) {
    if (data[field] !== undefined && typeof data[field] !== kind) err(field, `must be ${kind}`);
  }
  if (data.legacyUrl !== undefined && typeof data.legacyUrl !== 'string') err('legacyUrl', 'must be a string');

  for (const field of ['tags', 'results', 'services', 'relatedSolutions', 'sections']) {
    if (data[field] !== undefined && !Array.isArray(data[field])) err(field, 'must be a list');
  }
  for (const tag of data.tags || []) {
    if (!isValidSlug(tag)) err('tags', `"${tag}" is not a lowercase slug`);
  }
  for (const section of data.sections || []) {
    if (!SECTIONS.includes(section)) err('sections', `"${section}" is not one of ${SECTIONS.join(', ')}`);
  }

  if (type.key === 'projects') {
    // The brand name is Ege's to give; the live pages do not carry it as data.
    if (!data.client) warnings.push(`${where} [client]: no client name yet`);
    if (data.year !== undefined) {
      const y = Number(data.year);
      if (!Number.isInteger(y) || y < 2014 || y > Number(today.slice(0, 4))) {
        err('year', `must be between 2014 and ${today.slice(0, 4)}`);
      }
    }
    if (data.clientLogo && !exists(data.clientLogo)) err('clientLogo', `file not found: ${data.clientLogo}`);
    if (SERVICES_PLACEHOLDER.length) {
      for (const s of data.services || []) {
        if (!SERVICES_PLACEHOLDER.includes(s)) err('services', `"${s}" is not in the controlled list`);
      }
    }
  }

  if (type.key === 'solutions') {
    if (!data.summary) err('summary', 'is required for a solution');
    if (data.order == null || data.order === '' || !Number.isInteger(Number(data.order))) err('order', 'is required and must be a whole number');
    for (const field of ['icon', 'heroImage']) {
      if (data[field] && !exists(data[field])) err(field, `file not found: ${data[field]}`);
    }
  }

  if (type.key === 'page') {
    if (data.layout !== undefined && !LAYOUTS.includes(data.layout)) {
      err('layout', `must be one of ${LAYOUTS.join(', ')}`);
    }
    // A page at /news/ would be written over the generated listing and the listing
    // would silently vanish. One address, one page (R12).
    if (RESERVED_PAGE_SLUGS.has(data.slug)) {
      err('slug', `"${data.slug}" is the address of a generated listing; a page cannot take it`);
    }
  }

  let blocks = [];
  try {
    blocks = parseBlockDocument(body, `${where} body`);
    const res = validateBlocks(blocks, `${where} body`);
    if (type.key !== 'page' && blocks.some((b) => b.type === 'html')) errors.push(`${where}: plain HTML is for pages only`);
    errors.push(...res.errors);
    warnings.push(...res.warnings);
  } catch (e) {
    errors.push(`${where}: ${e.message}`);
  }

  return { errors, warnings, blocks };
}

/**
 * Cross-item rules: slug unique within type, `order` unique among solutions,
 * relatedSolutions resolve, and a slug is immutable once published.
 */
export function validateIndex(index) {
  const errors = [];
  const warnings = [];
  const seen = new Map();
  for (const item of index) {
    const key = `${item.type}/${item.slug}`;
    if (seen.has(key)) errors.push(`duplicate ${item.type} slug "${item.slug}" in ${item.file} and ${seen.get(key)}`);
    seen.set(key, item.file);
  }
  const orders = new Map();
  for (const s of index.filter((i) => i.type === 'solutions')) {
    if (orders.has(s.order)) errors.push(`two solutions share order ${s.order}: ${s.slug} and ${orders.get(s.order)}`);
    orders.set(s.order, s.slug);
  }
  const solutionSlugs = new Set(index.filter((i) => i.type === 'solutions').map((i) => i.slug));
  for (const p of index.filter((i) => i.type === 'projects')) {
    for (const slug of p.relatedSolutions || []) {
      if (!solutionSlugs.has(slug)) errors.push(`${p.file} [relatedSolutions]: no solution "${slug}"`);
    }
  }
  // The same slug living under two types is legal but means two pages for one
  // story (2.4.2) — always reported, never silently merged (R11).
  const bySlug = new Map();
  for (const item of index) {
    if (!bySlug.has(item.slug)) bySlug.set(item.slug, new Set());
    bySlug.get(item.slug).add(item.type);
  }
  for (const [slug, types] of bySlug) {
    if (types.size > 1) {
      warnings.push(`slug "${slug}" exists as ${[...types].join(' and ')} — needs a decision from Ege (2.4.2)`);
    }
  }
  return { errors, warnings };
}
