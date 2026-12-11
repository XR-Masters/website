// Writes metadata of all existing legacy posts to a single file.
import fs from "node:fs";
import path from "node:path";
import { buildLegacyIndex, sortByDateDesc } from "./lib/legacy.js";

const OUT = path.join("tools", "generated", "legacy-index.json");
const posts = sortByDateDesc(buildLegacyIndex());

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(posts, null, 2), "utf8");

const noDate = posts.filter((p) => !p.date);
const noCover = posts.filter((p) => !p.cover);
const dflt = posts.filter((p) => p.cover && p.cover.includes("Default-Blog-Featured"));
const ownCss = posts.filter((p) => p.ownCss.length);
const ids = posts.map((p) => p.id).filter(Boolean);

console.log(`${posts.length} legacy posts -> ${OUT}`);
console.log(`  date range    : ${posts.at(-1)?.date?.slice(0, 10)} .. ${posts[0]?.date?.slice(0, 10)}`);
console.log(`  largest id    : ${Math.max(...ids)}`);
console.log(`  no date       : ${noDate.length}`);
console.log(`  no cover      : ${noCover.length}`);
console.log(`  default cover : ${dflt.length}`);
console.log(`  own CSS       : ${ownCss.length}`);
console.log(`  format distribution:`);
const fmt = {};
for (const p of posts) fmt[p.format] = (fmt[p.format] ?? 0) + 1;
for (const [k, v] of Object.entries(fmt)) console.log(`     ${k}: ${v}`);
console.log(`\n  newest 3:`);
for (const p of posts.slice(0, 3)) {
  console.log(`     ${p.date?.slice(0, 10)}  ${p.title.slice(0, 58)}`);
}
console.log(`  oldest 2:`);
for (const p of posts.slice(-2)) {
  console.log(`     ${p.date?.slice(0, 10)}  ${p.title.slice(0, 58)}`);
}
