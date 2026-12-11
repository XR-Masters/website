// MOVES files inside site/ into the desired layout (URLs do not change).
//
//   node tools/restructure-site.mjs --dry     # prints what it would do, no changes
//   node tools/restructure-site.mjs           # moves (git mv, history preserved)
//
// Target layout:
//   site/news/<slug>/      blog posts (+ existing /news/ list page)
//   site/projects/<slug>/  projects   (+ existing /projects/ list page)
//   site/solutions/<slug>/ solutions
//   site/forms/<name>.html form pages
//   site/<name>.html       standalone pages (about-us, privacy-policy, ...)
//
// NOTHING IS DELETED: everything is moved. URL mapping in paths.js.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SITE = "site";
const DRY = process.argv.includes("--dry");
// WordPress infrastructure and generated assets stay in place.
const KEEP = new Set(["wp-content", "wp-includes", "assets", "cdn-cgi", "elementor_reflogo",
  "news", "projects", "solutions", "forms", "index.html", "robots.txt", "sitemap.xml"]);
// Form sayfalari forms/ altina gider.
const FORMS = new Set(["contact-us"]);

const moves = [];
const bodyClassOf = (html) => (/<body class="([^"]*)"/.exec(html)?.[1] ?? "");

for (const name of fs.readdirSync(SITE).sort()) {
  const p = path.join(SITE, name);
  if (KEEP.has(name) || !fs.statSync(p).isDirectory()) continue;

  // Old folder names -> new folder (ALL pages inside are moved together).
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
    moves.push([p, path.join(SITE, "news", name)]);          // blog post
  } else if (FORMS.has(name)) {
    moves.push([index, path.join(SITE, "forms", `${name}.html`)]);
  } else {
    moves.push([index, path.join(SITE, `${name}.html`)]);    // standalone page
  }
}

console.log(`${moves.length} moves${DRY ? " (DRY RUN)" : ""}`);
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
    fs.renameSync(from, to);                      // untracked files
  }
  // Remove the now-empty directory the page was taken from (content moved, no loss).
  const dir = path.dirname(from);
  if (dir !== SITE && fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
}
console.log("move complete. next: node tools/build.js && node tools/url-map.mjs --diff .url-before.json");
