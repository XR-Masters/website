// slug/type -> URL, and back. Internal references are always root-relative (R14).
import { getType, TYPE_KEYS } from './types.js';

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isValidSlug(slug) {
  return typeof slug === 'string' && slug.length <= 96 && SLUG_RE.test(slug);
}

/** Canonical root-relative URL of an item. Always a trailing slash, never an extension. */
export function itemUrl(type, slug) {
  if (!isValidSlug(slug)) throw new Error(`Invalid slug: ${JSON.stringify(slug)}`);
  const t = getType(type);
  return t.key === 'page' ? `/${slug}/` : `${t.urlBase}${slug}/`;
}

/** Listing URL of a listed type. */
export function listingUrl(type) {
  const t = getType(type);
  if (!t.listed) throw new Error(`Type ${t.key} has no listing page`);
  return t.urlBase;
}

/** Inverse of itemUrl. Returns {type, slug} or null. */
export function parseUrl(url) {
  const m = /^\/([a-z0-9-]+)\/([a-z0-9-]+)\/$/.exec(url);
  if (m && TYPE_KEYS.includes(m[1])) {
    return isValidSlug(m[2]) ? { type: m[1], slug: m[2] } : null;
  }
  const p = /^\/([a-z0-9-]+)\/$/.exec(url);
  if (p && !TYPE_KEYS.includes(p[1]) && isValidSlug(p[1])) return { type: 'page', slug: p[1] };
  return null;
}

/** dist path for a root-relative URL: "/news/x/" -> "news/x/index.html". */
export function outputPath(url) {
  if (!url.startsWith('/')) throw new Error(`URL must be root-relative: ${url}`);
  return url.endsWith('/') ? `${url.slice(1)}index.html` : url.slice(1);
}

/** Absolute URL for canonical / og: / sitemap only (R14). */
export function absolute(baseUrl, url) {
  const base = String(baseUrl).replace(/\/+$/, '');
  if (/^https?:\/\//.test(url)) return url;
  return base + (url.startsWith('/') ? url : `/${url}`);
}

/**
 * Legacy -> new redirect for one item. Returns null when the old address is
 * already the new one.
 */
export function redirectFor(legacyUrl, type, slug) {
  const to = itemUrl(type, slug);
  const from = normaliseLegacy(legacyUrl);
  if (!from || from === to) return null;
  return { from, to, status: 301 };
}

export function normaliseLegacy(url) {
  if (typeof url !== 'string' || !url) return null;
  let u = url.trim();
  u = u.replace(/^https?:\/\/[^/]+/, '');
  if (!u.startsWith('/')) u = `/${u}`;
  if (!u.endsWith('/')) u += '/';
  return u.toLowerCase();
}

/**
 * 301 only, one hop, never a chain (7.2). Throws naming the offending pair so the
 * build fails with something readable.
 */
export function assertNoChains(redirects) {
  const from = new Map(redirects.map((r) => [r.from, r.to]));
  for (const r of redirects) {
    if (r.from === r.to) throw new Error(`Redirect loops on itself: ${r.from}`);
    if (from.has(r.to)) {
      throw new Error(`Redirect chain: ${r.from} -> ${r.to} -> ${from.get(r.to)}`);
    }
  }
  const seen = new Set();
  for (const r of redirects) {
    if (seen.has(r.from)) throw new Error(`Two redirects share a source: ${r.from}`);
    seen.add(r.from);
  }
  return true;
}
