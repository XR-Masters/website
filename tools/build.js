// content/news/*.md      -> site/news/<slug>/index.html       (/<slug>/)
// content/projects/*.md   -> site/projects/<slug>/index.html   (/xperiences/<slug>/)
// content/solutions/*.md  -> site/solutions/<slug>/index.html  (/solution/<slug>/)
// + sitemap, robots, birlesik index
//
// DIKKAT: dosyanin YERI (type.fileDir) ile ADRESI (type.sitePath) ayridir.
// Dosyalar kategori klasorlerinde toplu durur, URL'ler canli sitedekiyle
// birebir aynidir (F12). Cevirimi tools/lib/paths.js yapar; sunucu istegi
// oradan cozer, sitemap kanonik adresi oradan alir.
//
// Mevcut WordPress sayfalari yerinde kalir; sadece panelden gelenler uretilir.

import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, validatePost, isDraft } from "./lib/frontmatter.js";
import { assertSafeSlug, slugify } from "./lib/slug.js";
import { renderPost } from "./lib/render.js";
import { TYPES, loadTypeAssets } from "./lib/content-types.js";
import { buildLegacyIndex, sortByDateDesc, decodeEntities } from "./lib/legacy.js";
import { collectPages, buildSitemap, buildRobots } from "./lib/sitemap.js";
import { formsConfig, injectFormAction } from "./lib/forms.js";
import { rebuildNewsGrid, countCards, GRID_SIZE, rebuildProjectsGrid, countProjectCards } from "./lib/listing.js";
import { injectSolutionsDropdown, solutionItems } from "./lib/nav.js";
import { fillRecent, fillFeatured, fillMedia, fillCustomerSuccess, ensureCardCss } from "./lib/homepage.js";

const SITE = "site";
const GEN = path.join("tools", "generated");

// <yyyy-mm-dd>-<slug>.md
function readMarkdown(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith(".md")) continue;
    const m = /^(\d{4}-\d{2}-\d{2})-(.+)\.md$/.exec(file);
    if (!m) throw new Error(`Filename must be <yyyy-mm-dd>-<slug>.md: ${dir}/${file}`);
    const slug = assertSafeSlug(m[2]);
    const { data, body } = parseFrontmatter(
      fs.readFileSync(path.join(dir, file), "utf8"));
    if (!data.date) data.date = m[1];
    validatePost(data, { slug });
    out.push({ file, slug, data, body });
  }
  return out;
}

// site/ altindaki TUM .html dosyalari (nav her sayfada var).
function* allHtmlFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* allHtmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

function homeSolutionItems(html) {
  const start = html.indexOf("OUR SOLUTIONS AT A GLANCE");
  const end = html.indexOf("Customer Success Stories", start);
  if (start < 0 || end < 0) throw new Error("Homepage solutions section not found");
  return [...html.slice(start, end).matchAll(/<h2\b[^>]*elementor-cta__title[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map(([, raw]) => decodeEntities(raw.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()))
    .filter(Boolean)
    .map((title) => {
      const slug = assertSafeSlug(slugify(title.replace(/&/g, "and")));
      return { category: "solutions", slug, title, url: `/solution/${slug}/` };
    });
}

function main() {
  const newEntries = [];
  let published = 0, drafted = 0, removed = 0;

  for (const type of Object.values(TYPES)) {
    const all = readMarkdown(type.contentDir);
    if (!all.length) {
      console.log(`${type.label.padEnd(10)} : icerik yok (${type.contentDir})`);
      continue;
    }
    const assets = loadTypeAssets(type.key);
    const live = all.filter((p) => !isDraft(p.data));
    const drafts = all.filter((p) => isDraft(p.data));

    console.log(`${type.label.padEnd(10)} : ${all.length} dosya `
      + `(${live.length} yayinda, ${drafts.length} taslak)`);

    for (const post of live) {
      const { html, entry } = renderPost(post, assets);
      const dir = path.join(SITE, type.fileDir, entry.slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), html, "utf8");
      newEntries.push(entry);
      published++;
      console.log(`   + ${entry.slug}  (id ${entry.id}, ${html.length.toLocaleString()} krk)`);
    }

    // taslaga cekilen daha once yayinlanmissa sayfasini kaldir
    for (const d of drafts) {
      drafted++;
      const dir = path.join(SITE, type.fileDir, d.slug);
      const file = path.join(dir, "index.html");
      if (fs.existsSync(file)
        && fs.readFileSync(file, "utf8").includes('class="xrm-schema"')) {
        fs.rmSync(dir, { recursive: true, force: true });
        removed++;
        console.log(`   - ${d.slug} (taslak oldu, sayfa kaldirildi)`);
      }
    }
  }

  // birlesik index: eski WordPress + panelden gelenler
  const legacy = [];
  for (const type of Object.values(TYPES)) {
    if (type.skipLegacy) continue;          // bkz. content-types: solutions
    const dir = path.join(SITE, type.fileDir);
    if (!fs.existsSync(dir)) continue;
    for (const p of buildLegacyIndex(dir, { marker: type.legacyMarker })) {
      legacy.push({ ...p, category: type.key });
    }
  }
  const combined = sortByDateDesc([...legacy, ...newEntries]);
  fs.mkdirSync(GEN, { recursive: true });
  fs.writeFileSync(path.join(GEN, "posts-index.json"),
    JSON.stringify(combined, null, 2), "utf8");

  // /news/ gridini TUM news postlariyla (tarih sirali) yeniden uretir: ilk
  // GRID_SIZE gorunur, kalani gizli + client-side "Load More" ile acilir. Statik
  // sitede EAEL'in admin-ajax "Load More"u calismaz; rebuildNewsGrid onu degistirir.
  const newsPage = path.join(SITE, "news", "index.html");
  const newsList = combined.filter((e) => e.category === "news");  // combined zaten tarihe gore sirali
  if (newsList.length && fs.existsSync(newsPage)) {
    const before = fs.readFileSync(newsPage, "utf8");
    const after = rebuildNewsGrid(before, newsList);
    if (after !== before) fs.writeFileSync(newsPage, after, "utf8");
    console.log(`news grid  : ${countCards(after)} kart (ilk ${GRID_SIZE} gorunur)`);
  }

  // /projects/ gridi: TUM projeler (eski /xperiences/ + panelden yeniler) tek
  // tip kartla, 2 YAN YANA. Loop grid'in ici her build'de indeksten uretilir.
  const projectsPage = path.join(SITE, "projects", "index.html");
  const projectList = combined.filter((e) => e.category === "projects");
  if (projectList.length && fs.existsSync(projectsPage)) {
    const before = fs.readFileSync(projectsPage, "utf8");
    const after = rebuildProjectsGrid(before, projectList);
    if (after !== before) fs.writeFileSync(projectsPage, after, "utf8");
    console.log(`proj grid  : ${countProjectCards(after)} kart (2 kolon)`);
  }

  // Homepage sections are rebuilt from the FULL index by date (newest first);
  // `combined` is already sortByDateDesc. This makes each section show exactly
  // the newest N regardless of publish order:
  //   Featured       = newest 2 tagged "featured" -> "Updates & Recent"
  //                    altindaki 2 BUYUK postun gridine (ayri serit yok)
  //   Post grid      = "most-recent" etiketliler ONDE (pin), kalan slotlar en
  //                    yeni diger news postlariyla 9'a TAMAMLANIR. Etiket tek
  //                    basina gridi daraltmaz; sadece one tasir.
  //   Media          = newest 2 tagged "media" (prepended to existing cards)
  // A featured/media post also shows in the grid (shows in BOTH).
  const hasSec = (e, s) => Array.isArray(e.sections) && e.sections.includes(s);
  const newsAll = combined.filter((e) => e.category === "news");
  const featured = newsAll.filter((e) => hasSec(e, "featured")).slice(0, 2);
  const media = newsAll.filter((e) => hasSec(e, "media")).slice(0, 2);
  // Etiketliler one (tarih sirasi korunur), sonra kalan en yeni news -> 9'a tamamla.
  // newsAll zaten tarihe gore sirali; dedup yok cunku iki liste kesismez.
  const pinned = newsAll.filter((e) => hasSec(e, "most-recent"));
  const postGrid = [...pinned, ...newsAll.filter((e) => !hasSec(e, "most-recent"))].slice(0, 9);
  // Customer Success: tur farketmez (news/projects), logosu olanlar.
  const custSuccess = newEntries.filter((e) =>
    e.sections.includes("customer-success") && e.logo);
  const homePage = path.join(SITE, "index.html");
  const homeBase = path.join(GEN, "home-base.html");
  let homepageSolutions = [];
  if (fs.existsSync(homePage)) {
    // PRISTINE TEMEL: homepage HER build TEMIZ temelden uretilir, asla kendi
    // ciktisindan. Canli container'da runBuild site/index.html'i mutasyona
    // ugratiyordu; onu kaynak alinca "asagi itilen" featured/media kart kalici
    // kaybolup silince geri gelmiyordu (stack geri gelmezdi). Temeli bir kez
    // sakla (Docker ilk build'i COPY'li TEMIZ dosyada calisir); boylece her
    // build = temel + guncel postlar -> silince onceki otomatik geri gelir.
    if (!fs.existsSync(homeBase)) {
      const cur = fs.readFileSync(homePage, "utf8");
      if (cur.includes("<!--xrm-card-css-->")) {
        throw new Error("home-base.html yok ama site/index.html zaten enjekte "
          + "edilmis. Once temiz (commit'li) site/index.html ile build calistir.");
      }
      fs.copyFileSync(homePage, homeBase);
    }
    const base = fs.readFileSync(homeBase, "utf8");
    homepageSolutions = homeSolutionItems(base);
    // Recent 9-grid (desktop-3), Featured 2 buyuk grid (desktop-2), Media, logolar.
    // Gridler kolon-sinifindan ayrildigi icin sira onemsiz.
    // Hic news postu YOKSA taban (legacy) grid'e dokunma: homepage bos/kirik
    // gorunmesin. Ilk news postu gelince grid en yeni 9'la degisir.
    let after = postGrid.length ? fillRecent(base, postGrid) : base;
    after = fillFeatured(after, featured);
    after = fillMedia(after, media);
    after = fillCustomerSuccess(after, custSuccess);
    after = ensureCardCss(after);              // kapak thumbnail'lerini sabit kutuya oturt
    fs.writeFileSync(homePage, after, "utf8");
    console.log(`home       : featured ${featured.length}, post ${postGrid.length}, `
      + `media ${media.length}, logos ${custSuccess.length}`);
  }

  // Inject after rebuilding the homepage so the fresh HTML keeps its menu.
  const navSolutions = solutionItems([...homepageSolutions, ...combined]);
  let touched = 0;
  for (const file of allHtmlFiles(SITE)) {
    const before = fs.readFileSync(file, "utf8");
    const after = injectSolutionsDropdown(before, navSolutions);
    if (after !== before) { fs.writeFileSync(file, after, "utf8"); touched++; }
  }
  console.log(`nav menu   : ${navSolutions.length} solution, ${touched} sayfa`);

  // site/forms/*.html: formlari yapilandirilan API'ye bagla. Adres yoksa
  // (FORMS_ENDPOINT / config/forms.json bos) sayfalara DOKUNULMAZ.
  const formsDir = path.join(SITE, "forms");
  const cfg = formsConfig();
  if (cfg.endpoint && fs.existsSync(formsDir)) {
    let wired = 0;
    for (const f of fs.readdirSync(formsDir).filter((n) => n.endsWith(".html"))) {
      const file = path.join(formsDir, f);
      const before = fs.readFileSync(file, "utf8");
      const after = injectFormAction(before,
        { endpoint: cfg.endpoint, name: f.replace(/\.html$/, ""), redirect: cfg.redirect });
      if (after !== before) { fs.writeFileSync(file, after, "utf8"); wired++; }
    }
    console.log(`form       : ${wired} sayfa API'ye bagli`);
  } else if (fs.existsSync(formsDir)) {
    console.log("form       : API adresi yok (FORMS_ENDPOINT bos) -- formlar baglanmadi");
  }

  const pages = collectPages(SITE);
  fs.writeFileSync(path.join(SITE, "sitemap.xml"),
    buildSitemap(pages, { posts: combined }), "utf8");
  fs.writeFileSync(path.join(SITE, "robots.txt"), buildRobots(), "utf8");

  const byCat = {};
  for (const p of combined) byCat[p.category] = (byCat[p.category] ?? 0) + 1;

  console.log(`\nyayinlandi : ${published}   taslak: ${drafted}   kaldirilan: ${removed}`);
  console.log(`index      : ${combined.length} icerik `
    + Object.entries(byCat).map(([k, v]) => `${k}=${v}`).join(" "));
  console.log(`sitemap    : ${pages.length} sayfa`);
}

main();
