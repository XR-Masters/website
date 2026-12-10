// site/ icindeki dosyalari istenen duzene TASIR (adresler degismez).
//
//   node tools/restructure-site.mjs --dry     # ne yapacagini yazar, dokunmaz
//   node tools/restructure-site.mjs           # tasir (git mv, gecmis korunur)
//
// Hedef:
//   site/news/<slug>/      blog postlari (+ mevcut /news/ liste sayfasi)
//   site/projects/<slug>/  projeler      (+ mevcut /projects/ liste sayfasi)
//   site/solutions/<slug>/ solution'lar
//   site/forms/<ad>.html   form sayfalari
//   site/<ad>.html         tekil sayfalar (about-us, privacy-policy, ...)
//
// HICBIR SEY SILINMEZ: her sey tasinir. Adres cevrimi paths.js'te.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SITE = "site";
const DRY = process.argv.includes("--dry");
// WordPress altyapisi ve uretilmis varliklar yerinde kalir.
const KEEP = new Set(["wp-content", "wp-includes", "assets", "cdn-cgi", "elementor_reflogo",
  "news", "projects", "solutions", "forms", "index.html", "robots.txt", "sitemap.xml"]);
// Form sayfalari forms/ altina gider.
const FORMS = new Set(["contact-us"]);

const moves = [];
const bodyClassOf = (html) => (/<body class="([^"]*)"/.exec(html)?.[1] ?? "");

for (const name of fs.readdirSync(SITE).sort()) {
  const p = path.join(SITE, name);
  if (KEEP.has(name) || !fs.statSync(p).isDirectory()) continue;

  // Eski klasor adlari -> yeni klasor (icindeki TUM sayfalar birlikte tasinir).
  if (name === "xperiences" || name === "solution") {
    const target = name === "xperiences" ? "projects" : "solutions";
    for (const sub of fs.readdirSync(p)) {
      moves.push([path.join(p, sub), path.join(SITE, target, sub)]);
    }
    continue;
  }

  const index = path.join(p, "index.html");
  if (!fs.existsSync(index)) continue;
  const cls = bodyClassOf(fs.readFileSync(index, "utf8"));

  if (cls.includes("single-post")) {
    moves.push([p, path.join(SITE, "news", name)]);          // blog postu
  } else if (FORMS.has(name)) {
    moves.push([index, path.join(SITE, "forms", `${name}.html`)]);
  } else {
    moves.push([index, path.join(SITE, `${name}.html`)]);    // tekil sayfa
  }
}

console.log(`${moves.length} tasima${DRY ? " (DENEME)" : ""}`);
const bucket = {};
for (const [, to] of moves) {
  const k = path.relative(SITE, to).split(path.sep)[0];
  bucket[k.endsWith(".html") ? "<kok>/*.html" : k + "/"] = (bucket[k.endsWith(".html") ? "<kok>/*.html" : k + "/"] ?? 0) + 1;
}
console.log(bucket);

if (DRY) {
  for (const [from, to] of moves.slice(0, 8)) console.log(`  ${from}  ->  ${to}`);
  process.exit(0);
}

for (const [from, to] of moves) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    execFileSync("git", ["mv", from, to], { stdio: "pipe" });
  } catch {
    fs.renameSync(from, to);                      // takip edilmeyen dosyalar
  }
  // Sayfasi alinan klasor bossa kaldir (icerik tasindi, kayip yok).
  const dir = path.dirname(from);
  if (dir !== SITE && fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
}
console.log("tasima bitti. simdi: node tools/build.js && node tools/url-map.mjs --diff .url-before.json");
