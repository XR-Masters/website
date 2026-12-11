import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderHomeCard, fillRecent, fillFeatured, renderMediaCard, fillMedia,
  renderLogoSlide, fillCustomerSuccess,
} from "../tools/lib/homepage.js";

const post = (over = {}) => ({
  slug: "yeni", title: "Yeni Post", teaser: "Ozet", url: "/yeni/",
  id: 20001, cover: "assets/blog/a.webp", sections: [], ...over,
});

// existing homepage skeleton: wpcap-grid-container + a legacy wpcap-post card
const legacy = (id, slug, title) =>
  `<article id="post-${id}" class="wpcap-post post-${id} post type-post category-featured wpbf-post">`
  + `<div class="post-grid-inner"><div class="post-grid-text-wrap">`
  + `<h3 class="title"><a href="/${slug}/">${title}</a></h3></div></div></article>`;

const page = (...cards) =>
  `<head></head><div class="wpcap-grid"><div class="wpcap-grid-container elementor-grid wpcap-grid-desktop-3">`
  + cards.join("\n") + `</div></div><footer>x</footer>`;

// Featured: 2-column grid (desktop-2), distinguished from the 9-grid by column class.
const featuredPage = (...cards) =>
  `<head></head><div class="wpcap-grid-container elementor-grid wpcap-grid-desktop-2">`
  + cards.join("\n") + `</div><footer>x</footer>`;

test("renderHomeCard: wpcap-post markup + cover + link", () => {
  const html = renderHomeCard(post());
  assert.match(html, /class="wpcap-post xrm-home-card post-20001/);
  assert.match(html, /href="\/yeni\/"/);
  assert.match(html, /src="\/assets\/blog\/a\.webp"/);
  assert.match(html, /has-post-thumbnail/);
  assert.match(html, /Read More/);
});

test("renderHomeCard: no thumbnail class or block when cover is missing", () => {
  const html = renderHomeCard(post({ cover: null }));
  assert.ok(!html.includes("post-grid-thumbnail"));
  assert.ok(!html.includes("has-post-thumbnail"));
});

test("renderHomeCard: title/teaser XSS is escaped", () => {
  const html = renderHomeCard(post({ title: "<script>x</script>", teaser: `a & b` }));
  assert.ok(!html.includes("<script>x"));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a &amp; b/);
});

test("fillRecent: COMPLETELY replaces the grid with given posts, order preserved", () => {
  const out = fillRecent(page(legacy(11, "eski", "Eski")),
    [post({ slug: "a", id: 1, url: "/a/" }), post({ slug: "b", id: 2, url: "/b/" })]);
  assert.ok(out.includes("/a/") && out.includes("/b/"), "given posts are rendered");
  assert.ok(!out.includes("/eski/") && !out.includes("Eski"), "old grid content is replaced");
  assert.ok(out.indexOf("/a/") < out.indexOf("/b/"), "order preserved (newest first)");
});

test("fillRecent: at most limit cards (most recent N)", () => {
  const posts = Array.from({ length: 12 }, (_, i) =>
    post({ slug: `p${i}`, id: 100 + i, url: `/p${i}/` }));
  const out = fillRecent(page(), posts, { limit: 9 });
  assert.equal((out.match(/class="wpcap-post/g) || []).length, 9, "only 9");
  assert.ok(out.includes("/p0/") && out.includes("/p8/"));
  assert.ok(!out.includes("/p9/"), "posts beyond limit must not enter");
});

test("prependHomeRecent: same post added twice does not duplicate", () => {
  const once = fillRecent(page(legacy(11, "eski", "Eski")), [post()]);
  const twice = fillRecent(once, [post()]);
  assert.equal((twice.match(/id="post-20001"/g) || []).length, 1);
});

test("prependHomeRecent: HTML is unchanged when widget is absent", () => {
  const h = "<div>geen widget</div>";
  assert.equal(fillRecent(h, [post()]), h);
});

const f = (n) => post({ slug: `f${n}`, id: 30000 + n, url: `/f${n}/`, sections: ["featured"] });

test("fillFeatured: new featured prepended, existing large post kept (limit 2)", () => {
  const out = fillFeatured(featuredPage(legacy(11, "eski", "Eski")), [f(1)]);
  assert.equal((out.match(/class="wpcap-post/g) || []).length, 2, "new + 1 existing");
  assert.ok(out.indexOf("/f1/") < out.indexOf("/eski/"), "new comes first");
  assert.ok(!out.includes(">Featured<"), "no separate Featured heading added");
});

test("fillFeatured: oldest (legacy) is dropped when limit of 2 is exceeded", () => {
  const out = fillFeatured(featuredPage(legacy(11, "eski", "Eski")), [f(1), f(2)]);
  assert.equal((out.match(/class="wpcap-post/g) || []).length, 2);
  assert.ok(out.includes("/f1/") && out.includes("/f2/") && !out.includes("/eski/"));
});

test("fillFeatured: no featured posts keeps legacy large posts, no panel card added", () => {
  const out = fillFeatured(featuredPage(legacy(11, "eski", "Eski")), []);
  assert.ok(out.includes("/eski/"), "legacy large post is kept");
  assert.ok(!out.includes("xrm-home-card"), "no panel card added");
});

test("fillFeatured: featured deleted from panel does not get stuck in the grid", () => {
  const added = fillFeatured(featuredPage(legacy(11, "eski", "Eski")), [f(1)]);
  assert.ok(added.includes("/f1/"), "must have been added first");
  const afterDelete = fillFeatured(added, []);   // f1 deleted -> no longer in posts
  assert.ok(!afterDelete.includes("/f1/"), "deleted featured must be removed");
  assert.ok(afterDelete.includes("/eski/"), "legacy post stays");
});

test("fillFeatured: same featured on two builds does not duplicate (idempotent)", () => {
  const once = fillFeatured(featuredPage(legacy(11, "eski", "Eski")), [f(1)]);
  const twice = fillFeatured(once, [f(1)]);
  assert.equal(once, twice, "second build must not change anything");
  assert.equal((twice.match(/class="wpcap-post/g) || []).length, 2);
});

const mediaLegacy = (id, slug) =>
  `<article class="elementor-post elementor-grid-item post-${id} category-media-coverage" role="listitem">`
  + `<div class="elementor-post__text"><h3 class="elementor-post__title"><a href="/${slug}/">M${id}</a></h3></div></article>`;
const mediaPage = (...cards) =>
  `<h2>Media</h2><div class="elementor-posts-container elementor-posts elementor-posts--skin-classic elementor-grid" role="list">`
  + cards.join("\n") + `</div><footer>x</footer>`;

const md = (n) => post({ slug: `md${n}`, id: 40000 + n, url: `/md${n}/`, sections: ["media"] });

test("fillMedia: new Media item prepended, legacy kept (below limit)", () => {
  const out = fillMedia(mediaPage(mediaLegacy(9001, "eski")), [md(1)], { limit: 2 });
  assert.equal((out.match(/class="elementor-post /g) || []).length, 2, "new + legacy");
  assert.ok(out.indexOf("/md1/") < out.indexOf("/eski/"), "new comes first");
});

test("fillMedia: oldest (legacy) is dropped when limit of 2 is exceeded", () => {
  const out = fillMedia(mediaPage(mediaLegacy(9001, "eski")), [md(1), md(2), md(3)], { limit: 2 });
  assert.equal((out.match(/class="elementor-post /g) || []).length, 2);
  assert.ok(out.includes("/md1/") && out.includes("/md2/"));
  assert.ok(!out.includes("/md3/") && !out.includes("/eski/"), "3rd and legacy must be dropped");
});

test("fillMedia: no media posts keeps legacy, no panel media added", () => {
  const out = fillMedia(mediaPage(mediaLegacy(1, "x")), []);
  assert.ok(out.includes("/x/"), "legacy media is kept");
  assert.ok(!out.includes("xrm-media-card"), "no panel media added");
});

test("fillMedia: media deleted from panel does not get stuck in the grid", () => {
  const added = fillMedia(mediaPage(mediaLegacy(1, "x")), [md(1)]);
  assert.ok(added.includes("/md1/"), "must have been added first");
  const afterDelete = fillMedia(added, []);      // md1 deleted
  assert.ok(!afterDelete.includes("/md1/"), "deleted media must be removed");
  assert.ok(afterDelete.includes("/x/"), "legacy media stays");
});

test("renderMediaCard: elementor-post markup + XSS", () => {
  const html = renderMediaCard(post({ title: "<b>x</b>", sections: ["media"] }));
  assert.match(html, /class="elementor-post xrm-media-card elementor-grid-item post-20001/);
  assert.match(html, /category-media-coverage/);
  assert.ok(!html.includes("<b>x"));
});

const csPage = (...slides) =>
  `<div class="swiper-wrapper" aria-live="off">${slides.join("")}</div><footer>x</footer>`;
const logoSlide = (id) =>
  `<div data-elementor-type="loop-item" class="elementor swiper-slide e-loop-item post-${id} elementor_reflogo">`
  + `<section><div class="x">logo</div></section></div>`;

test("renderLogoSlide: logo + link to post; empty string when no logo", () => {
  const html = renderLogoSlide(post({ logo: "assets/blog/l.png", sections: ["customer-success"] }));
  assert.match(html, /elementor_reflogo/);
  assert.match(html, /src="\/assets\/blog\/l\.png"/);
  assert.match(html, /href="\/yeni\/"/);
  assert.equal(renderLogoSlide(post({ logo: null })), "");
});

test("fillCustomerSuccess: new logo prepended, existing 2 logos KEPT", () => {
  const before = csPage(logoSlide(901), logoSlide(902));
  const out = fillCustomerSuccess(before, [post({ logo: "assets/blog/l.png", sections: ["customer-success"] })]);
  // existing 2 + 1 new = 3 slides
  assert.equal((out.match(/swiper-slide/g) || []).length, 3);
  assert.ok(out.includes("post-901") && out.includes("post-902"), "existing logos must remain");
  assert.ok(out.indexOf("/yeni/") < out.indexOf("post-901"), "new prepended");
});

test("fillCustomerSuccess: HTML unchanged when no CS posts (logos kept)", () => {
  const before = csPage(logoSlide(901));
  assert.equal(fillCustomerSuccess(before, []), before);
  assert.equal(fillCustomerSuccess(before, [post({ logo: null })]), before);
});

test("fillCustomerSuccess: logos do NOT multiply on second call (idempotent)", () => {
  const cs = post({ logo: "assets/blog/l.png", sections: ["customer-success"] });
  const once = fillCustomerSuccess(csPage(logoSlide(901)), [cs]);
  const twice = fillCustomerSuccess(once, [cs]);
  // one more build gives the same result: repeated injection must not add slides
  assert.equal(once, twice, "second build must not change the HTML");
  assert.equal((twice.match(/swiper-slide/g) || []).length, 2, "existing 1 + panel 1 = 2");
  assert.ok(twice.includes("post-901"), "WP logo must remain");
});

test("fillCustomerSuccess: injected logo is removed when CS post is deleted (posts=[])", () => {
  const cs = post({ logo: "assets/blog/l.png", sections: ["customer-success"] });
  const added = fillCustomerSuccess(csPage(logoSlide(901)), [cs]);
  const removed = fillCustomerSuccess(added, []);   // deleted from panel -> no longer in posts
  assert.ok(!removed.includes("/yeni/"), "panel logo must be removed");
  assert.ok(removed.includes("post-901"), "WP logo must remain");
  assert.equal((removed.match(/swiper-slide/g) || []).length, 1);
});
