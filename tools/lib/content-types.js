// Iki icerik kategorisi. Her birinin kendi sablonu, klasoru ve URL yolu var.

import fs from "node:fs";
import path from "node:path";
import { FILE_DIRS } from "./paths.js";

const GEN = path.join("tools", "generated");

export const TYPES = {
  news: {
    key: "news",
    label: "Blog",
    // Haberler sitenin KOKUNDE durur: canli URL /<slug>/ seklinde.
    sitePath: "",
    // Dosyalar site/news/ altinda toplanir; URL yine /<slug>/ (bkz. paths.js).
    fileDir: FILE_DIRS.news,
    contentDir: path.join("content", "news"),
    template: "template-news.html",
    seoGraph: "seo-graph-news.json",
    meta: "meta-news.json",
    // Kok klasorde haberler ve normal sayfalar yan yana. Eski WordPress
    // iceriklerini ayirt etmek icin body class'i kullaniyoruz: blog postunda
    // 'single-post' var, sayfada 'page-id-...' var.
    legacyMarker: "single-post",
  },
  // Solutions: kendi klasorunde (/solution/<slug>/), gorunum NEWS sablonuyla
  // ayni (kullanici istegi: "news gibi olsun"). Bu yuzden news'in sablon/seo/meta
  // dosyalari yeniden kullanilir -- ayrica cikarim yapmaya gerek yok.
  solutions: {
    key: "solutions",
    label: "Solutions",
    sitePath: "solution",
    fileDir: FILE_DIRS.solutions,
    contentDir: path.join("content", "solutions"),
    // KENDI sablonu: solution sayfasinin kabugu + bize ait hero/icerik duzeni
    // (blog gorunumunden tamamen ayri). extract-templates.js uretir.
    template: "template-solutions.html",
    seoGraph: "seo-graph-solutions.json",
    meta: "meta-solutions.json",
    legacyMarker: null,
    // /solution/ altindaki ESKI WordPress sayfalari (MyGeoVerse TR/EN, Brands,
    // Events) indekse ALINMAZ: menude 4 kez MyGeoVerse cikiyordu. Sayfalar
    // silinmedi, adresleriyle erisilir; menude yalniz panelden yonetilen
    // XR Masters solution'lari durur.
    skipLegacy: true,
  },
  projects: {
    key: "projects",
    label: "Projects",
    sitePath: "xperiences",
    fileDir: FILE_DIRS.projects,
    contentDir: path.join("content", "projects"),
    template: "template-projects.html",
    seoGraph: "seo-graph-projects.json",
    meta: "meta-projects.json",
    legacyMarker: null,                     // kendi klasorunde, suzmeye gerek yok
  },
};

// sitePath bos olabilir (haberler kokte). Bos parcalari atarak dubbel
// slash uretmeyi onler: underType(news, "foo") -> "foo".
//
// DISKTEKI yer: site/<fileDir>/<slug>. URL'den (underType) ayridir.
export function fileUnder(type, ...rest) {
  return [type.fileDir, ...rest].filter(Boolean).join("/");
}

export function underType(type, ...rest) {
  return [type.sitePath, ...rest].filter(Boolean).join("/");
}

export function getType(key) {
  const t = TYPES[String(key)];
  if (!t) {
    throw new Error(`Bilinmeyen kategori: ${key}. `
      + `Gecerli: ${Object.keys(TYPES).join(", ")}`);
  }
  return t;
}

// Sablon dosyalarini oku. Eksikse ne yapilmasi gerektigini soyle.
export function loadTypeAssets(key) {
  const t = getType(key);
  const need = [t.template, t.seoGraph, t.meta];
  for (const f of need) {
    if (!fs.existsSync(path.join(GEN, f))) {
      throw new Error(`${f} missing. First run: node tools/extract-templates.js`);
    }
  }
  return {
    type: t,
    template: fs.readFileSync(path.join(GEN, t.template), "utf8"),
    seoGraph: JSON.parse(fs.readFileSync(path.join(GEN, t.seoGraph), "utf8")),
    meta: JSON.parse(fs.readFileSync(path.join(GEN, t.meta), "utf8")),
  };
}
