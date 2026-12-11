// Fixes an export bug: canonical, og:url and sharing images were left as relative URLs.
// Social media crawlers cannot resolve relative URLs; share previews break.
// Converts all of them to the page's own absolute URL.
//
// Re-runnable (idempotent): does not touch URLs that are already absolute.
//
//   node tools/fix-seo.js [--dry]

import fs from "node:fs";
import path from "node:path";
import { SITE_URL } from "./lib/render.js";

const SITE = "site";
const DRY = process.argv.includes("--dry");
// Site's own default cover used for sharing images that cannot be resolved.
// Replaces images that are 404 on the server so the share preview is never empty.
// 78 posts on the site already use this image.
const FALLBACK = "wp-content/uploads/2020/12/XRM-Default-Blog-Featured-Image-1.jpg";
const USE_FALLBACK = process.argv.includes("--fallback");
const ASSET_TOP = new Set(["wp-content", "wp-includes", "_ext", "cdn-cgi", "assets"]);

// Sayfa klasoru -> mutlak URL
const urlOf = (rel) => (rel === "" ? `${SITE_URL}/` : `${SITE_URL}/${rel}/`);

// Convert a sharing image to an absolute URL.
//
// Caution: during the export, og:image paths were written at the WRONG depth
// (the page is 2 levels deep but the path has only one '../'). The naive
// resolution therefore points to a non-existent file. The correct approach is
// to resolve from the asset root folder ('wp-content', 'assets' ...) and verify
// that the file actually EXISTS on disk. If we cannot resolve it, leave it alone
// -- writing a made-up URL is worse than leaving it as-is.
const ASSET_ROOTS = ["wp-content", "wp-includes", "assets", "_ext", "cdn-cgi"];

function existsFromSite(relPath) {
  const p = path.join(SITE, ...relPath.split("/"));
  return fs.existsSync(p);
}

// Return values must be DISTINCT: "already correct, leave alone" is not the same
// as "could not resolve". In the first version both returned null, and the
// --fallback flag was overwriting correct URLs with the default image.
export const KEEP = Symbol("already correct");

function absAsset(ref, pageRel) {
  if (ref.startsWith("//")) ref = "https:" + ref;
  let candidate = null;

  if (/^https?:\/\//i.test(ref)) {
    if (!ref.startsWith(SITE_URL)) return KEEP;              // external host: leave alone
    candidate = decodeURIComponent(ref.slice(SITE_URL.length).replace(/^\/+/, ""));
    if (existsFromSite(candidate)) return KEEP;              // correct, leave alone
  } else {
    const pageDir = pageRel === "" ? SITE : path.join(SITE, ...pageRel.split("/"));
    const abs = path.normalize(path.join(pageDir, decodeURIComponent(ref)));
    const fromSite = path.relative(SITE, abs).split(path.sep).join("/");
    if (!fromSite.startsWith("..") && existsFromSite(fromSite)) {
      candidate = fromSite;                                  // naif cozum dogru
    } else {
      candidate = decodeURIComponent(ref);                   // will try from the asset root
    }
  }

  // Strip everything before the asset root folder and look for the file on disk.
  if (!existsFromSite(candidate)) {
    const parts = candidate.split("/");
    const i = parts.findIndex((seg) => ASSET_ROOTS.includes(seg));
    if (i === -1) return null;
    const fixed = parts.slice(i).join("/");
    if (!existsFromSite(fixed)) return null;                 // not found: leave alone
    candidate = fixed;
  }
  return `${SITE_URL}/${candidate.split("/").map(encodeURIComponent).join("/")}`;
}

function pages() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const rel = path.relative(SITE, path.join(dir, e.name)).split(path.sep).join("/");
      if (ASSET_TOP.has(rel.split("/")[0])) continue;
      if (fs.existsSync(path.join(dir, e.name, "index.html"))) out.push(rel);
      walk(path.join(dir, e.name));
    }
  };
  if (fs.existsSync(path.join(SITE, "index.html"))) out.push("");
  walk(SITE);
  return out.sort();
}

const stats = {
  canonical: 0, ogUrl: 0, images: 0, fallback: 0, unresolved: 0, files: 0, skipped: 0,
};
const list = pages();

for (const rel of list) {
  const file = rel === ""
    ? path.join(SITE, "index.html")
    : path.join(SITE, ...rel.split("/"), "index.html");
  const before = fs.readFileSync(file, "utf8");
  let html = before;
  const pageUrl = urlOf(rel);

  // 1. canonical
  html = html.replace(
    /(<link rel="canonical" href=")([^"]*)(")/i,
    (m, a, val, c) => {
      if (/^https?:\/\//i.test(val)) return m;
      stats.canonical++;
      return a + pageUrl + c;
    });

  // 2. og:url
  html = html.replace(
    /(<meta property="og:url" content=")([^"]*)(")/i,
    (m, a, val, c) => {
      if (/^https?:\/\//i.test(val)) return m;
      stats.ogUrl++;
      return a + pageUrl + c;
    });

  // 3. sharing images (og:image, og:image:secure_url, twitter:image)
  html = html.replace(
    /(<meta (?:property|name)="(?:og:image(?::secure_url)?|twitter:image)" content=")([^"]*)(")/gi,
    (m, a, val, c) => {
      if (!val || /^data:/i.test(val)) return m;
      const abs = absAsset(val, rel);
      if (abs === KEEP) return m;                  // already correct: leave alone
      if (abs === null) {                          // genuinely could not resolve
        if (USE_FALLBACK && existsFromSite(FALLBACK)) {
          stats.fallback++;
          return a + `${SITE_URL}/${FALLBACK}` + c;
        }
        stats.unresolved++;
        return m;
      }
      stats.images++;
      return a + abs + c;
    });

  if (html !== before) {
    if (!DRY) fs.writeFileSync(file, html, "utf8");
    stats.files++;
  } else {
    stats.skipped++;
  }
}

console.log(`${DRY ? "[DRY RUN] " : ""}${list.length} pages scanned`);
console.log(`  files changed        : ${stats.files}`);
console.log(`  untouched            : ${stats.skipped}`);
console.log(`  canonical fixed      : ${stats.canonical}`);
console.log(`  og:url fixed         : ${stats.ogUrl}`);
console.log(`  sharing image fixed  : ${stats.images}`);
console.log(`  fell back to default : ${stats.fallback}`);
console.log(`  unresolved image     : ${stats.unresolved}  (not touched)`);
if (DRY) console.log(`\n(nothing written - --dry)`);
