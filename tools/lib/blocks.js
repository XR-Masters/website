// SHARED core of the visual page builder: converts a JSON block tree into SAFE
// HTML. The SAME code runs in the browser (live canvas) and on the server (publishing)
// -> what you see on the canvas is exactly what gets published.
//
// Security (F4): no raw HTML from the user ever passes through. Text is escaped;
// only tags we generate come out. Style values pass through an allowlist
// (url(), expression, javascript: are impossible). Link/image/video URLs go through
// a scheme allowlist; video IDs are validated with a STRICT regex.
//
// NO DEPENDENCIES: pure ES module, runs in Node 18+ and the browser (F13).

import { sanitizeRich, richToText, firstSentences } from "./richtext.js";

// ---------- escaping ----------
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const ALLOWED_SCHEMES = new Set(["http", "https", "mailto", "tel"]);

export function safeUrl(url) {
  const s = String(url ?? "").trim();
  if (!s) return null;
  const m = SCHEME.exec(s);
  if (m) return ALLOWED_SCHEMES.has(m[1].toLowerCase()) ? s : null;
  if (s.startsWith("//")) return null;      // protocol-relative //evil.com blocked
  return s;                                  // relative path / anchor
}

// Root-absolute asset path. http(s) and paths already starting with "/" pass through as-is.
function rootSrc(s) {
  const v = String(s || "");
  if (!v) return "";
  if (/^https?:\/\//i.test(v) || v.startsWith("/")) return v;
  return "/" + v.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// Image src: validate scheme first (drop javascript: etc.), then make root-absolute.
// "assets/blog/x.webp" -> "/assets/blog/x.webp" (works in both the editor and the live site).
function imgSrc(s) {
  const u = safeUrl(s);
  return u ? rootSrc(u) : null;
}

// When there is no cover, the news card + og:image should fall back to the FIRST
// photo in the body: scans blocks in order (including nested columns), converts
// the first valid image src into cover form ("assets/blog/x.webp" without leading
// slash; external http passed through as-is).
export function firstImageSrc(blocks) {
  for (const b of (Array.isArray(blocks) ? blocks : [])) {
    if (!b || typeof b !== "object") continue;
    const p = b.props || {};
    let hit = null;
    if (b.type === "image") hit = p.src;
    else if (b.type === "gallery" && Array.isArray(p.images)) {
      hit = (p.images.find((im) => im && safeUrl(im.src)) || {}).src;
    } else if (b.type === "slider" && Array.isArray(p.slides)) {
      hit = (p.slides.find((s) => s && safeUrl(s.src)) || {}).src;
    } else if (b.type === "columns" && Array.isArray(p.children)) {
      for (const col of p.children) {
        const nested = firstImageSrc(Array.isArray(col) ? col : []);
        if (nested) return nested;
      }
    }
    const u = hit && safeUrl(hit);
    if (u) return /^https?:\/\//i.test(u) ? u : u.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
  }
  return null;
}

// Returns the first REAL text of the body (first 3-4 sentences): used like a
// WordPress excerpt when no teaser was entered manually. HEADING blocks are SKIPPED
// -- we want the body text, not the project title. Collects text-carrying blocks
// (including columns) IN ORDER, then trims with firstSentences.
const TEXT_BLOCKS = new Set(["text", "quote", "callout", "bubble", "list"]);
function collectText(blocks, out) {
  for (const b of (Array.isArray(blocks) ? blocks : [])) {
    if (!b || typeof b !== "object") continue;
    const p = b.props || {};
    if (b.type === "columns" && Array.isArray(p.children)) {
      for (const col of p.children) collectText(Array.isArray(col) ? col : [], out);
      continue;
    }
    if (!TEXT_BLOCKS.has(b.type)) continue;
    // h1-h6 tags INSIDE a text block (sub-headings pasted from Word) must not
    // enter the teaser: the teaser should pull BODY text, not headings.
    const raw = p.html != null && p.html !== ""
      ? String(p.html).replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/gi, " ")
      : (p.text ?? p.items ?? "");
    const t = richToText(raw);
    if (t) out.push(t);
  }
}
export function firstText(blocks) {
  const parts = [];
  collectText(blocks, parts);
  return firstSentences(parts.join(" "));
}

// Plain text of the teaser block (first teaser block, including inside columns).
// When present, the summary shown on homepage/listing cards comes ONLY from here;
// the body text is not consulted.
export function teaserBlockText(blocks) {
  for (const b of (Array.isArray(blocks) ? blocks : [])) {
    if (!b || typeof b !== "object") continue;
    const p = b.props || {};
    if (b.type === "columns" && Array.isArray(p.children)) {
      for (const col of p.children) {
        const nested = teaserBlockText(Array.isArray(col) ? col : []);
        if (nested) return nested;
      }
      continue;
    }
    if (b.type !== "teaser") continue;
    const t = richToText(p.html != null && p.html !== "" ? p.html : (p.text ?? ""));
    // Upper limit to fit the card area; NO sentence trimming (verbatim from the author).
    if (t) return t.length <= 500 ? t : t.slice(0, 497).trimEnd() + "...";
  }
  return "";
}

// If the FIRST block of the body is a heading that (nearly) repeats the post title:
// REMOVE it from the body and return its formatted HTML. The caller inserts this
// into the template's TITLE (H1) slot. This way (a) the title does not appear twice,
// (b) the author can style the TITLE's font/color/size by formatting this heading
// block in the panel (the template's H1 was plain text and received no styling).
// Only fires for the FIRST block and only when it matches the title.
// TEXT is accepted alongside title/heading: authors often write the title in a
// normal text block (with enlarged/bold spans) -> that also counts as the title,
// otherwise the title appeared TWICE (template H1 + the text block in the body).
const TITLE_CANDIDATES = new Set(["title", "heading", "text"]);
function normTitle(s) { return String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
export function takeTitleHeading(blocks, title) {
  const list = Array.isArray(blocks) ? blocks : [];
  const first = list[0];
  if (first && TITLE_CANDIDATES.has(first.type)) {
    const p = first.props || {};
    const raw = p.html != null && p.html !== "" ? p.html : null;
    const text = richToText(raw != null ? raw : (p.text ?? ""));
    if (normTitle(text) && normTitle(text) === normTitle(title)) {
      // The title slot receives INLINE-ONLY sanitized HTML: block tags like p/h2/li
      // are not allowed inside H1, and styles pass through the allowlist (F4).
      const html = raw != null ? sanitizeRich(raw, { inlineOnly: true }) : esc(text);
      return { blocks: list.slice(1), titleHtml: html };
    }
  }
  return { blocks: list, titleHtml: null };
}

// ---------- small, safe inline formatting ----------
// ALL text is escaped first (tag injection is impossible), then only
// **bold**, *italic*, [text](url) and line breaks are converted to our tags.
export function inline(text) {
  let t = esc(text);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const u = safeUrl(url);
    if (!u) return label;
    const ext = /^https?:/i.test(u) ? ' rel="noopener noreferrer" target="_blank"' : "";
    return `<a href="${esc(u)}"${ext}>${label}</a>`;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return t.replace(/\r?\n/g, "<br>");
}

// Text-carrying blocks: if Word-style rich HTML is present (props.html), run it
// through the STRICT allowlist; otherwise fall back to plain text + mini-markdown (backward compat).
function rich(p, inlineOnly) {
  return (p.html != null && p.html !== "")
    ? sanitizeRich(p.html, { inlineOnly })
    : inline(p.text);
}

// ---------- video ----------
const YT_ID = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|watch\?(?:[^"&]*[&])?v=))([A-Za-z0-9_-]{11})/i;
const VIMEO_ID = /(?:player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/i;

export function videoEmbed(url) {
  const s = String(url ?? "");
  let m;
  if ((m = YT_ID.exec(s))) {
    return { src: `https://www.youtube-nocookie.com/embed/${m[1]}`, kind: "youtube" };
  }
  if ((m = VIMEO_ID.exec(s))) {
    return { src: `https://player.vimeo.com/video/${m[1]}`, kind: "vimeo" };
  }
  return null;
}

// Video cover/thumbnail: when there is no photo, the news card + og:image can use this.
// YouTube mqdefault = 16:9, NO black bars, always available for every video.
// Vimeo has no predictable thumbnail URL (API needed) -> null.
export function videoThumb(url) {
  const m = YT_ID.exec(String(url ?? ""));
  return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
}

// Scans blocks in order (including columns), returns the thumbnail of the first
// YouTube block. Fallen back to for the cover when firstImageSrc finds no photo.
export function firstVideoThumb(blocks) {
  for (const b of (Array.isArray(blocks) ? blocks : [])) {
    if (!b || typeof b !== "object") continue;
    const p = b.props || {};
    if (b.type === "youtube") {
      const t = videoThumb(p.url);
      if (t) return t;
    } else if (b.type === "columns" && Array.isArray(p.children)) {
      for (const col of p.children) {
        const nested = firstVideoThumb(Array.isArray(col) ? col : []);
        if (nested) return nested;
      }
    }
  }
  return null;
}

// ---------- style allowlist ----------
// Only these keys; each passes its own validation. Invalid values are silently
// skipped. No value may contain url()/expression/;.
const HEX = /^#[0-9a-fA-F]{3,8}$/;
const NAMED = new Set(["transparent", "white", "black"]);
const ALIGN = new Set(["left", "center", "right"]);

function colorVal(v) {
  const s = String(v).trim().toLowerCase();
  return HEX.test(s) || NAMED.has(s) ? s : null;
}
function px(v, min, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return `${n}px`;
}

// style object -> safe "a:b;c:d" string
export function styleString(style = {}) {
  const out = [];
  // val is added only when it is a valid value (a string that passed validation);
  // missing fields return null/false and are skipped.
  const push = (prop, val) => { if (val) out.push(`${prop}:${val}`); };
  push("color", style.color && colorVal(style.color));
  push("background-color", style.background && colorVal(style.background));
  if (ALIGN.has(style.align)) push("text-align", style.align);
  push("font-size", style.fontSize != null && px(style.fontSize, 8, 200));
  push("padding", style.padding != null && px(style.padding, 0, 400));
  push("margin-top", style.marginTop != null && px(style.marginTop, 0, 400));
  push("margin-bottom", style.marginBottom != null && px(style.marginBottom, 0, 400));
  push("border-radius", style.radius != null && px(style.radius, 0, 200));
  // handle-based sizing: width/height (px)
  push("width", style.width != null && px(style.width, 20, 2000));
  push("height", style.height != null && px(style.height, 10, 2000));
  push("max-width", style.maxWidth != null && px(style.maxWidth, 40, 2000));
  if (style.maxWidth != null && px(style.maxWidth, 40, 2000)) {
    out.push("margin-left:auto", "margin-right:auto");
  }
  return out.join(";");
}

const styleAttr = (style) => {
  const s = styleString(style);
  return s ? ` style="${s}"` : "";
};

// ---------- block type definitions (schema-driven settings) ----------
// fields -> generates the "Content" tab in the settings panel. The STYLE and
// ADVANCED tabs are shared across all types (see STYLE_FIELDS below).
export const CATEGORIES = [
  { key: "layout", label: "Layout" },
  { key: "text", label: "Text" },
  { key: "media", label: "Media" },
  { key: "interactive", label: "Interactive" },
];

export const TYPES = {
  // Page title: placed at the VERY TOP of the body; if its text matches the post
  // title it is moved into the template's H1 (entry-title) -> the title appears
  // only once and its STYLING (font, size, color) can be controlled from here.
  // Render path is the same as heading.
  title: {
    label: "Title", cat: "text", icon: "T", inlineEdit: "text",
    fields: [
      { k: "text", type: "text", label: "Title text", def: "Page title" },
      { k: "level", type: "select", label: "Level", opts: ["h1", "h2"], def: "h1" },
    ],
  },
  // Teaser: the short summary BELOW the title (sub-heading). It is printed on
  // the page AND the small snippet on homepage/listing cards is taken FROM HERE.
  // When a teaser block exists the body text is NEVER consulted (this block is
  // the sole source of the teaser).
  teaser: {
    label: "Teaser", cat: "text", icon: "≡", inlineEdit: "text",
    fields: [
      { k: "text", type: "textarea", label: "Teaser (short summary)",
        def: "Short summary shown under the title and on cards." },
    ],
  },
  text: {
    label: "Text", cat: "text", icon: "¶", inlineEdit: "text",
    fields: [{ k: "text", type: "textarea", label: "Text", def: "Write here. **bold**, *italic*, [link](https://) are supported." }],
  },
  // For body sub-headings (section headings). Palette order: Title, Teaser, Text.
  heading: {
    label: "Heading", cat: "text", icon: "H", inlineEdit: "text",
    fields: [
      { k: "text", type: "text", label: "Text", def: "Heading" },
      { k: "level", type: "select", label: "Level", opts: ["h1", "h2", "h3", "h4"], def: "h2" },
    ],
  },
  quote: {
    label: "Quote", cat: "text", icon: "❝", inlineEdit: "text",
    fields: [
      { k: "text", type: "textarea", label: "Quote", def: "Quote text..." },
      { k: "author", type: "text", label: "Source", def: "" },
    ],
  },
  list: {
    // Hidden from palette: lists are now created inside a Text block (rtbar list buttons).
    // The type is kept so old list blocks can still be rendered/edited (backward compat).
    label: "List", cat: "text", icon: "•", inlineEdit: "text", hidden: true,
    fields: [
      { k: "items", type: "textarea", label: "Items (one per line)", def: "First\nSecond\nThird" },
      { k: "ordered", type: "bool", label: "Numbered", def: false },
    ],
  },
  button: {
    label: "Button", cat: "interactive", icon: "▭", inlineEdit: "text",
    fields: [
      { k: "text", type: "text", label: "Text", def: "Click" },
      { k: "url", type: "text", label: "Link", def: "https://" },
    ],
  },
  image: {
    label: "Image", cat: "media", icon: "🖼",
    fields: [
      { k: "src", type: "media", label: "Image", def: "" },
      { k: "alt", type: "text", label: "Alt text", def: "" },
      { k: "caption", type: "text", label: "Caption", def: "" },
      { k: "url", type: "text", label: "Link (optional)", def: "" },
    ],
  },
  youtube: {
    label: "YouTube", cat: "media", icon: "▶",
    fields: [
      { k: "url", type: "text", label: "YouTube/Vimeo link", def: "" },
      { k: "ratio", type: "select", label: "Ratio", opts: ["16:9", "4:3", "1:1"], def: "16:9" },
      { k: "caption", type: "text", label: "Caption", def: "" },
    ],
  },
  gallery: {
    label: "Gallery", cat: "media", icon: "▦",
    fields: [
      { k: "images", type: "imagelist", label: "Images" },
      { k: "cols", type: "select", label: "Columns", opts: ["2", "3", "4"], def: "3" },
    ],
  },
  slider: {
    label: "Slide / Carousel", cat: "media", icon: "❰❱",
    fields: [
      { k: "slides", type: "imagelist", label: "Slides" },
      { k: "dots", type: "bool", label: "Dot indicators", def: true },
      { k: "autoplay", type: "bool", label: "Auto-advance (published)", def: false },
    ],
  },
  callout: {
    label: "Callout box", cat: "interactive", icon: "❗", inlineEdit: "text",
    fields: [
      { k: "icon", type: "text", label: "Icon (emoji)", def: "💡" },
      { k: "text", type: "textarea", label: "Text", def: "An important note..." },
    ],
  },
  bubble: {
    label: "Speech bubble", cat: "interactive", icon: "💬", inlineEdit: "text",
    fields: [
      { k: "text", type: "textarea", label: "Text", def: "Hello!" },
      { k: "shape", type: "select", label: "Shape", opts: ["round", "speech", "box"], def: "speech" },
      { k: "tail", type: "select", label: "Tail direction", opts: ["left", "right", "bottom", "none"], def: "left" },
    ],
  },
  columns: {
    label: "Columns", cat: "layout", icon: "▦",
    fields: [{ k: "cols", type: "select", label: "Number of columns", opts: ["1", "2", "3", "4", "5"], def: "2" }],
  },
  divider: { label: "Divider", cat: "layout", icon: "―", fields: [] },
  spacer: {
    label: "Spacer", cat: "layout", icon: "↕",
    fields: [{ k: "height", type: "number", label: "Height (px)", def: 40 }],
  },
};

// STYLE and ADVANCED fields shared across every block.
export const STYLE_FIELDS = [
  { k: "align", type: "select", label: "Alignment", opts: ["left", "center", "right"], def: "left" },
  { k: "color", type: "color", label: "Text color" },
  { k: "background", type: "color", label: "Background" },
  { k: "fontSize", type: "number", label: "Font size (px)" },
  { k: "padding", type: "number", label: "Padding (px)" },
  { k: "radius", type: "number", label: "Corner radius (px)" },
  { k: "width", type: "number", label: "Width (px)" },
  { k: "height", type: "number", label: "Height (px)" },
  { k: "maxWidth", type: "number", label: "Max width (px)" },
];
export const ADVANCED_FIELDS = [
  { k: "marginTop", type: "number", label: "Margin top (px)" },
  { k: "marginBottom", type: "number", label: "Margin bottom (px)" },
  { k: "hideDesktop", type: "bool", label: "Hide on desktop", def: false },
  { k: "hideMobile", type: "bool", label: "Hide on mobile", def: false },
];

// New block: default props.
export function defaultProps(type) {
  const t = TYPES[type];
  if (!t) throw new Error(`Unknown block type: ${type}`);
  const props = { style: {} };
  for (const f of t.fields) props[f.k] = f.def ?? "";
  // columns: each column is its own block array (single-level nesting)
  if (type === "columns") props.children = [[], []];
  if (type === "gallery") props.images = [];
  if (type === "slider") props.slides = [];
  return props;
}

// ---------- block -> HTML ----------
function visibilityClass(style = {}) {
  const c = [];
  if (style.hideDesktop) c.push("xb-hide-desktop");
  if (style.hideMobile) c.push("xb-hide-mobile");
  return c.length ? " " + c.join(" ") : "";
}

const RATIO = { "16:9": "56.25%", "4:3": "75%", "1:1": "100%" };

export function renderBlock(block, ctx) {
  const type = block && block.type;
  const p = (block && block.props) || {};
  const style = p.style || {};
  const sa = styleAttr(style);
  const vis = visibilityClass(style);

  switch (type) {
    // title: separate palette entry, SAME render path (default level h1).
    case "title":
    case "heading": {
      const dfl = type === "title" ? "h1" : "h2";
      const lvl = ["h1", "h2", "h3", "h4"].includes(p.level) ? p.level : dfl;
      return `<${lvl} class="xb-heading${vis}"${sa}>${rich(p, true)}</${lvl}>`;
    }
    case "text":
      return `<div class="xb-text${vis}"${sa}>${rich(p, false)}</div>`;
    case "teaser":
      return `<div class="xb-teaser${vis}"${sa}>${rich(p, false)}</div>`;
    case "quote": {
      const cite = p.author ? `<cite class="xb-quote-cite">${esc(p.author)}</cite>` : "";
      return `<blockquote class="xb-quote${vis}"${sa}>${rich(p, true)}${cite}</blockquote>`;
    }
    case "list": {
      const tag = p.ordered ? "ol" : "ul";
      // New: inline rich editing -> props.html (<li>..</li>). Old blocks:
      // props.items (one item per line) -> backward-compat generation.
      const items = (p.html != null && p.html !== "")
        ? sanitizeRich(p.html, { inlineOnly: false })
        : String(p.items ?? "").split("\n").map((s) => s.trim()).filter(Boolean)
            .map((s) => `<li>${inline(s)}</li>`).join("");
      return `<${tag} class="xb-list${vis}"${sa}>${items}</${tag}>`;
    }
    case "button": {
      const u = safeUrl(p.url);
      const href = u ? ` href="${esc(u)}"` : "";
      const ext = u && /^https?:/i.test(u) ? ' rel="noopener noreferrer" target="_blank"' : "";
      return `<div class="xb-button-wrap${vis}"${sa}><a class="xb-button"${href}${ext}>${rich(p, true)}</a></div>`;
    }
    case "image": {
      const src = imgSrc(p.src);
      if (!src) return `<div class="xb-image xb-empty${vis}"${sa}>Select an image</div>`;
      const cap = p.caption ? `<figcaption class="xb-caption">${esc(p.caption)}</figcaption>` : "";
      let img = `<img class="xb-img" src="${esc(src)}" alt="${esc(p.alt)}" loading="lazy">`;
      const u = safeUrl(p.url);
      if (u) img = `<a href="${esc(u)}"${/^https?:/i.test(u) ? ' rel="noopener noreferrer" target="_blank"' : ""}>${img}</a>`;
      return `<figure class="xb-image${vis}"${sa}>${img}${cap}</figure>`;
    }
    case "youtube": {
      const v = videoEmbed(p.url);
      const cap = p.caption ? `<figcaption class="xb-caption">${esc(p.caption)}</figcaption>` : "";
      if (!v) {
        return `<div class="xb-video xb-empty${vis}"${sa}>Enter a valid YouTube/Vimeo link</div>`;
      }
      const pad = RATIO[p.ratio] || RATIO["16:9"];
      return `<figure class="xb-video${vis}"${sa}>`
        + `<div class="xb-video-frame" style="padding-bottom:${pad}">`
        + `<iframe src="${esc(v.src)}" title="Video" loading="lazy" `
        // referrerpolicy=origin: sends the domain (xr-masters.com) as the referer.
        // If we use no-referrer, YouTube cannot verify the embed for some videos
        // and throws "video player configuration error" (even the thumbnail fails to load).
        + `referrerpolicy="origin" allowfullscreen `
        + `allow="autoplay; encrypted-media; picture-in-picture"></iframe></div>${cap}</figure>`;
    }
    case "gallery": {
      const imgs = (Array.isArray(p.images) ? p.images : []).filter((im) => imgSrc(im && im.src));
      if (!imgs.length) return `<div class="xb-empty${vis}"${sa}>Add images for the gallery</div>`;
      const n = ["2", "3", "4"].includes(p.cols) ? p.cols : "3";
      const cells = imgs.map((im) => {
        const cap = im.caption ? `<figcaption class="xb-caption">${esc(im.caption)}</figcaption>` : "";
        return `<figure class="xb-g-item"><img src="${esc(imgSrc(im.src))}" alt="${esc(im.alt)}" loading="lazy">${cap}</figure>`;
      }).join("");
      return `<div class="xb-gallery xb-gallery-${n}${vis}"${sa}>${cells}</div>`;
    }
    case "slider": {
      const sl = (Array.isArray(p.slides) ? p.slides : []).filter((s) => imgSrc(s && s.src));
      if (!sl.length) return `<div class="xb-empty${vis}"${sa}>Add images for the slider</div>`;
      const slides = sl.map((s) => {
        const cap = s.caption ? `<div class="xb-slide-cap">${esc(s.caption)}</div>` : "";
        return `<div class="xb-slide"><img src="${esc(imgSrc(s.src))}" alt="${esc(s.alt)}" loading="lazy">${cap}</div>`;
      }).join("");
      const dots = p.dots ? `<div class="xb-dots">${sl.map(() => '<span class="xb-dot"></span>').join("")}</div>` : "";
      return `<div class="xb-slider${vis}"${sa} data-autoplay="${p.autoplay ? 1 : 0}">`
        + `<div class="xb-slides">${slides}</div>${dots}</div>`;
    }
    case "callout": {
      const ic = p.icon ? `<span class="xb-callout-ic" aria-hidden="true">${esc(p.icon)}</span>` : "";
      return `<div class="xb-callout${vis}"${sa}>${ic}<div class="xb-callout-body">${rich(p, false)}</div></div>`;
    }
    case "bubble": {
      const shape = ["round", "speech", "box"].includes(p.shape) ? p.shape : "speech";
      const tail = ["left", "right", "bottom", "none"].includes(p.tail) ? p.tail : "left";
      return `<div class="xb-bubble xb-bubble--${shape} xb-tail--${tail}${vis}"${sa}>${rich(p, true)}</div>`;
    }
    case "columns": {
      const children = Array.isArray(p.children) ? p.children : [];
      const cols = children.map((col) =>
        `<div class="xb-col">${(Array.isArray(col) ? col : []).map((b) => renderBlock(b, ctx)).join("")}</div>`).join("");
      return `<div class="xb-cols xb-cols-${children.length || 2}${vis}"${sa}>${cols}</div>`;
    }
    case "postlist": {
      const src = ["news", "projects", "all"].includes(p.source) ? p.source : "news";
      const n = Math.max(1, Math.min(Number(p.count) || 3, 24));
      const cols = ["1", "2", "3"].includes(p.columns) ? p.columns : "3";
      const posts = ctx && Array.isArray(ctx.posts) ? ctx.posts : null;
      if (!posts) return `<div class="xb-empty${vis}"${sa}>Blog/news list — shows the latest ${n} posts when published</div>`;
      const items = posts.filter((x) => src === "all" || x.category === src).slice(0, n);
      if (!items.length) return `<div class="xb-empty${vis}"${sa}>No posts in this source</div>`;
      const cards = items.map((x) => {
        const url = safeUrl(x.url || "") || "#";
        const img = x.cover ? `<img src="${esc(rootSrc(x.cover))}" alt="" loading="lazy">` : "";
        return `<a class="xb-post" href="${esc(url)}">${img}`
          + `<span class="xb-post-t">${esc(x.title || x.slug || "")}</span></a>`;
      }).join("");
      return `<div class="xb-postlist xb-postlist-${cols}${vis}"${sa}>${cards}</div>`;
    }
    case "divider":
      return `<hr class="xb-divider${vis}"${sa}>`;
    case "spacer": {
      const h = px(p.height, 1, 600) || "40px";
      return `<div class="xb-spacer${vis}" style="height:${h}"></div>`;
    }
    default:
      return `<div class="xb-empty">Unknown block: ${esc(String(type))}</div>`;
  }
}

// Unfilled block: a placeholder is shown in the editor but it must NOT be printed
// on the LIVE page (otherwise editor strings like "Enter a valid YouTube/Vimeo link"
// would appear on the live site). This check is necessary because the initial
// template opens with empty blocks.
export function isEmptyBlock(b) {
  if (!b || typeof b !== "object") return true;
  const p = b.props || {};
  const hasText = () =>
    richToText(p.html != null && p.html !== "" ? p.html : (p.text ?? p.items ?? "")).trim() !== "";
  switch (b.type) {
    case "title": case "heading": case "teaser": case "text":
    case "quote": case "callout": case "bubble": case "list": case "button":
      return !hasText();
    case "image": return !imgSrc(p.src);
    case "youtube": return !videoEmbed(p.url);
    case "gallery":
      return !(Array.isArray(p.images) && p.images.some((im) => im && imgSrc(im.src)));
    case "slider":
      return !(Array.isArray(p.slides) && p.slides.some((s) => s && imgSrc(s.src)));
    default: return false;        // divider/spacer/columns/postlist: not considered empty
  }
}

// SAME layout in all categories: blocks stack top-to-bottom in DOM order. (The
// Solutions-specific "free canvas" was removed -- the user wanted the same layout
// as the blog panel; the banner and three templates remain. The props.pos field in
// old records is now ignored; data is not deleted.)
export function renderBlocks(blocks, ctx) {
  const list = Array.isArray(blocks) ? blocks : [];
  return `<div class="xb-page">${list.map((x) => renderBlock(x, ctx)).join("")}</div>`;
}

// Shared base style so the canvas and the published page look IDENTICAL.
// builder.js injects this into the panel as a <style> tag; also embedded at publish time.
export function pageCss({ editor = false } = {}) {
  // Block outlines (black border) are shown ONLY in the panel editor so it is clear
  // which block is where. The published site and preview have NO outlines.
  const editBorders = editor
    ? `.xb-page>*{border:1.5px solid #1a1a1a;}.xb-page>.xb-cols{border:0;}.xb-col>*{border:1.5px solid #1a1a1a;}`
    : "";
  return `${editBorders}
.xb-page{font-family:Roboto,"Helvetica Neue",Arial,sans-serif;color:#2b2f31;line-height:1.7;font-size:17px;}
/* SPACING BETWEEN BLOCKS -- SINGLE STANDARD (10px). Previously edges were
   colliding: the block's own 10px + the heading's 24px top margin + the
   WordPress THEME's p margin (~25px) because we had no rule for <p>/<ul>
   inside a block. The result was overly wide gaps. Now p/ul/ol inside the
   body also use the same 10px (our <style> comes AFTER the theme CSS inside
   the content, so it wins). Block that needs more space: use Margin top/bottom
   in the Advanced tab. */
.xb-page>*{margin:0 0 10px;padding:2px 16px;}
.xb-page>.xb-cols{border:0;padding:0;}
.xb-col>*{padding:14px 16px;}
.xb-page>*:first-child{margin-top:0;}
.xb-page p,.xb-page ul,.xb-page ol{margin:0 0 10px;}
.xb-page p:last-child,.xb-page ul:last-child,.xb-page ol:last-child{margin-bottom:0;}
/* LINKS ARE ALWAYS BLUE. In content pasted from Word, link text typically arrives
   inside a <span> with its own INLINE color (e.g. dark grey) which overrides the
   link color -> the link looked like plain text. Only !important can beat an inline
   style; that's why the link AND all elements inside it are forced blue. */
.xb-page a:not(.xb-button):not(.xb-post),
.xb-page a:not(.xb-button):not(.xb-post) *{color:#0068A3!important;}
.xb-page a:not(.xb-button):not(.xb-post){text-decoration:underline;text-underline-offset:2px;text-decoration-thickness:1px;}
.xb-page a:not(.xb-button):not(.xb-post):hover,
.xb-page a:not(.xb-button):not(.xb-post):hover *{color:#004165!important;}
.xb-heading{font-weight:700;line-height:1.18;color:#004165;margin:16px 0 6px;letter-spacing:-.01em;}
.xb-heading:first-child{margin-top:0;}
h1.xb-heading{font-size:38px;letter-spacing:-.02em;}
h2.xb-heading{font-size:28px;}
h3.xb-heading{font-size:21px;}
h4.xb-heading{font-size:17px;letter-spacing:0;}
.xb-text{font-size:17px;}
/* FREE CANVAS (solutions): blocks stay where they were placed in the editor.
   Positions are percentages so they scale proportionally with width.
   Below 860px: absolute positioning is released -> DOM order, stacked (mobile). */



@media(max-width:860px){


width:auto!important;margin:0 0 18px;}
}
/* Plain h2/h3/h4 written INSIDE a text/teaser block (pasted from Word):
   they arrived without a class so they were unstyled -> give them a sub-HEADING
   appearance. :not(.xb-heading) prevents overriding the Heading block's own rules;
   the author's inline style always wins over these. */
.xb-page h2:not(.xb-heading),.xb-page h3:not(.xb-heading),.xb-page h4:not(.xb-heading){
font-weight:700;line-height:1.18;color:#004165;margin:16px 0 6px;letter-spacing:-.01em;}
.xb-page>*>h2:first-child,.xb-page>*>h3:first-child,.xb-page>*>h4:first-child{margin-top:0;}
.xb-page h2:not(.xb-heading){font-size:28px;}
.xb-page h3:not(.xb-heading){font-size:21px;}
.xb-page h4:not(.xb-heading){font-size:17px;letter-spacing:0;}
.xb-teaser{font-size:19px;line-height:1.5;color:#49606f;font-weight:500;margin:0 0 10px;}
.xb-teaser:first-child{margin-top:0;}
.xb-quote{border-left:3px solid #FE4F06;padding:2px 0 2px 18px;font-size:20px;line-height:1.5;font-style:italic;color:#334049;}
.xb-quote-cite{display:block;margin-top:8px;font-style:normal;font-size:14px;font-weight:600;color:#0068A3;}
.xb-list{padding-left:22px;}.xb-list li{margin:6px 0;}
.xb-button-wrap{display:block;}
.xb-button{display:inline-block;background:#0068A3;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;transition:background .15s;}
.xb-button:hover{background:#004165;}
.xb-image{margin:0 0 10px;}.xb-img{max-width:100%;height:auto;display:block;border-radius:8px;}
.xb-caption{font-size:13px;color:#7A7A7A;margin-top:8px;text-align:center;}
.xb-video-frame{position:relative;width:100%;height:0;overflow:hidden;border-radius:8px;background:#000;}
.xb-video-frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0;}
.xb-callout{display:flex;gap:12px;background:#eef7fc;border:1px solid #cfe6f4;border-left:4px solid #0068A3;border-radius:8px;padding:14px 16px;}
.xb-callout-ic{font-size:22px;line-height:1.2;}
.xb-bubble{display:inline-block;position:relative;background:#6EC1E4;color:#06384f;padding:14px 18px;max-width:100%;}
.xb-bubble--round{border-radius:40px;}
.xb-bubble--speech{border-radius:16px;}
.xb-bubble--box{border-radius:4px;}
.xb-bubble.xb-tail--left::after{content:"";position:absolute;left:-10px;top:16px;border:8px solid transparent;border-right-color:#6EC1E4;}
.xb-bubble.xb-tail--right::after{content:"";position:absolute;right:-10px;top:16px;border:8px solid transparent;border-left-color:#6EC1E4;}
.xb-bubble.xb-tail--bottom::after{content:"";position:absolute;left:24px;bottom:-10px;border:8px solid transparent;border-top-color:#6EC1E4;}
.xb-gallery{display:grid;gap:10px;}
.xb-gallery-2{grid-template-columns:repeat(2,1fr);}
.xb-gallery-3{grid-template-columns:repeat(3,1fr);}
.xb-gallery-4{grid-template-columns:repeat(4,1fr);}
.xb-g-item{margin:0;}
.xb-g-item img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:6px;display:block;}
@media(max-width:860px){.xb-gallery-3,.xb-gallery-4{grid-template-columns:repeat(2,1fr);}}
.xb-slider{position:relative;}
.xb-slides{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:10px;-webkit-overflow-scrolling:touch;}
.xb-slide{flex:0 0 100%;scroll-snap-align:center;position:relative;}
.xb-slide img{width:100%;max-height:460px;object-fit:cover;border-radius:8px;display:block;}
.xb-slide-cap{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.65));color:#fff;padding:12px 16px;}
.xb-dots{display:flex;justify-content:center;gap:6px;margin-top:8px;}
.xb-dot{width:8px;height:8px;border-radius:50%;background:#c3d2db;}
.xb-cols{display:flex;gap:16px;}
.xb-col{flex:1;min-width:0;}
.xb-col>*:last-child{margin-bottom:0;}
@media(max-width:860px){.xb-cols{flex-direction:column;}}
.xb-postlist{display:grid;gap:16px;}
.xb-postlist-1{grid-template-columns:1fr;}
.xb-postlist-2{grid-template-columns:repeat(2,1fr);}
.xb-postlist-3{grid-template-columns:repeat(3,1fr);}
.xb-post{display:block;text-decoration:none;color:inherit;border:1px solid #e3e8eb;border-radius:8px;overflow:hidden;background:#fff;}
.xb-post img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;}
.xb-post-t{display:block;padding:10px 12px;font-weight:600;font-size:15px;color:#004165;}
@media(max-width:860px){.xb-postlist-2,.xb-postlist-3{grid-template-columns:1fr;}}
.xb-divider{border:0;border-top:1.5px solid #1a1a1a;padding:0;}
.xb-spacer{padding:0 !important;}
.xb-empty{border:1px dashed #b9c6ce;border-radius:8px;padding:18px;text-align:center;color:#7A7A7A;background:#f6f9fb;}
@media(max-width:860px){h1.xb-heading{font-size:30px;}h2.xb-heading{font-size:24px;}}
.xb-hide-desktop{display:none;}
@media(max-width:860px){.xb-hide-desktop{display:revert;}.xb-hide-mobile{display:none;}}
`.trim();
}
