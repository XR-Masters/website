// sitemap.xml uretimi. Blog postlari + diger tum sayfalar.

import fs from "node:fs";
import path from "node:path";
import { SITE_URL } from "./render.js";
import { TYPES, underType } from "./content-types.js";
import { fileRelToUrl } from "./paths.js";

// Bos sitePath (haberler kokte) oncelik hesabinda ise yaramaz: her yol ""
// ile baslar. Sadece gercek klasorleri tut.
const CONTENT_PATHS = Object.values(TYPES).map((t) => t.sitePath).filter(Boolean);

const SKIP_TOP = new Set(["wp-content", "wp-includes", "_ext", "cdn-cgi"]);

export function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// site/ icindeki tum index.html'leri URL yoluna cevirir.
export function collectPages(siteDir) {
  const out = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(siteDir, p).split(path.sep).join("/");
      if (SKIP_TOP.has(rel.split("/")[0])) continue;
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith(".html")) continue;
      // Dosya kategori klasorunde dursa da sitemap'e KANONIK adres girer.
      out.add(fileRelToUrl(rel).replace(/^\/+|\/+$/g, ""));
    }
  };
  walk(siteDir);
  return [...out].sort();
}

export function buildSitemap(pages, { posts = [], now = new Date() } = {}) {
  // her kategori icin <sitePath>/<slug> -> lastmod
  const lastmodByPath = new Map();
  for (const p of posts) {
    if (!p.slug) continue;
    const type = (p.category && TYPES[p.category]) ? TYPES[p.category] : TYPES.news;
    lastmodByPath.set(underType(type, p.slug), p.modified ?? p.date);
  }

  const urls = pages.map((rel) => {
    const loc = rel === "" ? `${SITE_URL}/` : `${SITE_URL}/${rel}/`;
    const lastmod = lastmodByPath.get(rel) ?? null;
    // Haberler kokte duruyor, yani yolundan taninamaz. Icerik indeksinde
    // olup olmadigina bakmak yol tahmininden daha dogru.
    const isContent = lastmodByPath.has(rel)
      || CONTENT_PATHS.some((c) => rel.startsWith(`${c}/`));
    const priority = rel === "" ? "1.0" : isContent ? "0.7" : "0.8";
    return { loc, lastmod, priority };
  });

  const body = urls.map(({ loc, lastmod, priority }) => {
    const lm = lastmod
      ? `\n    <lastmod>${escapeXml(String(lastmod).slice(0, 10))}</lastmod>`
      : "";
    return `  <url>\n    <loc>${escapeXml(loc)}</loc>${lm}`
      + `\n    <priority>${priority}</priority>\n  </url>`;
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + `${body}\n</urlset>\n`;
}

export function buildRobots() {
  return `User-agent: *\nDisallow: /wp-admin/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}
