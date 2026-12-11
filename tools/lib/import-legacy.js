// Converts the CONTENT of a legacy WordPress page into panel blocks.
//
// Why: legacy projects under /xperiences/ had no markdown source, so they
// appeared as "not editable" in the panel. The user wants to edit them without
// losing the existing content. This reads the content region of the page and
// converts the same text/images/video into a block tree; when the panel saves,
// the content is written as markdown under content/ and the page is regenerated
// from the template.
//
// Security (F4): no raw HTML is passed through. Text goes through sanitizeRich
// (allowlist), image/video URLs are checked against a scheme allowlist.

import { sanitizeRich, richToText } from "./richtext.js";
import { videoEmbed } from "./blocks.js";
import { localizeCover } from "./legacy.js";

// Elementor "theme-post-content" widget: the project body lives here.
const CONTENT_OPEN =
  /<div class="elementor-element elementor-element-[0-9a-f]+ elementor-widget elementor-widget-theme-post-content"[^>]*>\s*<div class="elementor-widget-container">/;
// WordPress temasi (blog): entry-content bolumu.
const ENTRY_OPEN = /<(section|div)[^>]*class="[^"]*entry-content[^"]*"[^>]*>/;

// Returns inner content after the opening tag, up to the matching closing tag.
function regionAfter(html, openEnd, tag = "div") {
  const re = new RegExp(`</?${tag}\\b[^>]*>`, "g");
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    depth += m[0][1] === "/" ? -1 : 1;
    if (depth === 0) return html.slice(openEnd, m.index);
  }
  return null;
}

export function contentRegion(html) {
  const m = CONTENT_OPEN.exec(html);
  if (m) return regionAfter(html, m.index + m[0].length) ?? "";
  const e = ENTRY_OPEN.exec(html);
  if (e) return regionAfter(html, e.index + e[0].length, e[1]) ?? "";
  return "";
}

const uid = () => "imp" + Math.random().toString(36).slice(2, 9);

// In lazy-loaded images the real URL is in data-lazy-src.
function imgSrc(tag) {
  const lazy = /data-lazy-src="([^"]+)"/.exec(tag);
  const src = /\ssrc="([^"]+)"/.exec(tag);
  const raw = (lazy && lazy[1]) || (src && src[1]) || "";
  if (!raw || raw.startsWith("data:")) return null;           // placeholder
  return localizeCover(raw);
}

// Converts the page body into blocks IN ORDER: heading, text, image, video.
export function htmlToBlocks(html) {
  const region = contentRegion(html);
  if (!region) return [];
  const out = [];
  const push = (type, props) => out.push({ id: uid(), type, props: { style: {}, ...props } });

  const TOKEN = /<h([2-4])[^>]*>([\s\S]*?)<\/h\1>|<p[^>]*>([\s\S]*?)<\/p>|<img[^>]*>|<iframe[^>]*>/gi;
  let m;
  while ((m = TOKEN.exec(region))) {
    const tag = m[0];
    if (/^<img/i.test(tag)) {
      const src = imgSrc(tag);
      if (src) push("image", { src, alt: "", caption: "", url: "" });
      continue;
    }
    if (/^<iframe/i.test(tag)) {
      const s = /\ssrc="([^"]+)"/.exec(tag) || /data-lazy-src="([^"]+)"/.exec(tag);
      const v = s && videoEmbed(s[1]);
      if (v) push("youtube", { url: s[1], ratio: "16:9", caption: "" });
      continue;
    }
    const inner = m[2] ?? m[3] ?? "";
    const text = richToText(inner).trim();
    if (!text) continue;
    const clean = sanitizeRich(inner, { inlineOnly: true });
    if (m[1]) push("heading", { level: `h${m[1]}`, html: clean });
    else push("text", { html: clean });
  }
  return out;
}

// Format expected by the panel: { data, body } -- body is the block JSON.
export function importLegacyPost(html, { title, date, cover }) {
  const blocks = htmlToBlocks(html);
  return {
    data: {
      title, date,
      cover: cover ?? null,
      editor: "blocks",
    },
    body: JSON.stringify(blocks),
    blockCount: blocks.length,
  };
}
