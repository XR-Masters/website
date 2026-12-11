// Recovers the SOURCE markdown from a live page (recovery tool).
//
//   node tools/recover-page.mjs <url> <content/solutions/YYYY-MM-DD-slug.md>
//
// Why: a solution published from the panel ("Location-aware AI Agents") was living
// on the live container's disk but had never been written to GitHub. When the deploy
// container was rebuilt that page WOULD HAVE BEEN LOST. This script reads the free
// canvas (xb-canvas) from the published HTML, converts it to a block tree and
// frontmatter, so the content enters the repo and can be edited from the panel again.

import fs from "node:fs";
import path from "node:path";

const [url, out] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: node tools/recover-page.mjs <url> <target.md>");
  process.exit(1);
}

const html = await (await fetch(url)).text();
const pick = (re, d = "") => (re.exec(html)?.[1] ?? d);

const title = pick(/<meta property="og:title" content="([^"]*)"/)
  || pick(/<h1 class="xrm-sol-title"[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, "").trim();
const layout = pick(/<section class="xrm-sol-hero" data-layout="([^"]*)"/, "standard");
const heroImgs = [...html.matchAll(/<div class="xrm-sol-hero-img">([\s\S]*?)<\/div>/g)]
  .flatMap((m) => [...m[1].matchAll(/<img src="([^"]+)"/g)].map((i) => i[1]));
const date = pick(/<meta property="article:published_time" content="(\d{4}-\d{2}-\d{2})/)
  || new Date().toISOString().slice(0, 10);

const canvas = /<div class="xb-page xb-canvas"[^>]*>([\s\S]*?)<\/section>/.exec(html);
if (!canvas) { console.error("no free canvas (xb-canvas) found on page"); process.exit(1); }

const uid = () => "rec" + Math.random().toString(36).slice(2, 9);
const num = (s, k) => {
  const m = new RegExp(`${k}:([-\\d.]+)(%|px)`).exec(s || "");
  if (!m) return null;
  const v = Number(m[1]);
  return m[2] === "%" ? Math.round((v / 100) * 1200) : Math.round(v);
};

// Extract block type and inner HTML from each published block shell
// (xb-teaser / xb-text / xb-head / img). Canvas position (left/top/width) is
// written back to props.pos.
const BLOCK = /<div class="xb-abs[^"]*"(?: style="([^"]*)")?>([\s\S]*?)(?=<div class="xb-abs|\s*<\/div>\s*$)/g;
const blocks = [];
for (const m of canvas[1].matchAll(BLOCK)) {
  const style = m[1] || "";
  const inner = m[2].trim();
  const cls = /<div class="(xb-[a-z]+)"/.exec(inner)?.[1] ?? "";
  const body = inner.replace(/^<div class="xb-[a-z]+"[^>]*>/, "").replace(/<\/div>\s*$/, "").trim();
  const pos = {
    x: num(style, "left") ?? 40,
    y: num(style, "top") ?? 0,
    w: num(style, "width") ?? 660,
    h: 140,
  };
  const img = /<img[^>]+src="([^"]+)"/.exec(body);
  if (cls === "xb-teaser") blocks.push({ id: uid(), type: "teaser", props: { style: {}, pos, html: body } });
  else if (cls === "xb-head" || /^<h[1-6]/i.test(body)) {
    const lvl = /^<(h[1-6])/i.exec(body)?.[1]?.toLowerCase() ?? "h2";
    blocks.push({ id: uid(), type: "heading", props: { style: {}, pos, level: lvl, html: body.replace(/^<h[1-6][^>]*>|<\/h[1-6]>$/gi, "") } });
  } else if (cls === "xb-image" && img) {
    blocks.push({ id: uid(), type: "image", props: { style: {}, pos, src: img[1], alt: "", caption: "", url: "" } });
  } else if (body) blocks.push({ id: uid(), type: "text", props: { style: {}, pos, html: body } });
}

// The Y values in the canvas included the banner height; kept as-is from the source.
const fm = [
  "---",
  `title: ${JSON.stringify(title)}`,
  `date: ${date}`,
  "editor: blocks",
  `solutionLayout: ${layout}`,
  ...(heroImgs[0] ? [`heroImage: ${heroImgs[0]}`, `cover: ${heroImgs[0].replace(/^\//, "")}`] : []),
  ...(heroImgs[1] ? [`heroImageSecondary: ${heroImgs[1]}`] : []),
  "---",
  JSON.stringify(blocks, null, 2),
  "",
].join("\n");

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, fm, "utf8");
console.log(`${out}: ${blocks.length} blocks, title "${title}", banner ${layout}`);
console.log("types:", blocks.map((b) => b.type).join(", "));
