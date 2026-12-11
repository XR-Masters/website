// Find the most suitable template post for the "projects" (xperiences) section.
import fs from "node:fs";
import path from "node:path";

const DIR = path.join("site", "3-deneyimler");
const SHARED = new Set(["7", "4534", "4552", "4561", "6865", "10598"]);

const rows = [];
for (const slug of fs.readdirSync(DIR).sort()) {
  const f = path.join(DIR, slug, "index.html");
  if (!fs.existsSync(f)) continue;
  const h = fs.readFileSync(f, "utf8");
  const css = [...new Set([...h.matchAll(/post-(\d+)\.css/g)].map((m) => m[1]))];
  rows.push({
    slug,
    size: h.length,
    extra: css.filter((c) => !SHARED.has(c)),
    bodyClass: (/<body class="([^"]*)"/.exec(h) || [])[1] || "",
    postType: (/single-(\w+)\s/.exec(h) || [])[1] || "?",
    hasEntryContent: /class="entry-content/.test(h),
    hasArticleFooter: /<footer class="article-footer">/.test(h),
    h1: /<h1[^>]*class="[^"]*entry-title/.test(h),
    cover: (/<meta property="og:image" content="([^"]*)"/.exec(h) || [])[1] || "",
  });
}

console.log(`${rows.length} project pages\n`);

const byType = {};
for (const r of rows) byType[r.postType] = (byType[r.postType] ?? 0) + 1;
console.log("post type distribution:", byType);

const plain = rows.filter((r) => !r.extra.length);
console.log(`\nno own CSS  : ${plain.length}`);
console.log(`has own CSS : ${rows.length - plain.length}`);

console.log(`\nstructure check (anchors required for a template):`);
console.log(`  has entry-content : ${rows.filter((r) => r.hasEntryContent).length}/${rows.length}`);
console.log(`  has article-footer: ${rows.filter((r) => r.hasArticleFooter).length}/${rows.length}`);
console.log(`  has entry-title h1: ${rows.filter((r) => r.h1).length}/${rows.length}`);

const cand = plain.filter((r) => r.hasEntryContent && r.hasArticleFooter && r.h1
  && r.cover && !r.cover.includes("Default-Blog-Featured"));
console.log(`\nsuitable candidates: ${cand.length}`);
for (const r of cand.sort((a, b) => a.size - b.size).slice(0, 8)) {
  console.log(`  ${r.slug.slice(0, 52).padEnd(54)} ${r.size.toLocaleString()} chars`);
}

if (plain.length) {
  console.log(`\nsample body class (first plain page):`);
  console.log(`  ${plain[0].bodyClass.slice(0, 200)}`);
}
