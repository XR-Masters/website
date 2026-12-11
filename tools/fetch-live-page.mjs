// Fetches a page from the live WordPress site into the static copy.
//
//   node tools/fetch-live-page.mjs about-us
//
// Why: site/ is an exported copy (F1). When a live page is updated our version
// goes stale (this happened with about-us). This script downloads the page,
// converts our own domain's addresses to root-absolute paths (the form used by
// the export), and downloads any wp-content files the page needs that we do NOT
// already have. It never overwrites existing files; nav/dropdown injections come
// back automatically on the next `node tools/build.js`.

import fs from "node:fs";
import path from "node:path";

const ORIGIN = "https://www.xr-masters.com";
const SITE = "site";

const slug = process.argv[2];
if (!slug) { console.error("usage: node tools/fetch-live-page.mjs <slug>"); process.exit(1); }
if (!/^[a-z0-9][a-z0-9\-/]*$/.test(slug)) { console.error("invalid slug"); process.exit(1); }

async function get(url) {
  const r = await fetch(url, { redirect: "follow" });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
}

// Export format: our own domain in href/src/url() becomes root-absolute,
// BUT canonical, og:*/twitter:* and ld+json stay ABSOLUTE (SEO). We therefore
// only touch link/asset attributes.
const OWN = "(?:https?:)?//(?:www\\.)?xr-masters\\.com(?=/)";
function localize(html) {
  return html
    .replace(new RegExp(`((?:href|src|data-lazy-src)=")${OWN}`, "g"), "$1")
    .replace(new RegExp(`url\\(${OWN}`, "g"), "url(")
    // canonical mutlak kalmali (diger sayfalar da boyle)
    .replace(/(rel="canonical" href=")(\/)/, `$1${ORIGIN}$2`);
}

const page = await (await get(`${ORIGIN}/${slug}/`)).text();
const html = localize(page);

const out = path.join(SITE, ...slug.split("/"), "index.html");
const before = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html, "utf8");
console.log(`${out}: ${before.length.toLocaleString()} -> ${html.length.toLocaleString()} chars`);

// Local files used by the page: download any that are missing.
const refs = new Set(
  [...html.matchAll(/(?:href|src|data-lazy-src|content)="(\/wp-content\/[^"?]+)/g)].map((m) => m[1]));
let got = 0, miss = 0;
for (const ref of refs) {
  const file = path.join(SITE, ...ref.split("/").filter(Boolean));
  if (fs.existsSync(file)) continue;
  try {
    const buf = Buffer.from(await (await get(ORIGIN + ref)).arrayBuffer());
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
    console.log(`   + ${ref} (${buf.length.toLocaleString()} b)`);
    got++;
  } catch (e) { console.log(`   ! ${ref} -- ${e.message}`); miss++; }
}
console.log(`missing files: ${got} downloaded, ${miss} failed`);
console.log("next: node tools/build.js  (to re-inject nav/dropdown)");
