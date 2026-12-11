// Extracts metadata from existing (WordPress-sourced) blog post HTML.
// Used by the listing page, sorting logic, and "other posts" widgets.

import fs from "node:fs";
import path from "node:path";

// News lives at the site root (live URL: /<slug>/).
export const POSTS_DIR = "site";

const SHARED_CSS = new Set(["7", "4534", "4552", "4561", "6865", "10598"]);

function pick(html, re) {
  const m = re.exec(html);
  return m ? m[1] : null;
}

// Decode HTML entities to plain text (used for title fields).
export function decodeEntities(s) {
  if (!s) return s;
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

// og:image was written with an ABSOLUTE URL to the old WordPress site
// (https://www.xr-masters.com/wp-content/...). Cards were therefore fetching
// images EXTERNALLY: if the old site was slow or blocked, thumbnails did not
// appear at all (observed on the Projects page). All files already live under
// site/wp-content -> we convert our own domain to a root-relative path and use
// the local copy. Other domains are left as-is.
const OWN_ORIGIN = /^https?:\/\/(?:www\.)?xr-masters\.com(\/.*)$/i;
export function localizeCover(url) {
  if (!url) return url;
  const m = OWN_ORIGIN.exec(String(url));
  return m ? m[1] : url;
}

// Most legacy pages have the WordPress DEFAULT featured image as og:image
// (cropped-XRM-Default-...). Cards were always showing the same grey placeholder
// ("no thumbnail" appearance). In those cases we fall back to the FIRST REAL
// content image on the page; logo/emblem/placeholder images are filtered out.
const DEFAULT_OG = /cropped-XRM-Default-Blog-Featured-Image/i;
const SKIP_IMG = /logo|amblem|cropped-XRM-Default|placeholder|\.svg(?:$|[?#])/i;
const UPLOAD_IMG =
  /(?:data-lazy-src|src)="((?:https?:\/\/(?:www\.)?xr-masters\.com)?\/wp-content\/uploads\/[^"]+)"/g;

export function firstContentImage(html) {
  for (const m of String(html).matchAll(UPLOAD_IMG)) {
    const u = localizeCover(m[1]);
    if (!SKIP_IMG.test(u)) return u;
  }
  return null;
}

// If og:image is absent OR is the default placeholder, use the page's own image.
function pickCover(cover, html) {
  if (cover && !DEFAULT_OG.test(cover)) return cover;
  return firstContentImage(html) || cover || null;
}

export function parseLegacyPost(html, slug) {
  const title = pick(html, /<meta property="og:title" content="([^"]*)"/)
    ?? pick(html, /<h1 class="entry-title"[^>]*>([\s\S]*?)<\/h1>/);
  const published = pick(html, /<meta property="article:published_time" content="([^"]*)"/);
  const modified = pick(html, /<meta property="article:modified_time" content="([^"]*)"/);
  const description = pick(html, /<meta name="description" content="([^"]*)"/);
  const cover = pick(html, /<meta property="og:image" content="([^"]*)"/);
  const coverW = pick(html, /<meta property="og:image:width" content="([^"]*)"/);
  const coverH = pick(html, /<meta property="og:image:height" content="([^"]*)"/);
  const postId = pick(html, /postid-(\d+)/);
  const format = pick(html, /single-format-(\w+)/);
  const ownCss = [...html.matchAll(/post-(\d+)\.css/g)]
    .map((m) => m[1]).filter((id) => !SHARED_CSS.has(id));

  return {
    slug,
    source: "legacy",
    id: postId ? Number(postId) : null,
    title: decodeEntities(title ? title.replace(/<[^>]+>/g, "").trim() : slug),
    description: decodeEntities(description) ?? "",
    date: published,
    modified: modified ?? published,
    cover: pickCover(localizeCover(cover), html),
    coverWidth: coverW ? Number(coverW) : null,
    coverHeight: coverH ? Number(coverH) : null,
    format: format ?? "standard",
    ownCss: [...new Set(ownCss)],
  };
}

// marker: the marker that must be present in the body class. Required because
// news sits at the site root alongside regular pages ('single-post'); pass null
// for types that have their own directory.
//
// The default POSTS_DIR is the site root, so the default marker must also be
// 'single-post': without filtering, regular pages like about-us and privacy-policy
// would be counted as blog posts.
export const DEFAULT_MARKER = "single-post";

export function buildLegacyIndex(dir = POSTS_DIR, { marker = DEFAULT_MARKER } = {}) {
  const out = [];
  for (const slug of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, slug, "index.html");
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, "utf8");
    // Skip new (our own generated) posts: they come from content/.
    if (html.includes('class="xrm-schema"')) continue;
    if (marker) {
      const bodyClass = /<body class="([^"]*)"/.exec(html);
      if (!bodyClass || !bodyClass[1].split(/\s+/).includes(marker)) continue;
    }
    out.push(parseLegacyPost(html, slug));
  }
  return out;
}

// Newest first. Posts without a date go to the end.
//
// "published" is the full publish timestamp (ISO time in a panel post); "date"
// is DAY only. When multiple featured/media/posts share the same day, the
// timestamp produces the correct "newest on top" (stack) order; legacy posts
// without a timestamp are sorted by day.
// Order: (1) DAY -> from the `date` field (the value the author edits in the panel),
// (2) within the same day, the full `published` timestamp (falls back to date's time),
// (3) slug.
//
// Important: the old primary key was `published || date`. Because `published` was
// set on first publish and PRESERVED on edits, changing the date in the panel
// NEVER changed the order (moving a post dated 10/11/12 to 13 left it in the
// same position). Now the day always comes from `date` -> changing the date moves
// the post to its correct position; `published` only breaks ties within the same day.
function dayOf(p) {
  const raw = String(p.date || p.published || "");
  const t = Date.parse(raw.slice(0, 10));         // day precision
  return Number.isNaN(t) ? -Infinity : t;
}
function stampOf(p) {
  const t = Date.parse(p.published || p.date || "");
  return Number.isNaN(t) ? -Infinity : t;
}
export function sortByDateDesc(posts) {
  return [...posts].sort((a, b) => {
    const da = dayOf(a), db = dayOf(b);
    if (db !== da) return db - da;
    const sa = stampOf(a), sb = stampOf(b);
    if (sb !== sa) return sb - sa;
    return a.slug.localeCompare(b.slug);
  });
}
