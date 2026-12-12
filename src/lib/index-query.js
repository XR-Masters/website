// Every generated list is a function of the index and the current page (R13, L3).
// Pure. No list is ever written into a page by hand.

/** Stable order: newest date first, then title A-Z, then slug. */
export function byDateDesc(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const ta = (a.title || '').toLowerCase();
  const tb = (b.title || '').toLowerCase();
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.slug < b.slug ? -1 : 1;
}

export function sorted(items) {
  return [...items].sort(byDateDesc);
}

/** Same item? Identity is (type, slug) everywhere (L5). */
export function isSame(a, b) {
  return Boolean(a && b && a.type === b.type && a.slug === b.slug);
}

/** Drop the page we are on, and anything that resolves to the same URL. */
export function exclude(items, current) {
  if (!current) return [...items];
  return items.filter((i) => !isSame(i, current) && i.url !== current.url);
}

export function ofType(index, type) {
  return sorted(index.filter((i) => i.type === type));
}

/** newest(index, {type, limit, exclude}) */
export function newest(index, { type, limit = 3, not } = {}) {
  let items = type ? ofType(index, type) : sorted(index.filter((i) => i.type !== 'page'));
  items = exclude(items, not);
  return limit ? items.slice(0, limit) : items;
}

export function bySection(index, section, { limit = 0, not } = {}) {
  const items = exclude(sorted(index.filter((i) => (i.sections || []).includes(section))), not);
  return limit ? items.slice(0, limit) : items;
}

export function byTag(index, tag, { limit = 0, not } = {}) {
  const items = exclude(sorted(index.filter((i) => (i.tags || []).includes(tag))), not);
  return limit ? items.slice(0, limit) : items;
}

/**
 * Related items for an item page: same type, newest first, current excluded,
 * items sharing a tag first (L3).
 */
export function related(index, item, limit = 3) {
  const pool = exclude(ofType(index, item.type), item);
  const tags = new Set(item.tags || []);
  const shares = (i) => (i.tags || []).some((t) => tags.has(t));
  const ranked = [...pool.filter(shares), ...pool.filter((i) => !shares(i))];
  return ranked.slice(0, limit);
}

/** Projects that name this solution (9.5). */
export function projectsForSolution(index, solutionSlug) {
  return ofType(index, 'projects').filter((p) => (p.relatedSolutions || []).includes(solutionSlug));
}

/** Solutions in menu/homepage order; `order` is unique and validated (6.3). */
export function solutionsInOrder(index) {
  return index
    .filter((i) => i.type === 'solutions')
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || byDateDesc(a, b));
}

export function allTags(index) {
  const counts = new Map();
  for (const i of index) for (const t of i.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([tag, count]) => ({ tag, count }));
}
