// The rich-text allowlist (6.6). The only way author text becomes HTML.
import { sanitizeWithPolicy, safeHref, isExternalHref, escapeText } from './sanitize.js';

export const RICH_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'a', 'code', 'br', 'span'];
export const RICH_VOID = ['br'];

/** The fixed class set authors may use. Anything else is dropped. */
export const RICH_CLASSES = ['lead', 'small', 'muted', 'accent', 'nowrap'];

/** Only token values, so a document can never invent a colour (R12 / 8.2). */
export const STYLE_COLORS = [
  'var(--c-navy)', 'var(--c-blue)', 'var(--c-sky)', 'var(--c-orange)', 'var(--c-ink)'
];
export const STYLE_SIZES = [
  'var(--fs-s)', 'var(--fs-base)', 'var(--fs-m)', 'var(--fs-l)', 'var(--fs-xl)'
];

function safeStyle(value) {
  const kept = [];
  for (const decl of String(value).split(';')) {
    const i = decl.indexOf(':');
    if (i === -1) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim().toLowerCase();
    if (prop === 'color' && STYLE_COLORS.includes(val)) kept.push(`color:${val}`);
    if (prop === 'font-size' && STYLE_SIZES.includes(val)) kept.push(`font-size:${val}`);
  }
  return kept.length ? kept.join(';') : null;
}

const POLICY = {
  tags: RICH_TAGS,
  void: RICH_VOID,
  attrs(tag, name, value) {
    if (name === 'title') return value.slice(0, 200);
    if (name === 'class') {
      const kept = value.split(/\s+/).filter((c) => RICH_CLASSES.includes(c));
      return kept.length ? kept.join(' ') : null;
    }
    if (name === 'style') return safeStyle(value);
    if (name === 'href' && tag === 'a') return safeHref(value);
    return null;
  },
  extraAttrs(tag, kept) {
    // The renderer owns target/rel, never the author (6.6).
    if (tag !== 'a') return [];
    const href = kept.get('href');
    if (!href) return [['href', '#']];
    return isExternalHref(href) ? [['target', '_blank'], ['rel', 'noopener']] : [];
  }
};

/** Author HTML -> safe HTML. */
export function richtext(html) {
  if (html === null || html === undefined) return '';
  return sanitizeWithPolicy(html, POLICY);
}

/** Plain text fields (teaser, alt, caption): no markup survives at all. */
export function plaintext(value) {
  return escapeText(String(value ?? '').replace(/<[^>]*>/g, ''));
}

/** True when a string carries markup it is not allowed to carry (6.4). */
export function hasMarkup(value) {
  return /<[a-zA-Z/!]/.test(String(value ?? ''));
}
