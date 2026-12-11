// Markdown -> safe HTML.
//
// Security approach: COMPLETELY escape raw HTML rather than parsing it.
// This makes marked itself the sole source of output HTML; the XSS surface
// narrows to link/image URLs, which we also validate against an allowlist.
// The same function is used in the panel preview.

import { Marked } from "marked";

const SCHEME = /^([a-z][a-z0-9+.\-]*):/i;
const ALLOWED_SCHEMES = new Set(["http", "https", "mailto", "tel"]);

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// To catch schemes hidden with "java\tscript:" or zero-width characters,
// we strip invisible characters first. Code-point filter instead of a regex
// literal: keeps the source file pure ASCII.
function stripInvisible(s) {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0);
    const invisible =
      c <= 0x20 ||                        // control + whitespace
      c === 0x7f ||                       // DEL
      (c >= 0x200b && c <= 0x200f) ||     // zero-width / direction marks
      c === 0x2028 || c === 0x2029 ||     // line/paragraph separator
      c === 0xfeff;                       // BOM
    if (!invisible) out += ch;
  }
  return out;
}

export function sanitizeUrl(url) {
  if (typeof url !== "string") return null;
  const stripped = stripInvisible(url);
  if (!stripped) return null;
  const m = SCHEME.exec(stripped);
  if (m) {
    if (!ALLOWED_SCHEMES.has(m[1].toLowerCase())) return null;
    return stripped;
  }
  // no scheme: relative path or anchor. Protocol-relative //evil.com is blocked.
  if (stripped.startsWith("//")) return null;
  return stripped;
}

const renderer = {
  // Raw HTML (block and inline) -> escape as text
  html(token) {
    return escapeHtml(token.raw ?? token.text ?? "");
  },
  link(token) {
    const href = sanitizeUrl(token.href);
    const text = this.parser.parseInline(token.tokens ?? []);
    if (!href) return text;                      // unsafe link: keep text only
    const title = token.title ? ` title="${escapeHtml(token.title)}"` : "";
    const ext = /^https?:/i.test(href) ? ' rel="noopener noreferrer"' : "";
    return `<a href="${escapeHtml(href)}"${title}${ext}>${text}</a>`;
  },
  image(token) {
    const src = sanitizeUrl(token.href);
    if (!src) return escapeHtml(token.text ?? "");
    const title = token.title ? ` title="${escapeHtml(token.title)}"` : "";
    return `<img src="${escapeHtml(src)}" alt="${escapeHtml(token.text ?? "")}"`
      + `${title} loading="lazy" />`;
  },
};

const instance = new Marked({ gfm: true, breaks: false });
instance.use({ renderer });

// Last line of defense: since raw HTML is escaped, nothing should reach here,
// but clean up any dangerous tag/attribute remnants just in case.
function hardenHtml(html) {
  return html
    .replace(/<\s*\/?\s*(script|iframe|object|embed|style|link|meta|base|form)\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

export function renderMarkdown(md) {
  if (md === null || md === undefined) return "";
  if (typeof md !== "string") throw new Error("Expected markdown text");
  return hardenHtml(instance.parse(md)).trim();
}

// Plain-text summary for list cards and meta description.
export function toPlainText(md, max = 300) {
  const html = renderMarkdown(md);
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  // when truncating, the total including "..." must not exceed max
  return text.length <= max ? text : text.slice(0, max - 3).trimEnd() + "...";
}
