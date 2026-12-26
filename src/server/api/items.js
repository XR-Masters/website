// The content API (12.9). Every route that identifies an item takes both the type
// and the slug (L5): a type-less lookup does not exist in this file.
import { collect } from '../../build/collect.js';
import { build } from '../../build/index.js';
import { parseFrontmatter, stringifyFrontmatter } from '../../lib/frontmatter.js';
import { validateItem } from '../../lib/validate.js';
import { parseBlockDocument, renderBlocks } from '../../lib/blocks.js';
import { isType, TYPE_KEYS } from '../../lib/types.js';
import { isValidSlug, itemUrl } from '../../lib/urls.js';
import { contentPath, readLocal, writeLocal, removeLocal, revisionOf, pushFile, deleteFile, serial } from '../persist.js';

export class ApiError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function requireIdentity(type, slug) {
  if (!isType(type)) throw new ApiError(400, `unknown type "${type}"`, { types: TYPE_KEYS });
  if (!isValidSlug(slug)) throw new ApiError(400, `"${slug}" is not a valid slug`);
}

/** Find a file by (type, slug) — never by slug alone (L5). */
function findFile(type, slug) {
  requireIdentity(type, slug);
  const { index, drafts, scheduled = [] } = collect();
  const all = [...index, ...drafts, ...scheduled];
  return all.find((i) => i.type === type && i.slug === slug) || null;
}

export function listItems({ type, q = '', status = '' } = {}) {
  const { index, drafts, scheduled = [], variants = {} } = collect();
  let items = [...index, ...drafts, ...scheduled];
  if (type) {
    if (!isType(type)) throw new ApiError(400, `unknown type "${type}"`);
    items = items.filter((i) => i.type === type);
  }
  const today = new Date().toISOString().slice(0, 10);
  const stateOf = (i) => (i.draft ? 'draft' : i.date > today ? 'scheduled' : 'published');
  if (status) items = items.filter((i) => stateOf(i) === status);
  if (q) {
    const needle = q.toLowerCase();
    items = items.filter((i) => `${i.title} ${i.teaser || ''}`.toLowerCase().includes(needle));
  }
  const listed = items.map((i) => ({
    type: i.type,
    slug: i.slug,
    title: i.title,
    date: i.date,
    updated: i.updated || null,
    teaser: i.teaser || '',
    cover: i.cover || null,
    // The 400 px variant tools/responsive-images.js wrote, when it exists: a list
    // row needs a thumbnail, not the 1600 px cover (8.6). Same naming as image().
    thumb: variants[i.cover]?.includes(400) ? i.cover.replace(/\.webp$/, '-400.webp') : i.cover || null,
    draft: Boolean(i.draft),
    state: stateOf(i),
    order: i.order ?? null,
    client: i.client || null,
    url: i.url,
    file: i.file
  }));
  // Solutions are shown in the order they appear on the site, not by date — that
  // order is the thing the panel lets you change (12.1).
  if (type === 'solutions') {
    return listed.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.title < b.title ? -1 : 1));
  }
  return listed;
}

export function getItem(type, slug) {
  const found = findFile(type, slug);
  if (!found) throw new ApiError(404, `no ${type} with slug "${slug}"`);
  const text = readLocal(found.file);
  if (text === null) throw new ApiError(404, `${found.file} is gone from disk`);
  const { data, body } = parseFrontmatter(text, found.file);
  const result = { item: { ...data, type, slug }, body, rev: revisionOf(text), file: found.file };
  // A page is edited as HTML: the code the site shows for it now.
  if (type === 'page') result.html = renderBlocks(parseBlockDocument(body), { clients: collect().clientsBySlug }).html;
  return result;
}

/**
 * Create or update. The body carries type, slug, originalType, originalSlug and
 * baseRev; a stale baseRev returns 409 with the current content (L12).
 */
// One save or delete at a time: "is this new?" and the renumbering must not interleave.
const writes = { tail: Promise.resolve() };

export const saveItem = serial(async (payload, { env = process.env, rebuild = true } = {}) => {
  const { type, slug, data = {}, body = '{"blocks":[]}', originalType, originalSlug, baseRev } = payload || {};
  requireIdentity(type, slug);

  const front = { ...data, type, slug };
  const existing = originalSlug ? findFile(originalType || type, originalSlug) : findFile(type, slug);

  if (existing) {
    const current = readLocal(existing.file);
    const currentRev = revisionOf(current);
    if (baseRev && baseRev !== currentRev) {
      throw new ApiError(409, 'this item changed while you were editing it', {
        rev: currentRev,
        current: current === null ? null : parseFrontmatter(current, existing.file)
      });
    }
  } else if (findFile(type, slug)) {
    throw new ApiError(409, `a ${type} with slug "${slug}" already exists`);
  }

  // A new solution goes to the top; every other one slides down one place.
  const isNewSolution = type === 'solutions' && !existing;
  if (isNewSolution) front.order = 1;
  // The order is set by the list's arrows, so an edit keeps the one it has.
  else if (type === 'solutions' && (front.order == null || front.order === '')) front.order = existing.order;

  const validation = validateItem({ data: front, body }, {
    where: `${type}/${slug}`,
    exists: () => true,
    sizeOf: () => 0
  });
  if (validation.errors.length) throw new ApiError(422, 'the item is not valid', { errors: validation.errors });

  const shifted = isNewSolution ? renumberSolutions(2) : null;
  const rel = contentPath(type, slug, front.date);
  const text = stringifyFrontmatter(front, body);
  writeLocal(rel, text);

  // A rename moves the file; the old one goes only after the new one is written.
  const moved = existing && existing.file !== rel;
  if (moved) removeLocal(existing.file);

  const sync = await pushFile(rel, text, `panel: save ${type}/${slug}`, env);
  if (shifted) for (const s of shifted) await pushFile(s.rel, s.text, `panel: renumber ${s.slug}`, env);
  if (moved) await deleteFile(existing.file, `panel: move ${existing.file} -> ${rel}`, env);

  const result = {
    saved: true,
    file: rel,
    url: itemUrl(type, slug),
    rev: revisionOf(text),
    synced: sync.synced,
    syncReason: sync.reason || null,
    warnings: validation.warnings,
    movedFrom: moved ? existing.file : null
  };
  if (rebuild) {
    const built = build();
    result.built = built.errors.length === 0;
    result.buildErrors = built.errors;
  }
  return result;
}, writes);

/** Renumbers the solutions 1..n in their current order, from `first`; returns what changed, to push. */
function renumberSolutions(first = 1) {
  const { index, drafts, scheduled = [] } = collect();
  const all = [...index, ...drafts, ...scheduled].filter((i) => i.type === 'solutions')
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  return all.map((i, n) => {
    if (i.order === first + n) return null;
    const { data, body } = parseFrontmatter(readLocal(i.file), i.file);
    const text = stringifyFrontmatter({ ...data, order: first + n }, body);
    writeLocal(i.file, text);
    return { rel: i.file, text, slug: i.slug };
  }).filter(Boolean);
}

export const deleteItem = serial(async (type, slug, { env = process.env, rebuild = true } = {}) => {
  const found = findFile(type, slug);
  if (!found) throw new ApiError(404, `no ${type} with slug "${slug}"`);
  removeLocal(found.file);
  const sync = await deleteFile(found.file, `panel: delete ${type}/${slug}`, env);
  // The solutions below a deleted one slide up, so the order has no gap.
  if (type === 'solutions') for (const s of renumberSolutions()) await pushFile(s.rel, s.text, `panel: renumber ${s.slug}`, env);
  const result = { deleted: true, file: found.file, synced: sync.synced, syncReason: sync.reason || null };
  if (rebuild) {
    const built = build();
    result.built = built.errors.length === 0;
    result.buildErrors = built.errors;
  }
  return result;
}, writes);

/** What the editor needs to know about this installation (12.9). */
export function config() {
  const { index, drafts, scheduled = [] } = collect();
  const tags = new Set();
  for (const i of [...index, ...drafts, ...scheduled]) for (const t of i.tags || []) tags.add(t);
  return {
    types: TYPE_KEYS,
    tags: [...tags].sort(),
    sections: ['featured', 'media', 'most-recent', 'customer-success'],
    counts: Object.fromEntries(TYPE_KEYS.map((t) => [t, index.filter((i) => i.type === t).length])),
    drafts: drafts.length,
    scheduled: scheduled.length
  };
}
