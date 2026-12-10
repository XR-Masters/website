// Gorsel sayfa olusturucunun PAYLASILAN cekirdegi: JSON blok agacini GUVENLI
// HTML'e cevirir. Hem tarayicida (canli canvas) hem sunucuda (yayinlama) AYNI
// kod calisir -> canvas'ta gordugun, yayinlanan sayfadir.
//
// Guvenlik (F4): kullanicidan gelen hicbir ham HTML gecmez. Metin escape edilir;
// sadece bizim urettigimiz etiketler cikar. Stil degerleri bir allowlist'ten
// gecer (url(), expression, javascript: imkansiz). Link/gorsel/video URL'leri
// sema allowlist'inden gecer; video ID'si KATI regex ile dogrulanir.
//
// Bagimlilik YOK: saf ES modulu, Node 18+ ve tarayicida calisir (F13).

import { sanitizeRich, richToText, firstSentences } from "./richtext.js";

// ---------- kacirma ----------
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
  if (s.startsWith("//")) return null;      // protokol-goreli //evil.com engelli
  return s;                                  // goreli yol / capa
}

// Kok-mutlak asset yolu. http(s) ve zaten "/" ile baslayanlar oldugu gibi.
function rootSrc(s) {
  const v = String(s || "");
  if (!v) return "";
  if (/^https?:\/\//i.test(v) || v.startsWith("/")) return v;
  return "/" + v.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// Gorsel src: once sema dogrula (javascript: vb. at), sonra kok-mutlak yap.
// "assets/blog/x.webp" -> "/assets/blog/x.webp" (hem editorde hem canli sitede calisir).
function imgSrc(s) {
  const u = safeUrl(s);
  return u ? rootSrc(u) : null;
}

// Kapak yoksa haber karti + og:image govdedeki ILK fotografa dussun diye:
// bloklari (ic ice kolonlar dahil) SIRAYLA tarar, ilk gecerli gorselin src'sini
// kapak bicimine cevirir ("assets/blog/x.webp" - bassiz; harici http oldugu gibi).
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

// Govdenin ilk GERCEK metnini (ilk 3-4 cumle) dondurur: teaser elle girilmemisse
// WordPress excerpt gibi kullanilir. HEADING bloklari ATLANIR -- istenen sey
// projenin basligi degil, govde metni. Metin tasiyan bloklari (kolonlar dahil)
// SIRAYLA toplar, sonra firstSentences ile kirpar.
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
    // Metin blogunun ICINDEKI h1-h6 (Word'den yapistirilmis ara basliklar) teaser'a
    // girmemeli: teaser basligi degil GOVDE metnini cekmeli.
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

// Teaser blogunun duz metni (kolonlar dahil ilk teaser blogu). Varsa ana sayfa/
// liste kartlarindaki ozet SADECE buradan gelir; govde metnine bakilmaz.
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
    // Kart alanina sigsin diye ust sinir; cumle kirpma YOK (yazar ne yazdiysa o).
    if (t) return t.length <= 500 ? t : t.slice(0, 497).trimEnd() + "...";
  }
  return "";
}

// Govdenin ILK blogu, post basligini (neredeyse) birebir tekrarlayan bir heading
// ise: onu govdeden CIKAR ve bicimli HTML'ini dondur. Cagiran taraf bunu sablonun
// BASLIK (H1) yuvasina basar. Boylece (a) baslik iki kez cikmaz, (b) yazar bu
// heading blogunu panelde bicimlendirerek BASLIGIN fontunu/rengini/boyutunu
// degistirebilir (sablondaki H1 duz metindi, hic stil almiyordu).
// Yalnizca ILK blok ve yalnizca baslikla eslesirse devreye girer.
// title/heading'in yaninda TEXT de kabul edilir: yazarlar basligi sik sik normal
// metin blogunda (buyutulmus/kalin span'larla) yaziyor -> o da baslik sayilir,
// yoksa sayfada baslik IKI kez cikiyordu (sablon H1 + govdedeki metin blogu).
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
      // Baslik yuvasina SATIR-ICI (inlineOnly) temizlenmis HTML girer: p/h2/li gibi
      // blok etiketleri H1 icine girmez, stiller beyaz listeden gecer (F4).
      const html = raw != null ? sanitizeRich(raw, { inlineOnly: true }) : esc(text);
      return { blocks: list.slice(1), titleHtml: html };
    }
  }
  return { blocks: list, titleHtml: null };
}

// ---------- kucuk, guvenli satir-ici bicimlendirme ----------
// Once TUM metin escape edilir (etiket enjeksiyonu imkansiz), sonra yalnizca
// **kalin**, *egik*, [metin](url) ve satir sonu bizim etiketlerimize cevrilir.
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

// Metin tasiyan bloklar: Word tarzi zengin HTML varsa (props.html) onu KATI
// beyaz listeden gecirip bas; yoksa duz metin + mini-markdown (geriye donuk).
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

// Video kapak/thumbnail'i: foto yoksa haber karti + og:image bunu kullanabilsin.
// YouTube mqdefault = 16:9, siyah bant YOK, her video icin her zaman vardir.
// Vimeo'nun tahmin edilebilir thumbnail URL'i yok (API gerek) -> null.
export function videoThumb(url) {
  const m = YT_ID.exec(String(url ?? ""));
  return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
}

// Bloklari (kolonlar dahil) sirayla tarar, ilk YouTube blogunun thumbnail'ini
// dondurur. firstImageSrc foto bulamazsa kapak icin buna dusulur.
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

// ---------- stil allowlist'i ----------
// Sadece bu anahtarlar; her biri kendi dogrulamasindan gecer. Gecersiz deger
// sessizce atlanir. Hicbir deger url()/expression/; iceremez.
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

// style nesnesi -> guvenli "a:b;c:d" dizesi
export function styleString(style = {}) {
  const out = [];
  // val yalnizca gecerli bir deger (dogrulamadan gecmis dize) ise eklenir;
  // eksik alanlar null/false dondurur ve atlanir.
  const push = (prop, val) => { if (val) out.push(`${prop}:${val}`); };
  push("color", style.color && colorVal(style.color));
  push("background-color", style.background && colorVal(style.background));
  if (ALIGN.has(style.align)) push("text-align", style.align);
  push("font-size", style.fontSize != null && px(style.fontSize, 8, 200));
  push("padding", style.padding != null && px(style.padding, 0, 400));
  push("margin-top", style.marginTop != null && px(style.marginTop, 0, 400));
  push("margin-bottom", style.marginBottom != null && px(style.marginBottom, 0, 400));
  push("border-radius", style.radius != null && px(style.radius, 0, 200));
  // tutamacla boyutlandirma: genislik/yukseklik (px)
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

// ---------- blok tipi tanimlari (semaya dayali ayarlar) ----------
// fields -> ayar panelinde "Icerik" sekmesini uretir. Her tipin STIL ve
// GELISMIS sekmeleri ortaktir (asagidaki STYLE_FIELDS).
export const CATEGORIES = [
  { key: "layout", label: "Layout" },
  { key: "text", label: "Text" },
  { key: "media", label: "Media" },
  { key: "interactive", label: "Interactive" },
];

export const TYPES = {
  // Sayfa basligi: govdenin EN BASINA konur ve metni post basligiyla ayni olursa
  // sablonun H1'ine (entry-title) tasinir -> baslik tek cikar ve BICIMI (font,
  // boyut, renk) buradan degistirilebilir. Render yolu heading ile ayni.
  title: {
    label: "Title", cat: "text", icon: "T", inlineEdit: "text",
    fields: [
      { k: "text", type: "text", label: "Title text", def: "Page title" },
      { k: "level", type: "select", label: "Level", opts: ["h1", "h2"], def: "h1" },
    ],
  },
  // Teaser: basligin ALTINDAKI kisa ozet (alt baslik). Sayfada basilir VE
  // ana sayfa/liste kartlarindaki o kucuk parca BURADAN alinir. Teaser blogu
  // varsa govde metnine HIC bakilmaz (teaser'in tek kaynagi bu blok).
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
  // Govde ARA basliklari icin (bolum basliklari). Palet sirasi: Title, Teaser, Text.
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
    // Palette'ten gizli: liste artik Text blogunun ici (rtbar liste butonlari).
    // Tip korunuyor ki eski list bloklari render/edit edilebilsin (geriye donuk).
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

// Her blokta ortak STIL ve GELISMIS alanlari.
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

// Yeni blok: varsayilan props.
export function defaultProps(type) {
  const t = TYPES[type];
  if (!t) throw new Error(`Bilinmeyen blok tipi: ${type}`);
  const props = { style: {} };
  for (const f of t.fields) props[f.k] = f.def ?? "";
  // kolonlar: her kolon kendi blok dizisi (tek seviye nesting)
  if (type === "columns") props.children = [[], []];
  if (type === "gallery") props.images = [];
  if (type === "slider") props.slides = [];
  return props;
}

// ---------- blok -> HTML ----------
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
    // title: ayri palet ogesi, AYNI render (varsayilan seviye h1).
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
      // Yeni: satir-ici zengin duzenleme -> props.html (<li>..</li>). Eski bloklar:
      // props.items (satir basina bir oge) -> geriye donuk uretim.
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
        // referrerpolicy=origin: domeini (xr-masters.com) referer olarak gonderir.
        // no-referrer kullanirsak YouTube bazi videolarda gomulemeyi dogrulayamaz
        // ve "video player configuration error" verir (thumbnail bile gelmez).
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

// Doldurulmamis blok: editorde yer tutucu gosterilir ama YAYINDA basilmamalidir
// (yoksa canli sayfada "Enter a valid YouTube/Vimeo link" gibi editor yazilari
// cikar). Baslangic sablonu bos bloklarla acildigi icin bu sart.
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
    default: return false;        // divider/spacer/columns/postlist: bos sayilmaz
  }
}

// SERBEST TUVAL (solutions): bloklar alt alta DEGIL, editorde surüklendikleri
// yerde durur. Konum editorde 1200px'lik tasarim genisligine gore px olarak
// saklanir (props.pos = {x,y,w,h}) ve burada YUZDEye cevrilir -> sayfa
// genisligi degisince duzen orantili kalir, JS gerekmez.
// Dar ekranda (<=860px) mutlak konum BIRAKILIR: bloklar DOM sirasiyla alt alta
// dizilir, boylece telefonda okunur kalir.
export const DESIGN_W = 1200;

// Editordeki tuvalin UST kismini sablonun mavi banner'i (onizleme) kaplar ve
// bloklar onun ALTINDAN baslar. Yayinlanan sayfada banner ZATEN ayri bir bolum
// olarak basiliyor; blok Y'leri oldugu gibi aktarilinca icerikten once ~210px
// BOS BEYAZ alan kaliyordu (bkz. DEBUG-PICS). Yayinda bu kadarini geri aliriz.
export const HERO_H = 210;

function freeStyle(pos, offsetY = 0) {
  const x = ((pos.x || 0) / DESIGN_W) * 100;
  const w = ((pos.w || DESIGN_W / 2) / DESIGN_W) * 100;
  const y = Math.max(0, Math.round((pos.y || 0) - offsetY));
  return `left:${x.toFixed(3)}%;top:${y}px;width:${w.toFixed(3)}%`;
}

export function canvasHeight(blocks, offsetY = 0) {
  let max = 0;
  for (const b of (Array.isArray(blocks) ? blocks : [])) {
    const p = b && b.props && b.props.pos;
    if (p) max = Math.max(max, (Number(p.y) || 0) + (Number(p.h) || 0));
  }
  return max ? Math.max(0, Math.round(max + 40 - offsetY)) : 0;
}

export function renderBlocks(blocks, ctx) {
  const list = Array.isArray(blocks) ? blocks : [];
  if (ctx && ctx.free) {
    const off = Number(ctx.offsetY) || 0;
    const h = canvasHeight(list, off);
    const items = list.map((b) => {
      const pos = b && b.props && b.props.pos;
      const inner = renderBlock(b, ctx);
      return pos
        ? `<div class="xb-abs" style="${freeStyle(pos, off)}">${inner}</div>`
        : `<div class="xb-abs xb-abs-flow">${inner}</div>`;
    }).join("");
    return `<div class="xb-page xb-canvas" style="height:${h}px">${items}</div>`;
  }
  return `<div class="xb-page">${list.map((b) => renderBlock(b, ctx)).join("")}</div>`;
}

// Hem canvas hem yayinlanan sayfa AYNI gorunmesi icin ortak temel stil.
// builder.js bunu panele <style> olarak enjekte eder; yayinlamada da gomulur.
export function pageCss({ editor = false } = {}) {
  // Blok cercevesi (siyah border) SADECE panel editorunde gorunur; hangi blok
  // nerede belli olsun diye. Yayinlanan sitede ve onizlemede cerceve YOK.
  const editBorders = editor
    ? `.xb-page>*{border:1.5px solid #1a1a1a;}.xb-page>.xb-cols{border:0;}.xb-col>*{border:1.5px solid #1a1a1a;}`
    : "";
  return `${editBorders}
.xb-page{font-family:Roboto,"Helvetica Neue",Arial,sans-serif;color:#2b2f31;line-height:1.7;font-size:17px;}
/* BLOK ARASI BOSLUK -- TEK STANDART (10px). Daha once ucu uc uste biniyordu:
   blogun kendi 10px'i + basligin 24px ust bosluk + blok ICINDEKI <p>/<ul> icin
   kuralimiz olmadigi icin WordPress TEMASININ p margin'i (~25px). Sonuc cok
   acik araliklardi. Artik govde icindeki p/ul/ol da ayni 10px'i kullanir
   (bizim <style> icerigin icinde, tema CSS'inden SONRA geldigi icin kazanir).
   Daha fazla bosluk isteyen blok: Advanced sekmesindeki Margin top/bottom. */
.xb-page>*{margin:0 0 10px;padding:2px 16px;}
.xb-page>.xb-cols{border:0;padding:0;}
.xb-col>*{padding:14px 16px;}
.xb-page>*:first-child{margin-top:0;}
.xb-page p,.xb-page ul,.xb-page ol{margin:0 0 10px;}
.xb-page p:last-child,.xb-page ul:last-child,.xb-page ol:last-child{margin-bottom:0;}
/* LINKLER HER ZAMAN MAVI. Word'den yapistirilan icerikte link metni genelde
   kendi INLINE rengi olan bir <span> icinde geliyor (orn. koyu gri) ve linkin
   rengini eziyordu -> link duz metin gibi gorunuyordu. Inline style'i yalnizca
   !important gecebilir; bu yuzden link ve ICINDEKI tum ogeler zorla mavi. */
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
/* SERBEST TUVAL (solutions): bloklar editorde birakildiklari yerde durur.
   Konumlar yuzde oldugu icin genislikle birlikte orantili olcekler.
   860px alti: mutlak konum birakilir -> DOM sirasiyla alt alta (telefon). */
.xb-canvas{position:relative;width:100%;max-width:1200px;margin:0 auto;}
.xb-canvas>.xb-abs{position:absolute;margin:0;}
.xb-canvas>.xb-abs-flow{position:static;margin:0 0 18px;}
@media(max-width:860px){
.xb-canvas{height:auto!important;}
.xb-canvas>.xb-abs{position:static!important;left:auto!important;top:auto!important;
width:auto!important;margin:0 0 18px;}
}
/* Metin/teaser blogunun ICINE yazilmis (Word'den yapistirilmis) duz h2/h3/h4:
   class'siz geldikleri icin bicimsiz kaliyordu -> ara BASLIK gorunumu verilir.
   :not(.xb-heading) ile Heading blogunun kendi kurallari ezilmez; yazarin
   satir-ici (inline) stili her zaman bunlari gecer. */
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
