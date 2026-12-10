// Markdown -> gercek site sablonuyla doldurulmus HTML sayfa.
// Iki kategori destekler: news (WordPress temasi) ve projects (Elementor).

import { escapeHtml, renderMarkdown, toPlainText } from "./sanitize.js";
import { assertSafeSlug } from "./slug.js";
import { getType, underType } from "./content-types.js";
import { renderBlocks, pageCss, firstImageSrc, firstVideoThumb, videoThumb, firstText, takeTitleHeading, teaserBlockText, isEmptyBlock } from "./blocks.js";
import { firstSentences } from "./richtext.js";
import { solutionHeroCss, solutionImage, solutionLayout } from "./solution-hero.js";

// Mutlak adresler (canonical, og:url, og:image) buradan uretilir. Site henuz
// kendi alan adina gecmediyse PUBLIC_URL ile gecerli adres verilir; yoksa
// paylasilan baglantinin gorseli ESKI alan adindan istenir ve 404 doner
// (WhatsApp/LinkedIn onizlemesi bos cikiyordu).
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

// Slug'dan tureyen kararli id.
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

// Kapak: sayfada kok-mutlak yol ('/wp-content/...'), og:image icin tam URL
// (sosyal tarayicilar goreli yolu okumaz).
//
// Not: eskiden burada '../../' vardi. Haberler artik kokte (derinlik 1),
// projeler bir klasor altinda (derinlik 2); sabit bir '../' sayisi ikisine
// birden uymaz. Kok-mutlak yol derinlikten bagimsizdir.
function coverPaths(cover) {
  if (!cover) return null;
  const s = String(cover);
  // Harici tam URL (or. YouTube thumbnail, eski WP kapagi): oldugu gibi kullan,
  // basina SITE_URL EKLEME (yoksa https://site/https://... bozuk olur).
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

// Paylasilan JSON-LD grafigini posta gore yamalar.
// Not: BreadcrumbList ve author ust seviyede DEGIL, WebPage'in icinde.
// Grafige yeni alan EKLEMIYORUZ; SEO eklentisinin urettigi sekle sadik kaliyoruz.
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

// JSON-LD <script> blogunun ICINE gomulur. JSON.stringify '<' ve '>'
// kacirmaz; baslikta '</script>' varsa bloktan cikip XSS olur.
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

// Virgulle ayrilmis frontmatter alanini diziye cevir. Frontmatter duz kalir
// (F16: liste yok); coklu deger tek string olarak yazilir, burada bolunur.
function parseList(value) {
  if (!value) return [];
  return String(value).split(",").map((s) => s.trim()).filter(Boolean);
}

// Asset yolu -> sayfada kullanilacak src. Panelden gelenler kok-mutlak
// (assets/...), disaridan tam URL de olabilir. listing.js'teki coverSrc ile
// ayni mantik.
function assetSrc(s) {
  const v = String(s);
  if (/^https?:\/\//i.test(v)) return v;
  return "/" + v.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// T2: galeri govdenin EN ALTINA gelir. Ilk gorsel 'cover' olarak ayri kalir
// (og:image ve /news/ karti onu kullanir); galeri kalan gorsellerdir.
function renderGallery(value) {
  const items = parseList(value);
  if (!items.length) return "";
  const figs = items.map((src) =>
    `<figure class="xrm-gallery-item">`
    + `<img src="${escapeHtml(assetSrc(src))}" alt="" loading="lazy"></figure>`).join("");
  return `\n<div class="xrm-gallery">${figs}</div>`;
}

// T3: yalniz basina (kendi paragrafinda) yazilan YouTube/Vimeo linkini gomulu
// oynaticiya cevir. Donusumu sanitize.js DEGIL burada yapiyoruz: sanitize tum
// ham HTML'i kacirir, oynatici <iframe> ancak guvenilir sablon ciktisina
// eklenebilir. Guvenlik: ham linki URL'ye gommuyoruz; once KATI bir regex ile
// 11 karakterlik YouTube ID'sini / sayisal Vimeo ID'sini cikarip dogruluyoruz,
// URL'yi yalnizca o ID'den kuruyoruz (enjeksiyon savunmasi).
const YT_ID = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|watch\?(?:[^"]*&(?:amp;)?)?v=))([A-Za-z0-9_-]{11})/i;
const VIMEO_ID = /(?:player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/i;
// marked bir linki tek basina paragrafa koyunca: <p><a ...>...</a></p>.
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
    if (!src) return whole;                 // normal link: oldugu gibi birak
    return `<div class="xrm-video"><iframe src="${src}" title="Video" `
      // referrerpolicy=origin: no-referrer, YouTube'da "video player
      // configuration error"a yol aciyordu (bkz. blocks.js youtube blogu).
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
  // Foto kapak yoksa ama kapak VIDEO'su varsa: karti/og:image'i video
  // thumbnail'ine dusur (kullanici foto yuklemeden de thumbnail gorsun).
  if (!cover && data.video) cover = videoThumb(data.video);
  const format = data.video ? "video" : "standard";
  const postId = postIdFor(slug);
  const url = postUrl(slug, type.key);

  // Govde iki bicimde: blok editoru (JSON) veya eski markdown. Blok govde ayni
  // GUVENLI renderer'dan gecer ve gercek sablona gomulur (site ile 1:1).
  let contentHtml;
  let blocks = [];
  // Sayfadaki H1: varsayilan duz (escape) baslik; govdedeki ilk heading basligi
  // tekrarliyorsa onun BICIMLI hali (asagida) gecer. <title>/og/JSON-LD her zaman
  // duz metin basligi kullanir (SEO bozulmaz).
  let titleHtml = escapeHtml(title);
  if (data.editor === "blocks") {
    let parsed;
    try { parsed = JSON.parse(body); } catch { throw new Error(`${slug}: blocks are not valid JSON`); }
    blocks = Array.isArray(parsed) ? parsed : (parsed && parsed.blocks) || [];
    // Govdedeki ilk heading basligi tekrarliyorsa: govdeden cikar, bicimini
    // (font/renk/boyut) BASLIK yuvasina tasi -> cift baslik yok, baslik bicimlenebilir.
    //
    const t = takeTitleHeading(blocks, data.title);
    blocks = t.blocks;
    if (t.titleHtml) titleHtml = t.titleHtml;
    // Kapak (thumbnail) yoksa govdedeki ILK fotografa dus: haber karti + og:image
    // onu kullanir. Ayri thumbnail yuklendiyse ona dokunmayiz.
    if (!cover) cover = firstImageSrc(blocks);
    // Hala yoksa: govdedeki ILK YouTube blogunun thumbnail'ini kapak yap.
    if (!cover) cover = firstVideoThumb(blocks);
    // blok stilleri icerige gomulur (sablon .xb-* bilmiyor); canvas ile ayni gorunum
    // Doldurulmamis bloklar YAYINDA atlanir (editor yer tutuculari canliya cikmasin;
    // baslangic sablonu bos bloklarla acilir). Editor canvas'i etkilenmez.
    let filled = blocks.filter((b) => !isEmptyBlock(b));
    if (!filled.length && type.key !== "solutions") throw new Error(`${slug}: all blocks are empty — fill in the content`);
    // Solutions: ozet artik BANNER'IN icinde basiliyor. Govdedeki ilk teaser
    // blogu ayni metni ikinci kez gostermesin diye cikarilir (veri silinmez,
    // panelde blok yerinde durur).
    if (type.key === "solutions") {
      const i = filled.findIndex((b) => b && b.type === "teaser");
      if (i !== -1) filled = filled.filter((_, n) => n !== i);
    }
    contentHtml = `<style>${pageCss()}</style>`
      + renderBlocks(filled);
  } else {
    contentHtml = renderMarkdown(body);
    if (!contentHtml.trim()) throw new Error(`${slug}: body is empty`);
    // T3: govdedeki YouTube/Vimeo linkini oynaticiya cevir (metnin arasinda).
    contentHtml = embedVideoLinks(contentHtml);
    // T2: galeri govdeden SONRA, en altta.
    contentHtml += renderGallery(data.gallery);
  }
  if (!contentHtml.trim()) throw new Error(`${slug}: body is empty`);

  // Teaser (liste/ana sayfa karti): elle girilmemisse govdenin ILK metnini al
  // (WordPress excerpt gibi). Blok govdede ilk metin blogu, markdown'da ilk paragraf.
  // Oncelik: (1) TEASER BLOGU varsa yalniz o, (2) elle girilen teaser alani,
  // (3) govdenin ilk 3-4 cumlesi. Teaser blogu govdede de basilir (alt baslik).
  let teaser = (data.editor === "blocks" ? teaserBlockText(blocks) : "").trim();
  if (!teaser) teaser = String(data.teaser ?? "").trim();
  if (!teaser) {
    teaser = data.editor === "blocks"
      ? firstText(blocks)
      // markdown: once basliklari (# ...) at, sonra ilk 3-4 cumleyi al.
      : firstSentences(toPlainText(String(body).replace(/^#{1,6}\s+.*$/gm, " "), 800));
  }
  teaser = teaser || null;

  // SEO aciklamasi: once elle girilen description, sonra teaser (artik govdeden
  // de turetildigi icin blok postlarda da bos kalmaz).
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
    // Solution sablonunun hero alani: kisa ozet + kapak gorseli (varsa).
    TEASER: escapeHtml(teaser || ""),
    // Paylasim karti gorseli: og:image ile AYNI (sablondaki sabit gorsel degil).
    TWITTER_IMAGE: cover
      ? `<meta name="twitter:image" content="${escapeHtml(coverPaths(cover).absolute)}">`
      : "",
    // Banner: basligin ALTINDA kisa ozet.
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

  // kategoriye ozel: news'te <article>, projects'te Elementor sarmalayici
  if (meta.articleClassRaw) {
    let a = subSlug(meta.articleClassRaw);
    if (!cover) a = a.replace(/\s*has-post-thumbnail\b/, "");
    values.ARTICLE_CLASS = escapeHtml(a);
  }
  if (meta.wrapperClassRaw) {
    values.WRAPPER_CLASS = escapeHtml(subSlug(meta.wrapperClassRaw));
  }

  // Sablonda gercekten bulunan placeholder'lari doldur.
  const needed = [...new Set(
    (template.match(/\{\{([A-Z_]+)\}\}/g) || []).map((s) => s.slice(2, -2)))];
  const missing = needed.filter((k) => !(k in values));
  if (missing.length) {
    throw new Error(`[${type.key}] deger uretilemeyen placeholder: ${missing.join(", ")}`);
  }

  let html = template;
  for (const key of needed) html = html.split(`{{${key}}}`).join(values[key]);

  const leftover = html.match(/\{\{[A-Z_]+\}\}/g);
  if (leftover) {
    throw new Error(`Doldurulmayan placeholder: ${[...new Set(leftover)].join(", ")}`);
  }

  return {
    html,
    entry: {
      slug, category: type.key, source: "new", id: postId, title, description,
      // teaser: liste kartinda gosterilen kisa ozet (elle girilmemisse govdeden turetilir).
      teaser,
      date: publishedIso, modified: modifiedIso,
      // Tam yayin damgasi (varsa): stack sirasi gune degil tam zamana gore.
      published: data.published ?? null,
      cover: cover ?? null,
      coverWidth: data.coverWidth ?? null,
      coverHeight: data.coverHeight ?? null,
      video: data.video ?? null,
      format,
      // T1: yerlesim etiketleri (featured/media/customer-success/mygeoverse).
      // URL'yi/sablonu ETKILEMEZ; postun hangi listelerde cikacagini belirler.
      sections: parseList(data.sections),
      // Carousel logosu. Panel yakalar + indekse tasir; anasayfa carousel'ine
      // basilmasi (T4) henuz yapilmadi.
      // ponytail: indekste duruyor, anasayfa render'i T4'te eklenecek.
      logo: data.logo ?? null,
      url: `/${underType(type, slug)}/`,
    },
  };
}
