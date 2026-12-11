// Markdown -> HTML page filled with the real site template.
// Supports two categories: news (WordPress theme) and projects (Elementor).

import { escapeHtml, renderMarkdown, toPlainText } from "./sanitize.js";
import { assertSafeSlug } from "./slug.js";
import { getType, underType } from "./content-types.js";
import { renderBlocks, pageCss, firstImageSrc, firstVideoThumb, videoThumb, firstText, takeTitleHeading, teaserBlockText, isEmptyBlock } from "./blocks.js";
import { firstSentences } from "./richtext.js";
import { solutionHeroCss, solutionImage, solutionLayout } from "./solution-hero.js";

// Absolute URLs (canonical, og:url, og:image) are built from here. If the site
// has not yet switched to its own domain, the correct address is provided via
// PUBLIC_URL; otherwise the shared link's image is requested from the OLD domain
// and returns 404 (WhatsApp/LinkedIn preview was showing blank).
export const SITE_URL = String(
  (typeof process !== "undefined" && process.env && process.env.PUBLIC_URL)
    || "https://www.xr-masters.com",
).replace(/\/+$/, "");
export const TITLE_SUFFIX = " • VR Masters, LLC (DBA: XR Masters)";
// Mevcut en buyuk WordPress id'si 11603; yeni icerikler cakismasin.
export const NEW_ID_BASE = 20000;

export function postUrl(slug, typeKey = "news") {
  return `${SITE_URL}/${underType(getType(typeKey), slug)}/`;
}

// Deterministic id derived from slug.
export function postIdFor(slug) {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) % 100000;
  return NEW_ID_BASE + h;
}

function isoOf(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${value}`);
  return d.toISOString().replace(/\.\d{3}Z$/, "+00:00");
}

// Cover: root-absolute path on the page ('/wp-content/...'), full URL for og:image
// (social crawlers cannot resolve relative paths).
//
// Note: this used to have '../../' here. News posts are now at the root (depth 1),
// projects are one folder deep (depth 2); a fixed number of '../' cannot work for
// both. A root-absolute path is depth-independent.
function coverPaths(cover) {
  if (!cover) return null;
  const s = String(cover);
  // External full URL (e.g. YouTube thumbnail, old WP cover): use as-is,
  // do NOT prepend SITE_URL (would produce the broken https://site/https://...).
  if (/^https?:\/\//i.test(s)) return { relative: s, absolute: s };
  const clean = s.replace(/^\/+/, "");
  return { relative: `/${clean}`, absolute: `${SITE_URL}/${clean}` };
}

function ogImageMeta(cover, width, height) {
  const p = coverPaths(cover);
  if (!p) return "";
  const out = [`<meta property="og:image" content="${escapeHtml(p.absolute)}">`];
  if (width) out.push(`<meta property="og:image:width" content="${width}">`);
  if (height) out.push(`<meta property="og:image:height" content="${height}">`);
  return out.join("\n");
}

// Patches the shared JSON-LD graph for the given post.
// Note: BreadcrumbList and author are NOT at the top level, they are inside WebPage.
// We do NOT add new fields to the graph; we stay faithful to what the SEO plugin produced.
export function patchJsonLd(graph, post) {
  const out = JSON.parse(JSON.stringify(graph));
  const nodes = Array.isArray(out["@graph"]) ? out["@graph"] : [];
  const url = post.url;

  let patched = false;
  for (const node of nodes) {
    if (node["@type"] !== "WebPage") continue;
    patched = true;
    node["@id"] = url;
    node.url = url;
    node.name = post.title + TITLE_SUFFIX;
    node.datePublished = post.publishedIso;
    node.dateModified = post.modifiedIso;
    if (post.description) node.description = post.description;

    if (node.potentialAction) {
      for (const a of [].concat(node.potentialAction)) {
        if (a && a["@type"] === "ReadAction") a.target = [url];
      }
    }
    const crumbs = node.breadcrumb?.itemListElement;
    if (Array.isArray(crumbs) && crumbs.length) {
      const last = crumbs[crumbs.length - 1];
      last.name = post.title;
      if ("item" in last) last.item = url;
    }
    if (post.author && node.author && typeof node.author === "object") {
      node.author.name = post.author;
    }
  }
  if (!patched) throw new Error("WebPage node not found in JSON-LD");
  return out;
}

// Embedded INSIDE the JSON-LD <script> block. JSON.stringify does not escape
// '<' and '>'; if '</script>' appears in a value it would break out of the block
// and create an XSS vector.
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

export function jsonLdSafe(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .split(LS).join("\\u2028")
    .split(PS).join("\\u2029");
}

// Converts a comma-separated frontmatter field into an array. Frontmatter stays flat
// (F16: no lists); multiple values are written as a single string and split here.
function parseList(value) {
  if (!value) return [];
  return String(value).split(",").map((s) => s.trim()).filter(Boolean);
}

// Asset path -> src to use on the page. Paths coming from the panel are
// root-absolute (assets/...), but a full external URL is also possible.
// Same logic as coverSrc in listing.js.
function assetSrc(s) {
  const v = String(s);
  if (/^https?:\/\//i.test(v)) return v;
  return "/" + v.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// T2: gallery goes at the VERY BOTTOM of the body. The first image stays separate
// as the 'cover' (og:image and the /news/ card use it); the gallery holds the rest.
function renderGallery(value) {
  const items = parseList(value);
  if (!items.length) return "";
  const figs = items.map((src) =>
    `<figure class="xrm-gallery-item">`
    + `<img src="${escapeHtml(assetSrc(src))}" alt="" loading="lazy"></figure>`).join("");
  return `\n<div class="xrm-gallery">${figs}</div>`;
}

// T3: convert a YouTube/Vimeo link that stands alone on its own paragraph into an
// embedded player. We do the conversion HERE, not in sanitize.js: sanitize escapes
// all raw HTML, and the player <iframe> can only be added to trusted template output.
// Security: we do not embed the raw link in the URL; first we extract and validate
// the 11-character YouTube ID / numeric Vimeo ID with a STRICT regex, then we build
// the URL from that ID alone (injection defence).
const YT_ID = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|watch\?(?:[^"]*&(?:amp;)?)?v=))([A-Za-z0-9_-]{11})/i;
const VIMEO_ID = /(?:player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/i;
// When marked places a link alone in a paragraph: <p><a ...>...</a></p>.
const LONE_LINK = /<p>\s*<a href="([^"]+)"[^>]*>.*?<\/a>\s*<\/p>/gi;

function embedSrc(href) {
  let m;
  if ((m = YT_ID.exec(href))) return `https://www.youtube.com/embed/${m[1]}`;
  if ((m = VIMEO_ID.exec(href))) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}

function embedVideoLinks(html) {
  return html.replace(LONE_LINK, (whole, href) => {
    const src = embedSrc(href);
    if (!src) return whole;                 // regular link: leave as-is
    return `<div class="xrm-video"><iframe src="${src}" title="Video" `
      // referrerpolicy=origin: no-referrer was causing "video player
      // configuration error" on YouTube (see the youtube block in blocks.js).
      + `loading="lazy" referrerpolicy="origin" allowfullscreen `
      + `allow="autoplay; encrypted-media; picture-in-picture"></iframe></div>`;
  });
}

export function renderPost({ data, body, slug }, { template, seoGraph, meta, type }) {
  assertSafeSlug(slug);
  if (!template) throw new Error("template is required");
  if (!type) throw new Error("category (type) is required");

  const title = String(data.title);
  const publishedIso = isoOf(data.date);
  const modifiedIso = data.modified ? isoOf(data.modified) : publishedIso;
  let cover = data.cover ?? null;
  // No photo cover but there is a cover VIDEO: fall the card/og:image back to the
  // video thumbnail (user sees a thumbnail even without uploading a photo).
  if (!cover && data.video) cover = videoThumb(data.video);
  const format = data.video ? "video" : "standard";
  const postId = postIdFor(slug);
  const url = postUrl(slug, type.key);

  // Body in two forms: block editor (JSON) or legacy markdown. The block body passes
  // through the same SECURE renderer and is embedded into the real template (1:1 with site).
  let contentHtml;
  let blocks = [];
  // H1 on the page: default is the plain (escaped) title; if the first heading in the
  // body repeats it, its FORMATTED version (below) is used instead. <title>/og/JSON-LD
  // always use the plain-text title (SEO is not affected).
  let titleHtml = escapeHtml(title);
  if (data.editor === "blocks") {
    let parsed;
    try { parsed = JSON.parse(body); } catch { throw new Error(`${slug}: blocks are not valid JSON`); }
    blocks = Array.isArray(parsed) ? parsed : (parsed && parsed.blocks) || [];
    // If the first heading in the body repeats the title: remove it from the body,
    // move its styling (font/color/size) into the TITLE slot -> no duplicate title,
    // and the title becomes styleable.
    //
    const t = takeTitleHeading(blocks, data.title);
    blocks = t.blocks;
    if (t.titleHtml) titleHtml = t.titleHtml;
    // No cover (thumbnail): fall back to the FIRST photo in the body; the news card
    // + og:image will use it. If a separate thumbnail was uploaded, leave it untouched.
    if (!cover) cover = firstImageSrc(blocks);
    // Still nothing: use the thumbnail of the FIRST YouTube block in the body as the cover.
    if (!cover) cover = firstVideoThumb(blocks);
    // block styles are embedded in the content (the template does not know .xb-*); same appearance as the canvas
    // Unfilled blocks are SKIPPED on publish (editor placeholders must not appear live;
    // the initial template opens with empty blocks). The editor canvas is not affected.
    let filled = blocks.filter((b) => !isEmptyBlock(b));
    if (!filled.length && type.key !== "solutions") throw new Error(`${slug}: all blocks are empty — fill in the content`);
    // Solutions: the summary is now printed INSIDE THE BANNER. The first teaser
    // block in the body is removed so the same text does not appear twice
    // (data is not deleted; the block stays in place in the panel).
    if (type.key === "solutions") {
      const i = filled.findIndex((b) => b && b.type === "teaser");
      if (i !== -1) filled = filled.filter((_, n) => n !== i);
    }
    contentHtml = `<style>${pageCss()}</style>`
      + renderBlocks(filled);
  } else {
    contentHtml = renderMarkdown(body);
    if (!contentHtml.trim()) throw new Error(`${slug}: body is empty`);
    // T3: convert YouTube/Vimeo links in the body to embedded players (inline in text).
    contentHtml = embedVideoLinks(contentHtml);
    // T2: gallery AFTER the body, at the very bottom.
    contentHtml += renderGallery(data.gallery);
  }
  if (!contentHtml.trim()) throw new Error(`${slug}: body is empty`);

  // Teaser (listing/homepage card): if not entered manually, take the FIRST text of
  // the body (like a WordPress excerpt). First text block in a block body, first
  // paragraph in markdown.
  // Priority: (1) TEASER BLOCK if present, (2) manually entered teaser field,
  // (3) first 3-4 sentences of the body. The teaser block is also printed in the body
  // (sub-heading).
  let teaser = (data.editor === "blocks" ? teaserBlockText(blocks) : "").trim();
  if (!teaser) teaser = String(data.teaser ?? "").trim();
  if (!teaser) {
    teaser = data.editor === "blocks"
      ? firstText(blocks)
      // markdown: strip headings (# ...) first, then take the first 3-4 sentences.
      : firstSentences(toPlainText(String(body).replace(/^#{1,6}\s+.*$/gm, " "), 800));
  }
  teaser = teaser || null;

  // SEO description: manually entered description first, then teaser (which is now
  // also derived from the body, so it no longer stays blank for block posts).
  const description = data.description ? String(data.description) : (teaser || "");
  const layout = solutionLayout(data.solutionLayout);
  const heroImage = solutionImage(data.heroImage) || solutionImage(cover);
  const secondaryImage = layout === "showcase" ? solutionImage(data.heroImageSecondary) : "";
  const heroImages = [heroImage, secondaryImage].filter(Boolean);

  const jsonld = patchJsonLd(seoGraph, {
    url, title, description, publishedIso, modifiedIso,
    author: data.author ?? null,
  });

  const subSlug = (raw) => raw
    .replace(/postid-\d+/, `postid-${postId}`)
    .replace(/\bpost-\d+\b/, `post-${postId}`)
    .replace(/single-format-\w+/, `single-format-${format}`)
    .replace(new RegExp(`wpbf-${meta.sourceSlug}\\b`), `wpbf-${slug}`);

  const values = {
    HEAD_TITLE: escapeHtml(title + TITLE_SUFFIX),
    CANONICAL: escapeHtml(url),
    DESCRIPTION: escapeHtml(description),
    OG_TITLE: escapeHtml(title),
    OG_IMAGE_META: ogImageMeta(cover, data.coverWidth, data.coverHeight),
    PUBLISHED_TIME: publishedIso,
    MODIFIED_TIME: modifiedIso,
    JSONLD: jsonLdSafe(jsonld),
    BODY_CLASS: escapeHtml(subSlug(meta.bodyClassRaw)),
    POST_ID: String(postId),
    ENTRY_TITLE: titleHtml,
    // Solution template hero area: short summary + cover image (if any).
    TEASER: escapeHtml(teaser || ""),
    // Share card image: SAME as og:image (not the static image in the template).
    TWITTER_IMAGE: cover
      ? `<meta name="twitter:image" content="${escapeHtml(coverPaths(cover).absolute)}">`
      : "",
    // Banner: short summary BELOW the title.
    HERO_TEASER: teaser
      ? `<p class="xrm-sol-hero-teaser">${escapeHtml(teaser)}</p>`
      : "",
    HERO_LAYOUT: layout,
    HERO_IMAGE: heroImages.length ? `<div class="xrm-sol-hero-img">${heroImages
      .map((src) => `<img src="${escapeHtml(src)}" alt="">`).join("")}</div>` : "",
    ENTRY_CONTENT: (type.key === "solutions" ? `<style>${solutionHeroCss}</style>` : "") + contentHtml,
    POST_TITLE_URLENC: encodeURIComponent(title + TITLE_SUFFIX),
    PERMALINK: url,
  };

  // category-specific: <article> for news, Elementor wrapper for projects
  if (meta.articleClassRaw) {
    let a = subSlug(meta.articleClassRaw);
    if (!cover) a = a.replace(/\s*has-post-thumbnail\b/, "");
    values.ARTICLE_CLASS = escapeHtml(a);
  }
  if (meta.wrapperClassRaw) {
    values.WRAPPER_CLASS = escapeHtml(subSlug(meta.wrapperClassRaw));
  }

  // Fill only the placeholders actually found in the template.
  const needed = [...new Set(
    (template.match(/\{\{([A-Z_]+)\}\}/g) || []).map((s) => s.slice(2, -2)))];
  const missing = needed.filter((k) => !(k in values));
  if (missing.length) {
    throw new Error(`[${type.key}] placeholder with no value produced: ${missing.join(", ")}`);
  }

  let html = template;
  for (const key of needed) html = html.split(`{{${key}}}`).join(values[key]);

  const leftover = html.match(/\{\{[A-Z_]+\}\}/g);
  if (leftover) {
    throw new Error(`Unfilled placeholder: ${[...new Set(leftover)].join(", ")}`);
  }

  return {
    html,
    entry: {
      slug, category: type.key, source: "new", id: postId, title, description,
      // teaser: short summary shown on listing cards (derived from body when not entered manually).
      teaser,
      date: publishedIso, modified: modifiedIso,
      // Full publish timestamp (if present): stack order is by exact time, not just date.
      published: data.published ?? null,
      cover: cover ?? null,
      coverWidth: data.coverWidth ?? null,
      coverHeight: data.coverHeight ?? null,
      video: data.video ?? null,
      format,
      // T1: placement tags (featured/media/customer-success/mygeoverse).
      // Does NOT affect the URL or template; determines which lists the post appears in.
      sections: parseList(data.sections),
      // Carousel logo. The panel captures it and carries it to the index; printing
      // it on the homepage carousel (T4) has not been done yet.
      // ponytail: sitting in the index, homepage render to be added in T4.
      logo: data.logo ?? null,
      url: `/${underType(type, slug)}/`,
    },
  };
}
