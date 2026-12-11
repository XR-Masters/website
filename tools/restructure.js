// Export folder names -> the REAL live URL structure.
//
// The export placed everything in numbered Turkish folders (1-ana-sayfalar, ...).
// Those are organisational folders, not URLs. The real URLs are in
// tools/generated/live-urls.txt (fetched from the production sitemap).
//
// Two phases, run separately so the git diff stays readable:
//
//   node tools/restructure.js --rewrite [--dry]   rewrite HTML in place
//   node tools/restructure.js --move    [--dry]   rename folders
//
// Phase 1 makes every reference root-absolute (/wp-content/...). This makes
// folder depth irrelevant -- that is what makes moving safe -- and it also
// fixes a latent bug: the templates in tools/generated were cut from pages at
// depth 2 and contain '../../' paths, which would break as soon as a new post
// is generated at depth 1.
//
// Page references are also run through MAP so that internal links point
// directly to the new URL instead of requiring a redirect.

import fs from "node:fs";
import path from "node:path";
import { SITE_URL } from "./lib/render.js";

const SITE = "site";
const GEN = path.join("tools", "generated");
const DRY = process.argv.includes("--dry");
const DO_REWRITE = process.argv.includes("--rewrite");
const DO_MOVE = process.argv.includes("--move");

if (!DO_REWRITE && !DO_MOVE) {
  console.error("Choose a phase: --rewrite or --move  (optional --dry)");
  process.exit(2);
}

// folder prefix -> real URL prefix. Order does not matter; prefixes do not overlap.
const MAP = [
  ["1-ana-sayfalar/", ""],
  ["2-blog-haberler/", ""],
  ["3-deneyimler/", "xperiences/"],
  ["4-cozumler/", "solution/"],
  ["5-referans-logolari/", "elementor_reflogo/"],
];

const ASSET_TOP = new Set(["wp-content", "wp-includes", "_ext", "cdn-cgi", "assets"]);
const ATTR = /\b(?:src|href|poster|data-src|data-lazy-src|data-original|data-bg|data-background|data-thumb|data-large_image|data-rocket-src|data-srcset|data-lazy-srcset|srcset)\s*=\s*(["'])([^"']*)\1/gi;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
const SCRIPT = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi;
const SKIP = /^(data:|https?:|\/\/|mailto:|tel:|javascript:|#|\{\{|%3c)/i;

function mapPath(raw) {
  for (const [from, to] of MAP) {
    if (raw.startsWith(from)) return to + raw.slice(from.length);
  }
  return raw;
}

function allPages() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const rel = path.relative(SITE, path.join(dir, e.name)).split(path.sep).join("/");
      if (ASSET_TOP.has(rel.split("/")[0])) continue;
      if (fs.existsSync(path.join(dir, e.name, "index.html"))) out.push(rel);
      walk(path.join(dir, e.name));
    }
  };
  if (fs.existsSync(path.join(SITE, "index.html"))) out.push("");
  walk(SITE);
  return out.sort();
}

// --- check: does the mapping produce exactly the live URL set? ---
function assertMatchesLive(pages) {
  const f = path.join(GEN, "live-urls.txt");
  if (!fs.existsSync(f)) {
    throw new Error(`${f} missing. Fetch the production sitemap first.`);
  }
  const live = new Set(fs.readFileSync(f, "utf8").split(/\r?\n/)
    .map((l) => l.trim()).filter(Boolean)
    .map((u) => u.replace(/^https?:\/\/(www\.)?xr-masters\.com\/?/, "").replace(/\/$/, "")));
  const mapped = new Set(pages.map((p) => mapPath(p)));

  const onlyMapped = [...mapped].filter((x) => !live.has(x));
  const onlyLive = [...live].filter((x) => !mapped.has(x));
  console.log(`  pages on disk  : ${pages.length}`);
  console.log(`  live URLs      : ${live.size}`);
  console.log(`  match after map: ${mapped.size - onlyMapped.length}`);
  if (onlyMapped.length || onlyLive.length) {
    console.log(`\n  !! mapping does not match`);
    for (const x of onlyMapped.slice(0, 10)) console.log(`     only on disk: /${x}`);
    for (const x of onlyLive.slice(0, 10)) console.log(`     only live   : /${x}`);
    throw new Error("mapping diverges from the live URL set - aborted");
  }
  console.log(`  mapping matches 1:1`);
}

// Relative ref -> path from site root. No decode/encode pass: that would break
// '&amp;' and %-codes in file names. Pure string work.
function resolveRaw(ref, pageRel) {
  const m = /^([^?#]*)([?#][\s\S]*)?$/.exec(ref);
  let p = m[1];
  const suffix = m[2] ?? "";
  let up = 0;
  while (p.startsWith("../")) { p = p.slice(3); up++; }
  while (p.startsWith("./")) p = p.slice(2);
  if (p.includes("../")) return null;                 // '..' in the middle: leave it
  const segs = pageRel === "" ? [] : pageRel.split("/");
  if (up > segs.length) return null;                  // points outside the site
  const base = segs.slice(0, segs.length - up);
  if (p === "") return { full: base.join("/") + "/", suffix };
  return { full: [...base, ...p.split("/")].join("/"), suffix };
}

const stats = {
  files: 0, changed: 0, refs: 0, rewritten: 0, pageRefs: 0,
  canonical: 0, ogUrl: 0, skippedOutside: 0,
};

function makeTransform(pageRel, pageSet) {
  return (val) => {
    if (!val || SKIP.test(val)) return val;
    stats.refs++;
    const r = resolveRaw(val, pageRel);
    if (!r) { stats.skippedOutside++; return val; }  // could not resolve: leave alone
    const bare = r.full.replace(/\/$/, "");
    let out = r.full;
    if (pageSet.has(bare)) {
      const mapped = mapPath(bare);
      out = r.full.endsWith("/") ? mapped + "/" : mapped;
      stats.pageRefs++;
    }
    stats.rewritten++;
    return "/" + out.replace(/^\/+/, "") + r.suffix;
  };
}

// Only the script CONTENT is left untouched (JSON config with absolute URLs;
// the survey found zero relative paths there). The open tag IS processed:
// it may contain src="...". audit.js scans exactly the same zone -- the two
// must agree, otherwise the audit checks something different from what we rewrite.
function outsideScripts(html, fn) {
  const parts = [];
  let last = 0;
  for (const m of html.matchAll(SCRIPT)) {
    parts.push(fn(html.slice(last, m.index)));
    parts.push(fn(m[1]));              // <script src="..."> yes
    parts.push(m[2]);                  // content no
    parts.push(m[3]);
    last = m.index + m[0].length;
  }
  parts.push(fn(html.slice(last)));
  return parts.join("");
}

function rewriteSegment(seg, tf) {
  let out = seg.replace(ATTR, (full, q, val) => {
    const isSrcset = /srcset/i.test(full.slice(0, full.indexOf("=")));
    const nv = isSrcset
      ? val.split(",").map((part) => {
        const t = part.trim();
        if (!t) return part;
        const sp = t.indexOf(" ");
        const url = sp === -1 ? t : t.slice(0, sp);
        const desc = sp === -1 ? "" : t.slice(sp);
        return tf(url) + desc;
      }).join(", ")
      : tf(val);
    if (nv === val) return full;
    return full.slice(0, full.length - (val.length + 2)) + q + nv + q;
  });
  out = out.replace(CSS_URL, (full, val) => {
    const nv = tf(val.trim());
    return nv === val.trim() ? full : full.replace(val, nv);
  });
  return out;
}

// ---------------- phase 1: rewrite ----------------
function phaseRewrite() {
  const pages = allPages();
  const pageSet = new Set(pages);
  console.log(`=== mapping check ===`);
  assertMatchesLive(pages);

  console.log(`\n=== phase 1: rewrite HTML ${DRY ? "(DRY)" : ""} ===`);
  for (const p of pages) {
    const dir = p === "" ? SITE : path.join(SITE, ...p.split("/"));
    const file = path.join(dir, "index.html");
    const before = fs.readFileSync(file, "utf8");
    const tf = makeTransform(p, pageSet);

    let html = outsideScripts(before, (seg) => rewriteSegment(seg, tf));

    // canonical + og:url -> the new, real URL for this page
    const myUrl = `${SITE_URL}/${mapPath(p)}${mapPath(p) === "" ? "" : "/"}`;
    html = html.replace(/(<link rel="canonical" href=")([^"]*)(")/i,
      (m, a, v, c) => { if (v === myUrl) return m; stats.canonical++; return a + myUrl + c; });
    html = html.replace(/(<meta property="og:url" content=")([^"]*)(")/i,
      (m, a, v, c) => { if (v === myUrl) return m; stats.ogUrl++; return a + myUrl + c; });

    stats.files++;
    if (html !== before) {
      stats.changed++;
      if (!DRY) fs.writeFileSync(file, html, "utf8");
    }
  }

  console.log(`  files scanned       : ${stats.files}`);
  console.log(`  files changed       : ${stats.changed}`);
  console.log(`  references seen     : ${stats.refs.toLocaleString()}`);
  console.log(`  made root-absolute  : ${stats.rewritten.toLocaleString()}`);
  console.log(`     of which to page : ${stats.pageRefs.toLocaleString()}`);
  console.log(`  outside site (skipped): ${stats.skippedOutside}`);
  console.log(`  canonical updated   : ${stats.canonical}`);
  console.log(`  og:url updated      : ${stats.ogUrl}`);
  if (DRY) console.log(`\n  (nothing written - --dry)`);
}

// ---------------- phase 2: move ----------------
function phaseMove() {
  const pages = allPages();
  console.log(`=== mapping check ===`);
  assertMatchesLive(pages);

  // Move only the FILES per page, not the folder itself. A page can be the
  // parent of other pages at the same time (xr-masters-creators-society has
  // /creators and /developers underneath); renaming whole folders would then
  // deadlock on a destination folder just created by a child.
  const moves = pages
    .filter((p) => p !== "" && mapPath(p) !== p)
    .map((p) => ({ from: p, to: mapPath(p) }));

  console.log(`\n=== phase 2: move ${moves.length} pages ${DRY ? "(DRY)" : ""} ===`);

  const collisions = [];
  for (const m of moves) {
    const dstFile = path.join(SITE, ...m.to.split("/"), "index.html");
    if (fs.existsSync(dstFile)) collisions.push(m.to);
  }
  if (collisions.length) {
    for (const c of collisions.slice(0, 10)) console.log(`  !! index.html already exists: ${c}`);
    throw new Error(`${collisions.length} destination path(s) occupied - aborted`);
  }

  let done = 0;
  for (const m of moves) {
    const src = path.join(SITE, ...m.from.split("/"));
    const dst = path.join(SITE, ...m.to.split("/"));
    if (!DRY) {
      fs.mkdirSync(dst, { recursive: true });
      for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        if (e.isDirectory()) continue;                 // sub-pages are moved separately
        fs.renameSync(path.join(src, e.name), path.join(dst, e.name));
      }
    }
    done++;
    if (done <= 5) console.log(`  ${m.from}/  ->  ${m.to}/`);
  }
  console.log(`  ... ${done} moved`);

  // clean up leftover empty folders, deepest first
  if (!DRY) {
    const dirs = [];
    const scan = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        const full = path.join(d, e.name);
        scan(full);
        dirs.push(full);
      }
    };
    for (const [from] of MAP) {
      const root = path.join(SITE, from.replace(/\/$/, ""));
      if (fs.existsSync(root)) { scan(root); dirs.push(root); }
    }
    let gone = 0;
    for (const d of dirs) {
      if (fs.existsSync(d) && !fs.readdirSync(d).length) { fs.rmdirSync(d); gone++; }
    }
    console.log(`  empty folders removed: ${gone}`);
    for (const [from] of MAP) {
      const root = path.join(SITE, from.replace(/\/$/, ""));
      if (fs.existsSync(root)) {
        console.log(`  !! ${from} still exists: ${fs.readdirSync(root).slice(0, 5).join(", ")}`);
      }
    }
  }

  // remove empty numbered folders
  if (!DRY) {
    for (const [from] of MAP) {
      const d = path.join(SITE, from.replace(/\/$/, ""));
      if (fs.existsSync(d)) {
        const left = fs.readdirSync(d);
        if (!left.length) { fs.rmdirSync(d); console.log(`  empty folder removed: ${from}`); }
        else console.log(`  !! ${from} not empty, ${left.length} remaining: ${left.slice(0, 5).join(", ")}`);
      }
    }
  }
  if (DRY) console.log(`\n  (nothing moved - --dry)`);
}

if (DO_REWRITE) phaseRewrite();
if (DO_MOVE) phaseMove();
