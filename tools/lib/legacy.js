// Mevcut (WordPress'ten gelen) blog postlarinin metadata'sini HTML'den cikarir.
// Liste sayfasi, siralama ve "diger postlar" widget'lari bunu kullanir.

import fs from "node:fs";
import path from "node:path";

// Haberler sitenin kokunde (canli URL /<slug>/).
export const POSTS_DIR = "site";

const SHARED_CSS = new Set(["7", "4534", "4552", "4561", "6865", "10598"]);

function pick(html, re) {
  const m = re.exec(html);
  return m ? m[1] : null;
}

// HTML entity'lerini duz metne cevir (baslik alanlari icin).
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

// og:image eski WordPress sitesine MUTLAK URL ile yaziyordu
// (https://www.xr-masters.com/wp-content/...). Kartlar bu yuzden gorselleri
// DISARIDAN cekiyordu: eski site yavaslar/engellerse thumbnail'lar hic
// gorunmuyordu (Projects sayfasinda yasandi). Dosyalarin hepsi zaten
// site/wp-content altinda duruyor -> kendi alan adimizi kok-mutlak yola
// cevirip yerel kopyayi kullaniyoruz. Baska alan adlari oldugu gibi kalir.
const OWN_ORIGIN = /^https?:\/\/(?:www\.)?xr-masters\.com(\/.*)$/i;
export function localizeCover(url) {
  if (!url) return url;
  const m = OWN_ORIGIN.exec(String(url));
  return m ? m[1] : url;
}

// Cogu eski sayfanin og:image'i WordPress'in VARSAYILAN one cikan gorseli
// (cropped-XRM-Default-...). Kartlar bu yuzden hep ayni gri yer tutucuyu
// gosteriyordu ("thumbnail yok" gorunumu). Boyle durumlarda sayfanin ILK
// GERCEK icerik gorseline duseriz; logo/amblem/yer tutucu gorseller elenir.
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

// og:image yoksa VEYA varsayilan yer tutucu ise sayfanin kendi gorselini kullan.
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

// marker: body class'inda bulunmasi gereken isaret. Haberler sitenin kokunde
// normal sayfalarla yan yana durdugu icin gerekli ('single-post'); kendi
// klasorunde olan turlerde null gecilir.
//
// Varsayilan POSTS_DIR site koku oldugu icin varsayilan marker da
// 'single-post' olmali: suzme olmadan about-us, privacy-policy gibi normal
// sayfalar da blog postu sayilirdi.
export const DEFAULT_MARKER = "single-post";

export function buildLegacyIndex(dir = POSTS_DIR, { marker = DEFAULT_MARKER } = {}) {
  const out = [];
  for (const slug of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, slug, "index.html");
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, "utf8");
    // Yeni (bizim urettigimiz) postlari atla: onlar content/'ten gelir.
    if (html.includes('class="xrm-schema"')) continue;
    if (marker) {
      const bodyClass = /<body class="([^"]*)"/.exec(html);
      if (!bodyClass || !bodyClass[1].split(/\s+/).includes(marker)) continue;
    }
    out.push(parseLegacyPost(html, slug));
  }
  return out;
}

// En yeni once. Tarihi olmayanlar en sona.
//
// "published" tam yayin damgasidir (panel postunda ISO zaman); "date" sadece
// GUN. Ayni gun birden fazla featured/media/post olunca damga ile dogru
// "en yeni ustte" (stack) sirasi cikar; damgasiz legacy postlar gune gore.
// Sira: (1) GUN -> `date` alanindan (yazarin panelden degistirdigi deger),
// (2) ayni gun icinde `published` tam damgasi (yoksa date'in saati),
// (3) slug.
//
// Onemli: eskiden birincil anahtar `published || date` idi. `published` ilk
// yayinda konup DUZENLEMEDE KORUNDUGU icin panelden tarihi degistirmek sirayi
// HIC degistirmiyordu (10/11/12 tarihli postlardan birini 13 yapinca yine ayni
// yerde kaliyordu). Artik gun daima `date`'ten gelir -> tarih degisince post
// sirada hak ettigi yere tasinir; `published` yalniz AYNI GUN icinde ayirir.
function dayOf(p) {
  const raw = String(p.date || p.published || "");
  const t = Date.parse(raw.slice(0, 10));         // gun hassasiyeti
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
