// site/ icindeki sayfalarin URL -> icerik parmak izi haritasi.
//
//   node tools/url-map.mjs > before.json      # tasimadan ONCE
//   node tools/url-map.mjs --diff before.json # tasimadan SONRA karsilastir
//
// Neden: dosyalari klasorlere tasirken hicbir ADRESIN kaybolmadigini veya
// baska bir sayfaya dusmedigini kanitlamak icin. Harita URL'den uretilir,
// dosya yolundan degil: yerlesim degisse de ayni URL ayni icerigi vermeli.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileRelToUrl } from "./lib/paths.js";

const SITE = "site";
const SKIP = new Set(["wp-content", "wp-includes", "cdn-cgi", "assets", "elementor_reflogo"]);

function map() {
  const out = {};
  const add = (file, url) => {
    out[url] = crypto.createHash("sha1")
      .update(fs.readFileSync(file)).digest("hex").slice(0, 12);
  };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(SITE, p).split(path.sep).join("/");
      if (SKIP.has(rel.split("/")[0])) continue;
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith(".html")) continue;
      add(p, fileRelToUrl(rel));
    }
  };
  walk(SITE);
  return out;
}

const now = map();
const i = process.argv.indexOf("--diff");
if (i === -1) {
  process.stdout.write(JSON.stringify(now, null, 0));
} else {
  const before = JSON.parse(fs.readFileSync(process.argv[i + 1], "utf8"));
  const gone = Object.keys(before).filter((u) => !(u in now));
  const added = Object.keys(now).filter((u) => !(u in before));
  const changed = Object.keys(before).filter((u) => u in now && now[u] !== before[u]);
  console.log(`URL once: ${Object.keys(before).length}  simdi: ${Object.keys(now).length}`);
  console.log(`KAYBOLAN : ${gone.length}`); gone.slice(0, 15).forEach((u) => console.log("   -", u));
  console.log(`YENI     : ${added.length}`); added.slice(0, 15).forEach((u) => console.log("   +", u));
  console.log(`ICERIGI DEGISEN: ${changed.length}`); changed.slice(0, 10).forEach((u) => console.log("   ~", u));
  process.exit(gone.length ? 1 : 0);
}
