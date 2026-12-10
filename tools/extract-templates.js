// Iki kategori icin template uretir: haberler (blog) ve projeler (xperiences).
//
// Bolgeler regex capalariyla bulunur. Capa bulunamazsa veya beklenenden farkli
// sayida eslesirse script DURUR; sessizce yanlis template uretmez.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const GEN = path.join("tools", "generated");
const SHARED_CSS = ["7", "4534", "4552", "4561", "6865", "10598"];

// --- kategori tanimlari ---
const TYPES = {
  news: {
    // Dosyalar site/news altinda toplandi; URL yine /<slug>/ (bkz. lib/paths.js).
    dir: path.join("site", "news"),
    // Kokte sayfalar da var; sadece blog postlarindan sablon cikarilir.
    requireBodyClass: "single-post",
    // WordPress temasi: entry-title / entry-content
    titleRe: /<h1 class="entry-title"[^>]*>[\s\S]*?<\/h1>/,
    titleOut: '<h1 class="entry-title" itemprop="headline">{{ENTRY_TITLE}}</h1>',
    contentOpenRe: /<section class="entry-content article-content" itemprop="text">/,
    contentEndRe: /<footer class="article-footer">/,
    contentCloseTag: "</section>",
    articleRe: /<article id="post-\d+" class="(wpbf-post-layout-default[^"]*)"/,
    articleOut: '<article id="post-{{POST_ID}}" class="{{ARTICLE_CLASS}}"',
  },
  // Solutions: sayfalar tamamen OZEL Elementor tasarimlari -- ortak bir
  // "baslik + icerik" yuvasi yok. Bu yuzden sablon, sayfanin KABUGUNU (head,
  // ust menu, footer) alir ve wp-post bolgesinin ICINI kendi solution
  // duzenimizle (hero + icerik) degistirir. Blog'dan tamamen ayri gorunum.
  solutions: {
    dir: path.join("site", "solutions"),
    requireBodyClass: "single-solution",
    region: /<div\s+data-elementor-type="wp-post"[^>]*>/,   // ici degistirilir
    titleRe: null, contentOpenRe: null, articleRe: null,
  },
  projects: {
    dir: path.join("site", "projects"),
    // Elementor: heading-title widget + theme-post-content widget
    titleRe: /<h1 class="elementor-heading-title elementor-size-default">[\s\S]*?<\/h1>/,
    titleOut: '<h1 class="elementor-heading-title elementor-size-default">{{ENTRY_TITLE}}</h1>',
    contentOpenRe: /<div class="elementor-element elementor-element-[0-9a-f]+ elementor-widget elementor-widget-theme-post-content"[^>]*>\s*<div class="elementor-widget-container">/,
    contentEndRe: /<\/div>\s*<\/div>/,
    contentCloseTag: null,          // ilk kapanisa kadar
    articleRe: null,                // Elementor sayfalarinda wpbf article yok
    // Elementor single-post sarmalayicisi post-<id> tasiyor; template id (7864)
    // paylasilan ve kalmali, ama post id per-post.
    wrapperRe: /(<div  data-elementor-type="single-post" data-elementor-id="\d+" class=")([^"]*)(")/,
    // Kaynak sayfanin (Castrol) hero gorseli sablona gomuluydu: her yeni proje
    // sayfasinda o foto cikiyordu. Image widget'inin icindeki <picture>/<img>
    // blogu {{HERO_IMAGE}} ile degistirilir -> her proje kendi kapagini gosterir.
    hero: true,
  },
};

// Solution sayfasinin KENDI duzeni (blog'dan tamamen ayri): koyu hero seridi
// (baslik + ozet + kapak gorseli) ve altinda genis icerik alani. Yazi tipi ve
// renkler sitenin kurumsal paletinden (#004165 / #0068A3 / #FE4F06).
const SOLUTION_LAYOUT = `
<style>
/* Solution sayfasi duzeni:
   USTTE mavi banner -> solda BASLIK, saginda GORSEL
   ALTINDA icerik    -> ara baslik, ozet (teaser) ve metin                   */
.xrm-sol-hero{background:linear-gradient(135deg,#013453 0%,#004165 55%,#0068A3 100%);color:#fff;padding:56px 24px 60px}
.xrm-sol-hero-in{max-width:1180px;margin:0 auto;display:flex;gap:48px;align-items:center;flex-wrap:wrap}
.xrm-sol-hero-text{flex:1 1 440px;min-width:300px;align-self:flex-start;padding-top:2px}
.xrm-sol-hero-teaser{margin:14px 0 0;font-size:19px;line-height:1.5;color:#d6e8f4;max-width:620px}
.xrm-sol-hero .xrm-sol-title{display:block;font-size:46px;line-height:1.1;
font-weight:800;margin:0;letter-spacing:-.02em;color:#fff}
.xrm-sol-hero-img{flex:1 1 400px;min-width:280px}
.xrm-sol-hero-img:empty{display:none}
.xrm-sol-hero-img img{width:100%;height:auto;border-radius:14px;display:block;box-shadow:0 18px 44px rgba(0,0,0,.28)}
.xrm-sol-body{max-width:860px;margin:0 auto;padding:52px 24px 76px;font-size:18px;line-height:1.8;color:#33424c}
.xrm-sol-body p{margin:0 0 20px;font-size:18px;line-height:1.8;color:#33424c}
.xrm-sol-body h2{font-size:28px;line-height:1.25;font-weight:700;color:#004165;margin:36px 0 14px;letter-spacing:-.01em}
.xrm-sol-body h3{font-size:21px;font-weight:700;color:#004165;margin:28px 0 12px}
.xrm-sol-body .xb-teaser{font-size:20px;line-height:1.55;color:#49606f;font-weight:500;margin:0 0 22px}
.xrm-sol-body ul,.xrm-sol-body ol{margin:0 0 20px;padding-left:24px}
.xrm-sol-body li{margin:0 0 9px}
.xrm-sol-body img{max-width:100%;height:auto;border-radius:12px;display:block;margin:26px 0}
.xrm-sol-body a{color:#0068A3}
.xrm-sol-body>*:first-child{margin-top:0}
@media(max-width:860px){
.xrm-sol-hero{padding:38px 20px 42px}
.xrm-sol-hero .xrm-sol-title{font-size:31px}
.xrm-sol-hero-teaser{font-size:16px;margin-top:10px}
.xrm-sol-body{padding:34px 20px 56px}
}
</style>
<section class="xrm-sol-hero" data-layout="{{HERO_LAYOUT}}">
  <div class="xrm-sol-hero-in">
    <div class="xrm-sol-hero-text">
      <h1 class="xrm-sol-title" itemprop="headline">{{ENTRY_TITLE}}</h1>
      {{HERO_TEASER}}
    </div>
    {{HERO_IMAGE}}
  </div>
</section>
<section class="xrm-sol-body entry-content">
{{ENTRY_CONTENT}}
</section>
`;

function ownCss(html) {
  return [...new Set([...html.matchAll(/post-(\d+)\.css/g)].map((m) => m[1]))]
    .filter((id) => !SHARED_CSS.includes(id)).sort();
}

// Bir kaynagin template olabilmesi icin TUM bu bolgeler sayfada bulunmali.
// (Ilk denemede en kucuk sayfa secilmisti ama onda meta description yoktu.)
const REQUIRED = (cfg) => [
  ["title", /<title>[\s\S]*?<\/title>/],
  ["description", /<meta name="description" content="[^"]*"/],
  ["canonical", /<link rel="canonical" href="[^"]*"/],
  ["og:title", /<meta property="og:title" content="[^"]*"/],
  ["og:description", /<meta property="og:description" content="[^"]*"/],
  ["og:url", /<meta property="og:url" content="[^"]*"/],
  ["og:image", /<meta property="og:image" content="[^"]*"/],
  ["published", /<meta property="article:published_time" content="[^"]*"/],
  ["modified", /<meta property="article:modified_time" content="[^"]*"/],
  ["json-ld", /<script type="application\/ld\+json"[^>]*>/],
  ["body class", /<body class="[^"]*"/],
  ...(cfg.region ? [["wp-post bolgesi", cfg.region]] : [["h1", cfg.titleRe], ["icerik kabi", cfg.contentOpenRe]]),
  ...(cfg.articleRe ? [["article", cfg.articleRe]] : []),
];

// En uygun kaynak: en yaygin CSS kumesinde, tum bolgeleri olan, en kucuk sayfa.
function pickSource(dir, cfg) {
  const rows = [];
  for (const slug of fs.readdirSync(dir).sort()) {
    const f = path.join(dir, slug, "index.html");
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, "utf8");
    if (html.includes('class="xrm-schema"')) continue;      // bizim urettigimiz
    if (cfg.requireBodyClass) {
      const bc = /<body class="([^"]*)"/.exec(html);
      if (!bc || !bc[1].split(/\s+/).includes(cfg.requireBodyClass)) continue;
    }
    rows.push({ slug, html, css: ownCss(html).join(","), size: html.length });
  }
  const freq = new Map();
  for (const r of rows) freq.set(r.css, (freq.get(r.css) ?? 0) + 1);
  const common = [...freq].sort((a, b) => b[1] - a[1])[0][0];

  const req = REQUIRED(cfg);
  const bySize = (a, b) => a.size - b.size;
  let pool = rows.filter((r) => r.css === common).sort(bySize);
  let valid = pool.filter((r) => req.every(([, re]) => re.test(r.html)));
  // En yaygin CSS kumesinde uygun sayfa yoksa TUM sayfalara bak. Solutions'ta
  // boyle oldu: en kalabalik kume, icerik bolgesi olmayan eski Elementor
  // sayfalariydi -> script duruyordu, oysa uygun kaynak baska kumedeydi.
  if (!valid.length) {
    pool = [...rows].sort(bySize);
    valid = pool.filter((r) => req.every(([, re]) => re.test(r.html)));
  }
  if (!valid.length) {
    const why = req.filter(([, re]) => !re.test(pool[0].html)).map(([n]) => n);
    throw new Error(`${dir}: uygun kaynak yok. ${pool[0].slug} sayfasinda `
      + `eksik bolgeler: ${why.join(", ")}`);
  }
  return {
    ...valid[0], commonCss: common,
    poolSize: pool.length, validSize: valid.length, total: rows.length,
  };
}

function extract(typeName) {
  const cfg = TYPES[typeName];
  const src = pickSource(cfg.dir, cfg);
  const html0 = src.html;
  let html = html0;
  const applied = [];

  const replaceOne = (name, re, out, expect = 1) => {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    const all = [...html.matchAll(g)];
    if (all.length !== expect) {
      throw new Error(`[${typeName}/${name}] ${expect} eslesme bekleniyordu, `
        + `${all.length} bulundu (kaynak: ${src.slug})`);
    }
    const m = all[0];
    html = html.slice(0, m.index) + out + html.slice(m.index + m[0].length);
    applied.push({ name, chars: m[0].length });
    return m;
  };

  // Solutions: once GOVDEYI degistir. Kaynak sayfanin ozel icerigi fazladan
  // og:image/meta tasiyor; bolgeyi bastan atinca head yamalari tek eslesme bulur.
  if (cfg.region) {
    // Kabugu koru, wp-post bolgesinin ICINI kendi solution duzenimizle degistir.
    const m = cfg.region.exec(html);
    if (!m) throw new Error(`[${typeName}] wp-post bolgesi bulunamadi`);
    const start = m.index + m[0].length;
    let depth = 1, end = -1;
    const tags = /<\/?div\b[^>]*>/g;
    tags.lastIndex = start;
    let t;
    while ((t = tags.exec(html))) {
      depth += t[0][1] === "/" ? -1 : 1;
      if (depth === 0) { end = t.index; break; }
    }
    if (end === -1) throw new Error(`[${typeName}] wp-post kapanisi bulunamadi`);
    applied.push({ name: "wp-post govdesi", chars: end - start });
    html = html.slice(0, start) + SOLUTION_LAYOUT + html.slice(end);
  }

  // --- ortak head bolgeleri ---
  replaceOne("title", /<title>[\s\S]*?<\/title>/, "<title>{{HEAD_TITLE}}</title>");
  replaceOne("canonical", /<link rel="canonical" href="[^"]*"\s*\/?>/,
    '<link rel="canonical" href="{{CANONICAL}}">');
  replaceOne("description", /<meta name="description" content="[^"]*"\s*\/?>/,
    '<meta name="description" content="{{DESCRIPTION}}">');
  replaceOne("og:title", /<meta property="og:title" content="[^"]*"\s*\/?>/,
    '<meta property="og:title" content="{{OG_TITLE}}">');
  replaceOne("og:description", /<meta property="og:description" content="[^"]*"\s*\/?>/,
    '<meta property="og:description" content="{{DESCRIPTION}}">');
  replaceOne("og:url", /<meta property="og:url" content="[^"]*"\s*\/?>/,
    '<meta property="og:url" content="{{CANONICAL}}">');
  const OG_IMG = /<meta property="og:image" content="[^"]*"\s*\/?>\s*(?:<meta property="og:image:(?:width|height)" content="[^"]*"\s*\/?>\s*)*/;
  if (cfg.region) {
    // Solution sayfalarinin head'inde SEO eklentisi sayfadaki tum gorselleri
    // og:image olarak listeliyor (5 adet). Ilki placeholder olur, kalanlar
    // silinir: her solution kendi kapagini kullansin.
    const first = OG_IMG.exec(html);
    if (!first) throw new Error(`[${typeName}] og:image bulunamadi`);
    html = html.slice(0, first.index) + "{{OG_IMAGE_META}}\n"
      + html.slice(first.index + first[0].length);
    html = html.replace(
      /<meta property="og:image(?::(?:width|height))?" content="[^"]*"\s*\/?>\s*/g, "");
    applied.push({ name: "og:image blok", chars: first[0].length });
  } else {
    replaceOne("og:image blok", OG_IMG, "{{OG_IMAGE_META}}\n");
  }
  replaceOne("published", /<meta property="article:published_time" content="[^"]*"\s*\/?>/,
    '<meta property="article:published_time" content="{{PUBLISHED_TIME}}">');
  replaceOne("modified", /<meta property="article:modified_time" content="[^"]*"\s*\/?>/,
    '<meta property="article:modified_time" content="{{MODIFIED_TIME}}">');


  // Twitter karti kaynak sayfanin basligini/ozetini tasiyordu (orn. projects
  // sablonunda "Castrol Product Visualization"): her sayfa kendi degerini
  // kullansin. Rocket'in preload linki de kaynak sayfanin hero gorselini
  // on-yukluyordu -> silinir.
  if (/<meta name="twitter:image"/.test(html)) {
    // Kaynak sayfadan kalan SABIT gorsel her sayfada ayni yanlis onizlemeyi
    // veriyordu; postun kendi kapagiyla doldurulur.
    replaceOne("twitter:image", /<meta name="twitter:image" content="[^"]*"\s*\/?>/,
      "{{TWITTER_IMAGE}}");
  }
  if (/<meta name="twitter:title"/.test(html)) {
    replaceOne("twitter:title", /<meta name="twitter:title" content="[^"]*"\s*\/?>/,
      '<meta name="twitter:title" content="{{OG_TITLE}}">');
  }
  if (/<meta name="twitter:description"/.test(html)) {
    replaceOne("twitter:description", /<meta name="twitter:description" content="[^"]*"\s*\/?>/,
      '<meta name="twitter:description" content="{{DESCRIPTION}}">');
  }
  html = html.replace(/<link rel="preload" data-rocket-preload[^>]*>\s*/g, "");

  const ld = replaceOne("json-ld",
    /<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/,
    '<script type="application/ld+json" class="xrm-schema">{{JSONLD}}</script>');
  const seoGraph = JSON.parse(
    ld[0].replace(/^<script[^>]*>/, "").replace(/<\/script>$/, ""));

  const bodyM = replaceOne("body class", /<body class="([^"]*)"/,
    '<body class="{{BODY_CLASS}}"');

  // Breadcrumb'in SON ogesi kaynak sayfanin basligini tasiyordu (orn. projects
  // sablonunda "Castrol Product Visualization"): her sayfa kendi basligini
  // gostersin diye placeholder'a cevrilir.
  const crumbRe = /(class="wpbf-breadcrumb wpbf-breadcrumb-last"><span itemprop="item"><span itemprop="name">)[^<]*(<\/span>)/;
  const crumb = crumbRe.exec(html);
  if (crumb) {
    html = html.slice(0, crumb.index) + crumb[1] + "{{ENTRY_TITLE}}" + crumb[2]
      + html.slice(crumb.index + crumb[0].length);
    applied.push({ name: "breadcrumb basligi", chars: crumb[0].length });
  }

  let articleClassRaw = null;
  if (cfg.articleRe) {
    articleClassRaw = replaceOne("article etiketi", cfg.articleRe, cfg.articleOut)[1];
  }

  let wrapperClassRaw = null;
  if (cfg.wrapperRe) {
    const w = cfg.wrapperRe.exec(html);
    if (!w) throw new Error(`[${typeName}] elementor sarmalayici bulunamadi`);
    wrapperClassRaw = w[2];
    html = html.slice(0, w.index) + w[1] + "{{WRAPPER_CLASS}}" + w[3]
      + html.slice(w.index + w[0].length);
    applied.push({ name: "elementor sarmalayici", chars: w[0].length });
  }

  if (cfg.hero) {
    // Kaynak sayfanin (Castrol) hero gorseli sablona gomuluydu -> her yeni
    // proje sayfasinda o fotograf cikiyordu. Hero, BASLIK widget'inin hemen
    // ustundeki gorseldir: basliktan onceki SON <picture> blogu {{HERO_IMAGE}}
    // ile degistirilir, boylece her proje kendi kapagini gosterir.
    const titleAt = html.indexOf("elementor-widget-theme-post-title");
    const picAt = titleAt === -1 ? -1 : html.lastIndexOf("<picture>", titleAt);
    if (picAt !== -1) {
      const close = html.indexOf("</picture>", picAt);
      const end = close === -1 ? -1 : close + "</picture>".length;
      // Yalniz baslikla ARASINDA ise hero'dur (uzaksa sayfanin baska gorseli).
      if (end !== -1 && titleAt - picAt < 4000) {
        applied.push({ name: "hero gorseli", chars: end - picAt });
        html = html.slice(0, picAt) + "{{HERO_IMAGE}}" + html.slice(end);
      }
    }
  }

  if (cfg.hero) {
    // Basligin hemen ALTINDAKI heading widget'i kaynak sayfanin alt basligiydi
    // ("Castrol / Castrol Magnatec / XR-Masters") -> her projede kendi ozeti.
    const sub = /(<div class="elementor-element elementor-element-\w+ elementor-widget elementor-widget-heading"[^>]*>\s*<div class="elementor-widget-container">\s*<h2 class="elementor-heading-title elementor-size-default">)[^<]*(<\/h2>)/;
    const sm = sub.exec(html);
    if (sm && sm.index > html.indexOf("{{ENTRY_TITLE}}")) {
      html = html.slice(0, sm.index) + sm[1] + "{{TEASER}}" + sm[2]
        + html.slice(sm.index + sm[0].length);
      applied.push({ name: "alt baslik", chars: sm[0].length });
    }
  }

  // Elementor JS config'indeki excerpt kaynak sayfanin metniydi -> bosalt.
  html = html.replace(/"excerpt":"[^"]*"/g, '"excerpt":""');

  if (!cfg.region) {

  replaceOne("h1", cfg.titleRe, cfg.titleOut);

  // --- govde ---
  const open = cfg.contentOpenRe.exec(html);
  if (!open) throw new Error(`[${typeName}] icerik kabi bulunamadi`);
  const afterOpen = open.index + open[0].length;
  const endRe = new RegExp(cfg.contentEndRe.source, "g");
  endRe.lastIndex = afterOpen;
  const end = endRe.exec(html);
  if (!end) throw new Error(`[${typeName}] icerik sonu bulunamadi`);
  let bodyEnd = end.index;
  if (cfg.contentCloseTag) {
    const seg = html.slice(afterOpen, end.index);
    const ci = seg.lastIndexOf(cfg.contentCloseTag);
    if (ci === -1) throw new Error(`[${typeName}] ${cfg.contentCloseTag} bulunamadi`);
    bodyEnd = afterOpen + ci;
  }
  applied.push({ name: "govde", chars: bodyEnd - afterOpen });
  html = html.slice(0, afterOpen) + "\n{{ENTRY_CONTENT}}\n" + html.slice(bodyEnd);
  }

  // --- gizli per-post izleri ---
  if (/<link rel="alternate" title="JSON"/.test(html)) {
    replaceOne("wp-json linki (silindi)",
      /<link rel="alternate" title="JSON" type="application\/json" href="[^"]*"\s*\/?>/, "");
  }
  if (/"post":\{"id":\d+,"title":"/.test(html)) {
    replaceOne("elementor post config", /"post":\{"id":\d+,"title":"[^"]*"/,
      '"post":{"id":{{POST_ID}},"title":"{{POST_TITLE_URLENC}}"');
  }
  if (/"page_permalink":"/.test(html)) {
    replaceOne("page_permalink", /"page_permalink":"[^"]*"/,
      '"page_permalink":"{{PERMALINK}}"');
  }
  html = html.replace(/\s*<!-- This website is like a Rocket[\s\S]*?-->\s*$/, "\n");

  // --- kalan iz kontrolu ---
  const srcId = (/postid-(\d+)/.exec(html0) || [])[1];
  const leftover = {
    postId: srcId ? (html.match(new RegExp(srcId, "g")) || []).length : 0,
    slug: (html.match(new RegExp(src.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length,
    placeholders: [...new Set((html.match(/\{\{[A-Z_]+\}\}/g) || []))],
  };

  fs.mkdirSync(GEN, { recursive: true });
  fs.writeFileSync(path.join(GEN, `template-${typeName}.html`), html, "utf8");
  fs.writeFileSync(path.join(GEN, `seo-graph-${typeName}.json`),
    JSON.stringify(seoGraph, null, 2), "utf8");
  fs.writeFileSync(path.join(GEN, `meta-${typeName}.json`), JSON.stringify({
    type: typeName,
    sourceSlug: src.slug,
    sourceSha: crypto.createHash("sha256").update(html0).digest("hex").slice(0, 12),
    sourcePostId: srcId ?? null,
    commonOwnCss: src.commonCss || null,
    poolSize: src.poolSize,
    totalInDir: src.total,
    bodyClassRaw: bodyM[1],
    articleClassRaw,
    wrapperClassRaw,
    regions: applied,
    leftover,
  }, null, 2), "utf8");

  return { typeName, src, applied, leftover, size: html.length };
}

for (const name of Object.keys(TYPES)) {
  const r = extract(name);
  console.log(`\n=== ${name} ===`);
  console.log(`  kaynak    : ${r.src.slug}`);
  console.log(`  ortak CSS : ${r.src.commonCss || "(yok)"}  `
    + `(${r.src.poolSize}/${r.src.total} sayfa ayni kumede)`);
  console.log(`  template  : ${r.size.toLocaleString()} krk, ${r.applied.length} bolge`);
  const body = r.applied.find((a) => a.name === "govde" || a.name === "wp-post govdesi");
  console.log(`  govde     : ${body.chars.toLocaleString()} krk`);
  console.log(`  kalan iz  : postid=${r.leftover.postId}x slug=${r.leftover.slug}x`);
  console.log(`  placeholder: ${r.leftover.placeholders.length} cesit`);
  if (r.leftover.postId || r.leftover.slug) {
    console.log(`  !! UYARI: kaynak kimligi hala iceride`);
  }
}
