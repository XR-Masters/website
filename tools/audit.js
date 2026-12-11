// Full audit: sitemap, pages, every reference, broken links.
// No sampling - all 302 pages and all references are checked.
//
//   node tools/audit.js

import fs from "node:fs";
import path from "node:path";
import { TYPES } from "./lib/content-types.js";
import { SITE_URL } from "./lib/render.js";

const SITE = "site";
const ASSET_TOP = new Set(["wp-content", "wp-includes", "_ext", "cdn-cgi", "assets"]);

const ATTR = /\b(?:src|href|poster|data-src|data-lazy-src|data-original|data-bg|data-background|data-thumb|data-large_image|data-rocket-src|data-srcset|data-lazy-srcset|srcset)\s*=\s*(["'])([^"']*)\1/gi;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
const SCRIPT = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi;
const SKIP = /^(data:|https?:|\/\/|mailto:|tel:|javascript:|#|\{\{|%3c)/i;

const problems = { missing: new Map(), outside: [], noCanonical: [], badCanonical: [] };

// ---------- 1. pages on disk ----------
function allPages() {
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

const pages = allPages();
console.log(`=== 1. PAGES ===`);
console.log(`  index.html on disk: ${pages.length}`);
const byTop = {};
for (const p of pages) {
  const k = p === "" ? "(homepage)" : p.split("/")[0];
  byTop[k] = (byTop[k] ?? 0) + 1;
}
for (const [k, v] of Object.entries(byTop).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${String(v).padStart(4)}  ${k}`);
}

// ---------- 2. sitemap ----------
console.log(`\n=== 2. SITEMAP ===`);
const smPath = path.join(SITE, "sitemap.xml");
if (!fs.existsSync(smPath)) {
  console.log("  !! sitemap.xml MISSING");
} else {
  const xml = fs.readFileSync(smPath, "utf8");
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const uniq = new Set(locs);
  console.log(`  <loc> count  : ${locs.length}  (unique: ${uniq.size})`);
  console.log(`  XML header   : ${xml.startsWith("<?xml") ? "present" : "MISSING"}`);
  console.log(`  urlset       : ${/<urlset[^>]+sitemaps\.org/.test(xml) ? "valid" : "INVALID"}`);
  if (locs.length !== uniq.size) {
    const seen = new Set(), dup = new Set();
    for (const l of locs) { if (seen.has(l)) dup.add(l); seen.add(l); }
    console.log(`  !! ${dup.size} duplicate URLs`);
  }

  // sitemap <-> disk comparison
  const toRel = (loc) => {
    let r = loc.replace(SITE_URL, "").replace(/^\/+|\/+$/g, "");
    return r;
  };
  const smRel = new Set(locs.map(toRel));
  const diskRel = new Set(pages);
  const smOnly = [...smRel].filter((r) => !diskRel.has(r));
  const diskOnly = [...diskRel].filter((r) => !smRel.has(r));
  console.log(`  in sitemap, not on disk : ${smOnly.length}`);
  for (const r of smOnly.slice(0, 5)) console.log(`      ${r}`);
  console.log(`  on disk, not in sitemap : ${diskOnly.length}`);
  for (const r of diskOnly.slice(0, 5)) console.log(`      ${r}`);

  const badHost = locs.filter((l) => !l.startsWith(SITE_URL));
  console.log(`  wrong host   : ${badHost.length}`);
}

// ---------- 3. every reference on every page ----------
console.log(`\n=== 3. REFERENCE CHECK (all pages) ===`);
let totalRefs = 0, okRefs = 0;
const liveRefs = new Map();     // still pointing at the live site
const pageSet = new Set(pages);

for (const p of pages) {
  const dir = p === "" ? SITE : path.join(SITE, ...p.split("/"));
  const file = path.join(dir, "index.html");
  const html = fs.readFileSync(file, "utf8");
  const clean = html.replace(SCRIPT, (m, a, b, c) => a + c);

  // canonical check
  const can = /<link rel="canonical" href="([^"]*)"/.exec(html);
  if (!can) problems.noCanonical.push(p);
  else if (!/^https?:\/\//.test(can[1])) problems.badCanonical.push(`${p} -> ${can[1]}`);

  // references pointing at the live site
  const live = [...clean.matchAll(/https?:\/\/(?:www\.)?xr-masters\.com[^\s"'<>)]*/gi)]
    .map((m) => m[0]);
  if (live.length) liveRefs.set(p, live);

  const refs = new Set();
  for (const m of clean.matchAll(ATTR)) {
    const multi = /srcset/i.test(m[0].slice(0, 30));
    for (const part of (multi ? m[2].split(",") : [m[2]])) {
      const u = part.trim().split(/\s+/)[0];
      if (u && !SKIP.test(u)) refs.add(u);
    }
  }
  for (const m of clean.matchAll(CSS_URL)) {
    const u = m[1].trim();
    if (u && !SKIP.test(u)) refs.add(u);
  }

  for (const ref of refs) {
    totalRefs++;
    const clean2 = decodeURIComponent(ref.split("?")[0].split("#")[0]);
    // Root-absolute ('/wp-content/...') hoort vanaf SITE te resolven, niet
    // vanaf de pagina. path.join negeert een leidende '/' en zou er anders
    // 'site/<pagina>/wp-content/...' van maken.
    const abs = clean2.startsWith("/")
      ? path.normalize(path.join(SITE, clean2))
      : path.normalize(path.join(dir, clean2));
    const relFromSite = path.relative(SITE, abs).split(path.sep).join("/");
    if (relFromSite.startsWith("..")) {
      problems.outside.push(`${p} -> ${ref}`);
      continue;
    }
    const isDir = ref.endsWith("/") || !path.extname(clean2);
    const target = isDir ? path.join(abs, "index.html") : abs;
    if (fs.existsSync(target)) { okRefs++; continue; }
    if (!problems.missing.has(ref)) problems.missing.set(ref, []);
    problems.missing.get(ref).push(p);
  }
}

console.log(`  references checked      : ${totalRefs.toLocaleString()}`);
console.log(`  working                 : ${okRefs.toLocaleString()}`);
console.log(`  BROKEN (unique)         : ${problems.missing.size}`);
console.log(`  pointing outside site   : ${problems.outside.length}`);

if (problems.missing.size) {
  const sorted = [...problems.missing.entries()]
    .sort((a, b) => b[1].length - a[1].length);
  console.log(`\n  broken references affecting most pages:`);
  for (const [ref, pgs] of sorted.slice(0, 15)) {
    console.log(`    ${String(pgs.length).padStart(4)} pages: ${ref.slice(0, 95)}`);
  }
  const ext = {};
  for (const [ref] of sorted) {
    const e = path.extname(ref.split("?")[0]).toLowerCase() || "(no-ext)";
    ext[e] = (ext[e] ?? 0) + 1;
  }
  console.log(`\n  by type: `
    + Object.entries(ext).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${v}`).join("  "));
}
if (problems.outside.length) {
  console.log(`\n  examples pointing outside site:`);
  for (const x of problems.outside.slice(0, 5)) console.log(`    ${x}`);
}

// ---------- 4. canonical ----------
console.log(`\n=== 4. CANONICAL ===`);
console.log(`  missing canonical   : ${problems.noCanonical.length}`);
console.log(`  relative canonical  : ${problems.badCanonical.length}  (must be absolute)`);
for (const x of problems.badCanonical.slice(0, 3)) console.log(`      ${x}`);

// ---------- 4b. sharing meta tags ----------
// Important: section 3 only checks attributes like src/href; it was NOT
// looking at URLs inside <meta content="">. That is exactly why the og:image
// bug was missed.
console.log(`\n=== 4b. SHARING META TAGS (og:url, og:image, twitter:image) ===`);
const meta = { relative: [], missingFile: [], ok: 0, external: 0 };
const META_URL = /<meta (?:property|name)="(og:url|og:image(?::secure_url)?|twitter:image)" content="([^"]*)"/gi;

for (const p of pages) {
  const dir = p === "" ? SITE : path.join(SITE, ...p.split("/"));
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  for (const m of html.matchAll(META_URL)) {
    const [, key, val] = m;
    if (!val || /^data:/i.test(val)) continue;
    if (!/^https?:\/\//i.test(val)) {
      meta.relative.push(`${p || "(homepage)"} ${key}=${val.slice(0, 60)}`);
      continue;
    }
    if (!val.startsWith(SITE_URL)) { meta.external++; continue; }
    if (key === "og:url") { meta.ok++; continue; }
    const rel = decodeURIComponent(val.slice(SITE_URL.length).replace(/^\/+/, ""));
    if (fs.existsSync(path.join(SITE, ...rel.split("/")))) meta.ok++;
    else meta.missingFile.push(`${p || "(homepage)"} -> ${rel.slice(0, 70)}`);
  }
}
console.log(`  correct (absolute + file exists) : ${meta.ok}`);
console.log(`  STILL RELATIVE                   : ${meta.relative.length}`);
for (const x of meta.relative.slice(0, 3)) console.log(`      ${x}`);
console.log(`  absolute but file missing        : ${meta.missingFile.length}`);
for (const x of meta.missingFile.slice(0, 3)) console.log(`      ${x}`);
console.log(`  external host                    : ${meta.external}`);

// ---------- 5. references still pointing at the live site ----------
console.log(`\n=== 5. REFERENCES STILL POINTING AT THE LIVE SITE ===`);
const all = [...liveRefs.values()].flat();
const cat = { api: 0, video: 0, image: 0, page: 0, other: 0 };
for (const u of all) {
  if (/\/wp-json|\/feed|oembed|xmlrpc/.test(u)) cat.api++;
  else if (/\.(mp4|webm|mov|m4v)/i.test(u)) cat.video++;
  else if (/\.(jpg|jpeg|png|webp|gif|svg)/i.test(u)) cat.image++;
  else if (/\/$/.test(u)) cat.page++;
  else cat.other++;
}
console.log(`  total ${all.length} references across ${liveRefs.size} pages`);
for (const [k, v] of Object.entries(cat)) console.log(`    ${k.padEnd(7)} ${v}`);

// ---------- 6. summary ----------
console.log(`\n=== SUMMARY ===`);
const fatal = problems.missing.size + problems.outside.length
  + problems.noCanonical.length + problems.badCanonical.length
  + meta.relative.length + meta.missingFile.length;
console.log(`  pages          : ${pages.length}`);
console.log(`  references     : ${totalRefs.toLocaleString()} (${okRefs.toLocaleString()} working)`);
console.log(`  broken refs    : ${problems.missing.size}`);
console.log(`  ${fatal === 0 ? "NO ISSUES" : `${fatal} issues found`}`);

fs.writeFileSync(path.join("tools", "generated", "audit.json"), JSON.stringify({
  pages: pages.length,
  totalRefs, okRefs,
  missing: [...problems.missing.entries()].map(([ref, pgs]) => ({ ref, count: pgs.length, sample: pgs.slice(0, 3) })),
  outside: problems.outside.slice(0, 50),
  noCanonical: problems.noCanonical,
  badCanonical: problems.badCanonical.slice(0, 50),
}, null, 2), "utf8");
console.log(`  details: tools/generated/audit.json`);
