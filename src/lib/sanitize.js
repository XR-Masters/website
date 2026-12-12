// There is no trusted-HTML path anywhere, including migration (R6).
// Everything a human or a migration script produced goes through here.

const NAMED = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text for element content or an attribute value. */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => NAMED[c]);
}

/** Escape text content while leaving existing character entities intact. */
export function escapeText(value) {
  return String(value)
    .replace(/&(?!#\d+;|#x[0-9a-fA-F]+;|[a-zA-Z][a-zA-Z0-9]{1,30};)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const SAFE_SCHEME = /^(https?:|mailto:)/i;

/**
 * Drop the characters a browser ignores while reading a scheme, so that
 * "java<tab>script:alert(1)" cannot walk past the check below.
 */
function stripSchemeNoise(value) {
  let out = '';
  for (const ch of value) {
    const c = ch.codePointAt(0);
    const noise =
      c <= 0x20 || c === 0xa0 || c === 0xfeff || c === 0x2028 || c === 0x2029 ||
      (c >= 0x200b && c <= 0x200d);
    if (!noise) out += ch;
  }
  return out;
}

/**
 * Returns a safe href or null. Allows root-relative, fragment, http(s) and mailto
 * only; rejects javascript:, data:, vbscript:, protocol-relative, bare relative
 * paths and anything wearing a disguise.
 */
export function safeHref(value) {
  if (typeof value !== 'string') return null;
  const probe = stripSchemeNoise(value).toLowerCase();
  if (probe === '') return null;
  if (probe.startsWith('//')) return null; // protocol-relative: unknown origin
  if (probe.startsWith('/') || probe.startsWith('#')) return value.trim();
  if (/^[a-z0-9+.-]*:/.test(probe)) return SAFE_SCHEME.test(probe) ? value.trim() : null;
  return null; // bare relative paths are not root-relative (R14)
}

export function isExternalHref(href) {
  return /^https?:\/\//i.test(String(href).trim());
}

const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Tags whose entire contents are dropped, closed or not. */
const NUKE = ['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math'];

function dropDangerousRegions(html) {
  let out = String(html);
  // Comments, doctypes and processing instructions.
  out = out.replace(/<!--[\s\S]*?(-->|$)/g, '');
  out = out.replace(/<![\s\S]*?(>|$)/g, '');
  out = out.replace(/<\?[\s\S]*?(\?>|$)/g, '');
  for (const tag of NUKE) {
    out = out.replace(new RegExp(`<${tag}\\b[\\s\\S]*?(?:</${tag}\\s*>|$)`, 'gi'), '');
  }
  return out;
}

function parseAttrs(raw) {
  const attrs = [];
  if (!raw) return attrs;
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(raw))) {
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.push([m[1].toLowerCase(), value]);
  }
  return attrs;
}

/**
 * Allowlist sanitizer. Unknown tags are unwrapped (their text survives, the tag
 * does not); unknown attributes are dropped; unbalanced markup is repaired.
 *
 * policy.attrs(tag, name, value) returns the value to keep, or null to drop.
 * policy.extraAttrs(tag, keptMap) may add attributes the renderer owns.
 */
export function sanitizeWithPolicy(html, policy) {
  const allowed = new Set(policy.tags);
  const voids = new Set(policy.void || []);
  const src = dropDangerousRegions(html);
  const open = [];
  let out = '';
  let last = 0;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(src))) {
    out += escapeText(src.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = m[1].toLowerCase();
    const closing = m[0][1] === '/';
    if (!allowed.has(tag)) continue; // unwrap
    if (closing) {
      if (voids.has(tag)) continue;
      const at = open.lastIndexOf(tag);
      if (at === -1) continue; // stray close
      while (open.length > at) out += `</${open.pop()}>`;
      continue;
    }
    const kept = new Map();
    for (const [name, value] of parseAttrs(m[2].replace(/\/$/, ''))) {
      if (kept.has(name)) continue;
      const safe = policy.attrs(tag, name, value);
      if (safe !== null && safe !== undefined) kept.set(name, safe);
    }
    for (const [name, value] of policy.extraAttrs ? policy.extraAttrs(tag, kept) : []) {
      kept.set(name, value);
    }
    const rendered = [...kept].map(([n, v]) => ` ${n}="${escapeHtml(v)}"`).join('');
    if (voids.has(tag)) {
      out += `<${tag}${rendered} />`;
    } else {
      out += `<${tag}${rendered}>`;
      open.push(tag);
    }
  }
  out += escapeText(src.slice(last));
  while (open.length) out += `</${open.pop()}>`;
  return out;
}
