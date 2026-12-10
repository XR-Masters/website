// Canli WordPress sitesindeki bir sayfayi statik kopyaya cek.
//
//   node tools/fetch-live-page.mjs about-us
//
// Neden: site/ ihrac edilmis bir kopya (F1). Canli sayfa guncellenince bizdeki
// surum eskiyor (about-us'ta yasandi). Bu script sayfayi indirir, KENDI alan
// adimizdaki adresleri kok-mutlak yola cevirir (ihracin kullandigi bicim) ve
// sayfanin ihtiyac duydugu ama bizde OLMAYAN wp-content dosyalarini indirir.
// Mevcut dosyalarin uzerine yazmaz; nav/dropdown enjeksiyonlari sonraki
// `node tools/build.js` ile kendiliginden geri gelir.

import fs from "node:fs";
import path from "node:path";

const ORIGIN = "https://www.xr-masters.com";
const SITE = "site";

const slug = process.argv[2];
if (!slug) { console.error("kullanim: node tools/fetch-live-page.mjs <slug>"); process.exit(1); }
if (!/^[a-z0-9][a-z0-9\-/]*$/.test(slug)) { console.error("gecersiz slug"); process.exit(1); }

async function get(url) {
  const r = await fetch(url, { redirect: "follow" });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
}

// Ihracin bicimi: href/src/url() icindeki kendi alan adimiz kok-mutlak olur,
// AMA canonical, og:*/twitter:* ve ld+json MUTLAK kalir (SEO). Bu yuzden
// sadece baglanti/varlik niteliklerine dokunuyoruz.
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
console.log(`${out}: ${before.length.toLocaleString()} -> ${html.length.toLocaleString()} krk`);

// Sayfanin kullandigi yerel dosyalar: eksik olanlari indir.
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
console.log(`eksik dosya: ${got} indirildi, ${miss} alinamadi`);
console.log("simdi: node tools/build.js  (nav/dropdown enjeksiyonlari icin)");
