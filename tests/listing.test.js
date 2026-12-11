import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderCard, prependCards, countCards, humanDate, GRID_SIZE, removeCard,
  rebuildNewsGrid, rebuildProjectsGrid, countProjectCards, renderProjectCard,
} from "../tools/lib/listing.js";

// --- /projects/ grid: single card type, 2 columns ---
// Real page skeleton: loop-grid widget (1 column on desktop) + loop container.
const projPage = (...items) =>
  `<head></head><div class="elementor-element elementor-element-5e4273df elementor-grid-1 `
  + `elementor-grid-tablet-2 elementor-widget elementor-widget-loop-grid" data-id="5e4273df">`
  + `<div class="elementor-loop-container elementor-grid" role="list">${items.join("")}</div>`
  // Elementor AJAX load-more section (does not work statically, gets replaced)
  + `<span class="e-load-more-spinner"><svg></svg></span>`
  + `<div class="e-load-more-anchor" data-page="1" data-max-page="3"></div>`
  + `<div class="e-loop__load-more elementor-button-wrapper">`
  + `<a class="elementor-button" role="button">Load More</a></div>`
  + `<div class="e-load-more-message"></div>`
  + `</div><body></body>`;

const oldLoopItem = (slug) =>
  `<div data-elementor-type="loop-item" class="elementor e-loop-item">`
  + `<a href="/xperiences/${slug}/">eski tile</a></div>`;

const projs = () => ([
  { slug: "yeni-proje", title: "Yeni Proje", teaser: "Ozet", cover: "assets/x.webp",
    url: "/xperiences/yeni-proje/" },
  { slug: "eski-proje", title: "Eski Proje", description: "Eski ozet",
    cover: "https://site/x.jpg", url: "/xperiences/eski-proje/" },
]);

test("renderProjectCard: XSS escaped, cover path becomes root-absolute", () => {
  const c = renderProjectCard({
    slug: "x", title: "<script>alert(1)</script>", teaser: "a & b",
    cover: "assets/blog/x.webp", url: "/xperiences/x/",
  });
  assert.ok(!c.includes("<script>"), "title must be escaped");
  assert.match(c, /src="\/assets\/blog\/x\.webp"/);
  assert.match(c, /a &amp; b/);
});

test("rebuildProjectsGrid: ALL projects as single card type, no hidden cards", () => {
  // The Projects page has no Load More: on that page no click's default action
  // works (checkboxes cannot be ticked), so all cards are shown directly.
  const html = rebuildProjectsGrid(projPage(oldLoopItem("eski-proje")), projs());
  assert.equal(countProjectCards(html), 2, "one card per project");
  assert.ok(!html.includes("xrm-lm-hidden"), "no card must be hidden");
  assert.ok(!html.includes("xrm-load-more"), "no Load More button");
  assert.ok(!html.includes('data-elementor-type="loop-item"'), "frozen tiles removed");
  assert.ok(!html.includes("e-load-more-anchor"), "Elementor dead AJAX section must be removed");
  assert.ok(!html.includes("e-load-more-spinner"), "spinner must be removed");
  assert.match(html, /elementor-element-5e4273df elementor-grid-2/, "desktop 2 columns");
  assert.match(html, /elementor-grid-tablet-2/, "tablet setting preserved");
  assert.match(html, /xrm-proj-css/, "card CSS added once");
  assert.equal(rebuildProjectsGrid(html, projs()), html, "must be idempotent");
});

// /news/ Load More must be JS-FREE: WP Rocket's "delay JS" layer
// (queues addEventListener/inline onclick/onclick property) and EAEL's dead
// admin-ajax handler were sabotaging every JS binding.
// Pure CSS (hidden checkbox + label) is unaffected by both — THIS IS THE CONTRACT.
test("Load More (news): no JS, GRID_SIZE cards opened per step", () => {
  // 9 + 2 batches (9 + 5) -> 2 toggles/labels expected.
  const out = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE * 2 + 5));
  assert.ok(!out.includes("addEventListener"), "no JS binding");
  assert.ok(!out.includes("<script>"), "no script injected");
  // One checkbox + one label per extra batch.
  assert.equal((out.match(/<input type="checkbox" id="xrm-lm-\d+"/g) || []).length, 2, "2 toggles");
  assert.equal((out.match(/<label for="xrm-lm-\d+"/g) || []).length, 2, "2 labels");
  // First GRID_SIZE cards have no batch class (always visible), rest have batch classes.
  assert.equal((out.match(/eael-grid-post xrm-b1 /g) || []).length, GRID_SIZE, "batch 1: 9 cards");
  assert.equal((out.match(/eael-grid-post xrm-b2 /g) || []).length, 5, "batch 2: remaining 5 cards");
  // CSS contract: a batch is only visible when its own toggle is checked,
  // the next label only appears after the previous batch, final button is hidden when done.
  assert.match(out, /#xrm-lm-1:not\(:checked\) ~ \* \.xrm-b1\{display:none!important\}/);
  assert.match(out, /#xrm-lm-1:not\(:checked\) ~ \* \.xrm-l2\{display:none!important\}/);
  assert.match(out, /#xrm-lm-2:checked ~ \* \.xrm-lm-wrap\{display:none!important\}/);
  assert.match(out, /<body[^>]*><input type="checkbox" id="xrm-lm-1"/, "toggles at start of body");
});

test("Load More (news): clicking it must not jump back to the top of the page", () => {
  const out = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE * 2));
  // The toggles live at the start of <body>; a label click focuses its checkbox and
  // the browser scrolls that into view. Only position:fixed keeps the reader in place.
  assert.match(out, /\.xrm-lm-t\{position:fixed;/,
    "absolute positioning scrolls the reader to the top on every click");
});

test("Load More (news): no button when post count is below GRID_SIZE", () => {
  const out = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE - 2));
  assert.ok(!out.includes("xrm-load-more"), "no button when no extra batch to open");
  assert.ok(!out.includes('id="xrm-lm-1"'), "no toggle either");
});

test("Load More (news): previous build block is replaced with current", () => {
  const once = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE + 2));
  const twice = rebuildNewsGrid(once, newsList(GRID_SIZE + 2));
  assert.equal(twice, once, "rebuilding must produce no diff");
  assert.equal((once.match(/<!--xrm-lm-->/g) || []).length, 1, "block must appear once");
  assert.equal((once.match(/<input type="checkbox" id="xrm-lm-1"/g) || []).length, 1, "toggle once");
});

test("rebuildProjectsGrid: does not touch the page when loop container is absent", () => {
  const plain = "<head></head><div>baska sayfa</div>";
  assert.equal(rebuildProjectsGrid(plain, [{ slug: "a", title: "A" }]), plain);
});

// Real page skeleton: grid container + two "export" cards.
const legacy = (slug, title) =>
  `<article class="eael-grid-post  eael-post-grid-column eael-pg-post-1 category-blog" data-id="1">`
  + `<picture><source srcset="/x-300.jpg.webp 300w" type="image/webp"></picture>`
  + `<a class="eael-grid-post-link" href="/${slug}/" title="${title}">${title}</a>`
  + `</article>`;

const page = (...cards) =>
  `<head></head><div class="eael-post-grid eael-post-appender eael-post-appender-abc `
  + `eael-post-grid-style-two" data-layout-mode="masonry">${cards.join("")}</div></div>`;

const post = (over = {}) => ({
  slug: "yeni-yazi", title: "Yeni Yazi", description: "Ozet",
  date: "2026-11-06T00:00:00+00:00", url: "/yeni-yazi/", id: 20001,
  category: "news", cover: "wp-content/uploads/a.jpg", ...over,
});

test("humanDate: format used in existing cards", () => {
  assert.equal(humanDate("2026-10-11T22:52:14+00:00"), "October 11, 2026");
  assert.equal(humanDate("2026-01-01"), "January 1, 2026");
});

test("humanDate: invalid date throws", () => {
  assert.throws(() => humanDate("abc"), /Invalid date/);
});

test("renderCard: expected classes and three links", () => {
  const html = renderCard(post());
  assert.match(html, /<article class="eael-grid-post {2}eael-post-grid-column/);
  assert.match(html, /class="eael-entry-title"/);
  assert.match(html, /class="eael-post-elements-readmore-btn"/);
  // overlay + title + read-more: three links like existing cards
  assert.equal((html.match(/\/yeni-yazi\//g) || []).length, 3);
});

test("renderCard: link count drops to two when cover is missing", () => {
  // overlay is inside the image; without image only title + read-more remain
  const html = renderCard(post({ cover: null }));
  assert.equal((html.match(/\/yeni-yazi\//g) || []).length, 2);
});

test("renderCard: title and description are escaped (XSS)", () => {
  const html = renderCard(post({
    title: `<script>alert(1)</script>`, description: `a " b & c`,
  }));
  assert.ok(!html.includes("<script>"), "script tag must not pass through");
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a &quot; b &amp; c/);
});

test("renderCard: no image block when cover is missing", () => {
  const html = renderCard(post({ cover: null }));
  assert.ok(!html.includes("eael-entry-media"));
  assert.match(html, /eael-entry-title/, "text section must still be present");
});

test("renderCard: root-absolute and full URL covers", () => {
  assert.match(renderCard(post({ cover: "wp-content/a.jpg" })),
    /src="\/wp-content\/a\.jpg"/);
  assert.match(renderCard(post({ cover: "/wp-content/a.jpg" })),
    /src="\/wp-content\/a\.jpg"/);
  assert.match(renderCard(post({ cover: "https://cdn.example/a.jpg" })),
    /src="https:\/\/cdn\.example\/a\.jpg"/);
  // old export artefact: relative path
  assert.match(renderCard(post({ cover: "../../wp-content/a.jpg" })),
    /src="\/wp-content\/a\.jpg"/);
});

test("prependCards: new card comes first, existing cards are preserved", () => {
  const a = legacy("eski-bir", "Eski Bir");
  const b = legacy("eski-iki", "Eski Iki");
  const out = prependCards(page(a, b), [post()]);
  assert.equal(countCards(out), 3);
  // order: new, eski-bir, eski-iki
  const order = [...out.matchAll(/href="\/([a-z-]+)\/" title=/g)].map((m) => m[1]);
  assert.deepEqual(order, ["yeni-yazi", "eski-bir", "eski-iki"]);
  // export cards must be preserved VERBATIM (including webp <source>)
  assert.ok(out.includes(a), "old card must remain unchanged");
  assert.ok(out.includes(b));
});

test("prependCards: oldest card is dropped when limit is exceeded", () => {
  const olds = Array.from({ length: GRID_SIZE }, (_, i) =>
    legacy(`eski-${i}`, `Eski ${i}`));
  const out = prependCards(page(...olds), [post()]);
  assert.equal(countCards(out), GRID_SIZE);
  assert.ok(out.includes("/yeni-yazi/"), "new card must enter");
  assert.ok(!out.includes(`/eski-${GRID_SIZE - 1}/`), "oldest card must be dropped");
});

test("prependCards: running twice does not duplicate cards", () => {
  const p = page(legacy("eski-bir", "Eski Bir"));
  const once = prependCards(p, [post()]);
  const twice = prependCards(once, [post()]);
  assert.equal(countCards(twice), 2);
  assert.equal(twice, once, "second run must produce the same result");
});

test("prependCards: HTML outside the grid is not touched", () => {
  const out = prependCards(page(legacy("e", "E")), [post()]);
  assert.ok(out.startsWith("<head></head>"));
  assert.ok(out.endsWith("</div></div>"));
});

test("removeCard: removed slug's card is gone, others (export) remain", () => {
  const a = legacy("kalan-haber", "Kalan Haber");
  const b = legacy("silinen-haber", "Silinen Haber");
  const out = removeCard(page(a, b), "silinen-haber");
  assert.equal(countCards(out), 1);
  assert.ok(out.includes(a), "other card must remain unchanged");
  assert.ok(!out.includes("/silinen-haber/"), "removed card must be gone");
});

test("removeCard: unknown slug does not change the grid", () => {
  const p = page(legacy("x", "X"));
  assert.equal(removeCard(p, "yok-boyle"), p);
});

test("prependCards: throws when grid container is absent", () => {
  assert.throws(() => prependCards("<div>hic grid yok</div>", [post()]),
    /eael-post-grid container not found/);
});

test("prependCards: throws when grid is empty (stop rather than write to wrong place)", () => {
  assert.throws(() => prependCards(page(), [post()]),
    /no <article> found in grid/);
});

// --- rebuildNewsGrid + client-side Load More ---

// Grid + EAEL "Load More" button + footer article after the grid (must not be broken).
const pageLM = (...cards) =>
  `<head></head><body>`
  + `<div class="eael-post-grid eael-post-appender eael-post-appender-abc eael-post-grid-style-two" data-layout-mode="masonry">${cards.join("")}</div></div>`
  + `<div class="eael-load-more-button-wrap"><button class="eael-load-more-button" data-args="admin-ajax-stuff"><span>Load More</span></button></div>`
  + `<footer><article class="elementor-post">Ilgili</article></footer></body>`;

const newsList = (n) => Array.from({ length: n }, (_, i) =>
  post({ slug: `haber-${i}`, title: `Haber ${i}`, id: 1000 + i }));

test("rebuildNewsGrid: all cards are printed, first GRID_SIZE visible rest hidden", () => {
  const out = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE + 4));
  assert.equal(countCards(out), GRID_SIZE + 4, "all cards must enter the grid");
  // First GRID_SIZE cards have no batch class; remaining 4 are in batch 1 (xrm-b1).
  assert.equal((out.match(/eael-grid-post xrm-b1 /g) || []).length, 4, "remaining in batch 1");
  assert.match(out, /class="xrm-load-more xrm-l1"/, "button (label) must be added");
  assert.ok(!out.includes('eael-load-more-button"'), "dead EAEL AJAX button must be gone");
  assert.ok(!out.includes("admin-ajax-stuff"), "EAEL data-args must be removed");
  assert.match(out, /elementor-post/, "footer article after grid must be PRESERVED");
  assert.ok(!out.includes("<script>"), "load-more must be JS-free (Rocket/EAEL were sabotaging it)");
  assert.match(out, /<input type="checkbox" id="xrm-lm-1"/, "CSS toggle must be added");
});

test("rebuildNewsGrid: no hidden cards or button when below pageSize", () => {
  const out = rebuildNewsGrid(pageLM(), newsList(3));
  assert.equal(countCards(out), 3);
  assert.ok(!out.includes("eael-grid-post xrm-b"), "no cards should be batched");
});

test("rebuildNewsGrid: idempotent (rebuilding changes nothing)", () => {
  const once = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE + 2));
  const twice = rebuildNewsGrid(once, newsList(GRID_SIZE + 2));
  assert.equal(twice, once);
});

test("rebuildNewsGrid: does not touch the HTML when grid is absent", () => {
  const h = "<body><p>grid yok</p></body>";
  assert.equal(rebuildNewsGrid(h, newsList(5)), h);
});

test("renderProjectCard: post without cover gets the default image", () => {
  // A project published without uploading a cover left an empty box in the card.
  const c = renderProjectCard({ slug: "test", title: "Test", url: "/xperiences/test/" });
  assert.match(c, /src="\/wp-content\/uploads\/2020\/12\/cropped-XRM-Default-Blog-Featured-Image-1\.jpg"/);
  assert.match(c, /class="xrm-proj-media"/, "image box must always be present");
});
