// content/news/*.md      -> site/news/<slug>/index.html       (/<slug>/)
// content/projects/*.md   -> site/projects/<slug>/index.html   (/xperiences/<slug>/)
// content/solutions/*.md  -> site/solutions/<slug>/index.html  (/solution/<slug>/)
// + sitemap, robots, combined index
//
// NOTE: a file's LOCATION (type.fileDir) differs from its ADDRESS (type.sitePath).
// Files are grouped in category folders, but URLs match the live site exactly (F12).
// The mapping is handled by tools/lib/paths.js; the server resolves requests
// from there, and the sitemap reads canonical addresses from there too.
//
// Existing WordPress pages stay in place; only panel-generated content is built.

import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, validatePost, isDraft } from "./lib/frontmatter.js";
import { assertSafeSlug, slugify } from "./lib/slug.js";
import { renderPost } from "./lib/render.js";
import { TYPES, loadTypeAssets } from "./lib/content-types.js";
import { buildLegacyIndex, sortByDateDesc, decodeEntities } from "./lib/legacy.js";
import { collectPages, buildSitemap, buildRobots } from "./lib/sitemap.js";
import { formsConfig, injectFormAction } from "./lib/forms.js";
import {
  rebuildNewsGrid, countCards, GRID_SIZE,
  rebuildProjectsGrid, countProjectCards, rebuildRelatedProjects,
} from "./lib/listing.js";
import { injectSolutionsDropdown, solutionItems } from "./lib/nav.js";
import { readShell, applyShell, SHELL_DIR } from "./lib/shell.js";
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

// Every .html file under site/ (the nav is on every page). site/header-footer/
// holds the shared header and footer themselves -- they are the source, not
// pages, so they are never injected into.
function* allHtmlFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== SHELL_DIR) yield* allHtmlFiles(p); }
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
      console.log(`${type.label.padEnd(10)} : no content (${type.contentDir})`);
      continue;
    }
    const assets = loadTypeAssets(type.key);
    const live = all.filter((p) => !isDraft(p.data));
    const drafts = all.filter((p) => isDraft(p.data));

    console.log(`${type.label.padEnd(10)} : ${all.length} files `
      + `(${live.length} published, ${drafts.length} draft)`);

    for (const post of live) {
      const { html, entry } = renderPost(post, assets);
      const dir = path.join(SITE, type.fileDir, entry.slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), html, "utf8");
      newEntries.push(entry);
      published++;
      console.log(`   + ${entry.slug}  (id ${entry.id}, ${html.length.toLocaleString()} chars)`);
    }

    // if a post was previously published and is now a draft, remove its page
    for (const d of drafts) {
      drafted++;
      const dir = path.join(SITE, type.fileDir, d.slug);
      const file = path.join(dir, "index.html");
      if (fs.existsSync(file)
        && fs.readFileSync(file, "utf8").includes('class="xrm-schema"')) {
        fs.rmSync(dir, { recursive: true, force: true });
        removed++;
        console.log(`   - ${d.slug} (now a draft, page removed)`);
      }
    }
  }

  // combined index: legacy WordPress + panel-generated entries
  const legacy = [];
  for (const type of Object.values(TYPES)) {
    if (type.skipLegacy) continue;          // see content-types: solutions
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

  // Rebuild the /news/ grid with ALL news posts (sorted by date): first
  // GRID_SIZE are visible, the rest are hidden + revealed by client-side "Load More".
  // EAEL's admin-ajax "Load More" does not work on a static site; rebuildNewsGrid replaces it.
  const newsPage = path.join(SITE, "news", "index.html");
  const newsList = combined.filter((e) => e.category === "news");  // combined is already date-sorted
  if (newsList.length && fs.existsSync(newsPage)) {
    const before = fs.readFileSync(newsPage, "utf8");
    const after = rebuildNewsGrid(before, newsList);
    if (after !== before) fs.writeFileSync(newsPage, after, "utf8");
    console.log(`news grid  : ${countCards(after)} cards (first ${GRID_SIZE} visible)`);
  }

  // /projects/ grid: ALL projects (legacy /xperiences/ + new panel ones) with a
  // single card type, 2 COLUMNS. The loop grid content is rebuilt from the index on every build.
  const projectsPage = path.join(SITE, "projects", "index.html");
  const projectList = combined.filter((e) => e.category === "projects");
  if (projectList.length && fs.existsSync(projectsPage)) {
    const before = fs.readFileSync(projectsPage, "utf8");
    const after = rebuildProjectsGrid(before, projectList);
    if (after !== before) fs.writeFileSync(projectsPage, after, "utf8");
    console.log(`proj grid  : ${countProjectCards(after)} cards (2 columns)`);
  }

  // "Other Projects" sidebar on every single project page: rebuilt from the index,
  // newest first, with the page itself left out. It used to be a frozen copy of
  // whatever WordPress rendered on export day -- the same three cards everywhere,
  // one of them the page you were reading. Also renames the Xperiences wording.
  const projectsDir = path.join(SITE, "projects");
  if (projectList.length && fs.existsSync(projectsDir)) {
    let related = 0;
    for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(projectsDir, entry.name, "index.html");
      if (!fs.existsSync(file)) continue;
      const before = fs.readFileSync(file, "utf8");
      const after = rebuildRelatedProjects(before, projectList, entry.name);
      if (after !== before) { fs.writeFileSync(file, after, "utf8"); related++; }
    }
    console.log(`related    : ${related} project pages refreshed`);
  }

  // Homepage sections are rebuilt from the FULL index by date (newest first);
  // `combined` is already sortByDateDesc. This makes each section show exactly
  // the newest N regardless of publish order:
  //   Featured       = newest 2 tagged "featured" -> "Updates & Recent"
  //                    fills the 2 LARGE posts grid below that heading (no separate stripe)
  //   Post grid      = "most-recent"-tagged posts FIRST (pinned), remaining slots filled
  //                    with the newest other news posts up to 9. The tag alone does not
  //                    shrink the grid; it only moves items to the front.
  //   Media          = newest 2 tagged "media" (prepended to existing cards)
  // A featured/media post also shows in the grid (shows in BOTH).
  const hasSec = (e, s) => Array.isArray(e.sections) && e.sections.includes(s);
  const newsAll = combined.filter((e) => e.category === "news");
  const featured = newsAll.filter((e) => hasSec(e, "featured")).slice(0, 2);
  const media = newsAll.filter((e) => hasSec(e, "media")).slice(0, 2);
  // Pinned posts first (date order preserved within pins), then remaining newest news -> fill to 9.
  // newsAll is already date-sorted; no dedup needed because the two lists are disjoint.
  const pinned = newsAll.filter((e) => hasSec(e, "most-recent"));
  const postGrid = [...pinned, ...newsAll.filter((e) => !hasSec(e, "most-recent"))].slice(0, 9);
  // Customer Success: any type (news/projects), must have a logo.
  const custSuccess = newEntries.filter((e) =>
    e.sections.includes("customer-success") && e.logo);
  const homePage = path.join(SITE, "index.html");
  const homeBase = path.join(GEN, "home-base.html");
  let homepageSolutions = [];
  if (fs.existsSync(homePage)) {
    // PRISTINE BASE: the homepage is always built from the clean base, never
    // from its own previous output. In the live container runBuild was mutating
    // site/index.html; using that as the source meant "pushed-down"
    // featured/media cards would permanently disappear when deleted (the stack
    // could not recover). Save the base once (Docker's first build runs on the
    // clean COPY'd file); from then on every build = base + current posts ->
    // deleting a post automatically restores the previous state.
    if (!fs.existsSync(homeBase)) {
      const cur = fs.readFileSync(homePage, "utf8");
      if (cur.includes("<!--xrm-card-css-->")) {
        throw new Error("home-base.html missing but site/index.html is already injected. "
          + "Run the build with the clean (committed) site/index.html first.");
      }
      fs.copyFileSync(homePage, homeBase);
    }
    const base = fs.readFileSync(homeBase, "utf8");
    homepageSolutions = homeSolutionItems(base);
    // Recent 9-grid (desktop-3), Featured 2-large-grid (desktop-2), Media, logos.
    // Grids are independent of column classes, so order does not matter.
    // If there are NO news posts, leave the base (legacy) grid untouched so the
    // homepage does not appear empty/broken. The grid switches to the newest 9 when
    // the first news post is published.
    let after = postGrid.length ? fillRecent(base, postGrid) : base;
    after = fillFeatured(after, featured);
    after = fillMedia(after, media);
    after = fillCustomerSuccess(after, custSuccess);
    after = ensureCardCss(after);              // lock cover thumbnails into a fixed box
    fs.writeFileSync(homePage, after, "utf8");
    console.log(`home       : featured ${featured.length}, post ${postGrid.length}, `
      + `media ${media.length}, logos ${custSuccess.length}`);
  }

  // Inject after rebuilding the homepage so the fresh HTML keeps its menu.
  // Shared header/footer FIRST, then the dropdown -- the dropdown lives inside
  // the header, so the header has to be the current one before it goes in.
  const navSolutions = solutionItems([...homepageSolutions, ...combined]);
  const shell = readShell(SITE);
  let touched = 0, shelled = 0;
  for (const file of allHtmlFiles(SITE)) {
    const before = fs.readFileSync(file, "utf8");
    const withShell = applyShell(before, shell);
    if (withShell !== before) shelled++;
    const after = injectSolutionsDropdown(withShell, navSolutions);
    if (after !== before) { fs.writeFileSync(file, after, "utf8"); touched++; }
  }
  console.log(`shell      : ${shell ? `${shelled} pages got the shared header/footer` : `no site/${SHELL_DIR}/ -- skipped`}`);
  console.log(`nav menu   : ${navSolutions.length} solutions, ${touched} pages`);

  // site/forms/*.html: wire forms to the configured API endpoint. If the address
  // is missing (FORMS_ENDPOINT / config/forms.json empty), pages are NOT touched.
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
    console.log(`form       : ${wired} pages wired to API`);
  } else if (fs.existsSync(formsDir)) {
    console.log("form       : no API endpoint (FORMS_ENDPOINT empty) -- forms not wired");
  }

  const pages = collectPages(SITE);
  fs.writeFileSync(path.join(SITE, "sitemap.xml"),
    buildSitemap(pages, { posts: combined }), "utf8");
  fs.writeFileSync(path.join(SITE, "robots.txt"), buildRobots(), "utf8");

  const byCat = {};
  for (const p of combined) byCat[p.category] = (byCat[p.category] ?? 0) + 1;

  console.log(`\npublished  : ${published}   draft: ${drafted}   removed: ${removed}`);
  console.log(`index      : ${combined.length} entries `
    + Object.entries(byCat).map(([k, v]) => `${k}=${v}`).join(" "));
  console.log(`sitemap    : ${pages.length} pages`);
}

main();
