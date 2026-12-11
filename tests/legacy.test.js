import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLegacyPost, sortByDateDesc, decodeEntities, localizeCover, firstContentImage }
  from "../tools/lib/legacy.js";

const SAMPLE = `<!doctype html><html><head>
<title>Baslik - site</title>
<meta name="description" content="Aciklama metni">
<meta property="og:title" content="M&#038;R Companies AR">
<meta property="og:image" content="../wp-content/uploads/2021/03/x.png">
<meta property="og:image:width" content="1324">
<meta property="og:image:height" content="834">
<meta property="article:published_time" content="2021-03-12T14:33:42+00:00">
<meta property="article:modified_time" content="2022-07-24T14:47:26+00:00">
<link rel="stylesheet" href="../../wp-content/uploads/elementor/css/post-7.css">
<link rel="stylesheet" href="../../wp-content/uploads/elementor/css/post-4534.css">
</head><body class="single single-post postid-7579 single-format-standard">
<h1 class="entry-title" itemprop="headline">M&#038;R Companies AR</h1>
</body></html>`;

test("parseLegacyPost: extracts fields correctly", () => {
  const p = parseLegacyPost(SAMPLE, "mr-companies");
  assert.equal(p.slug, "mr-companies");
  assert.equal(p.source, "legacy");
  assert.equal(p.id, 7579);
  assert.equal(p.title, "M&R Companies AR");          // entity decoded
  assert.equal(p.description, "Aciklama metni");
  assert.equal(p.date, "2021-03-12T14:33:42+00:00");
  assert.equal(p.modified, "2022-07-24T14:47:26+00:00");
  assert.equal(p.cover, "../wp-content/uploads/2021/03/x.png");
  assert.equal(p.coverWidth, 1324);
  assert.equal(p.coverHeight, 834);
  assert.equal(p.format, "standard");
  assert.deepEqual(p.ownCss, []);                     // both are shared
});

test("parseLegacyPost: distinguishes its own Elementor CSS", () => {
  const html = SAMPLE.replace("post-4534.css", "post-11218.css");
  assert.deepEqual(parseLegacyPost(html, "x").ownCss, ["11218"]);
});

test("parseLegacyPost: recognises video format", () => {
  const html = SAMPLE.replace("single-format-standard", "single-format-video");
  assert.equal(parseLegacyPost(html, "x").format, "video");
});

test("parseLegacyPost: falls back to h1 when og:title is absent", () => {
  const html = SAMPLE.replace(/<meta property="og:title"[^>]*>/, "");
  assert.equal(parseLegacyPost(html, "x").title, "M&R Companies AR");
});

test("parseLegacyPost: falls back to slug when neither og:title nor h1 exists", () => {
  const p = parseLegacyPost("<html><body></body></html>", "yedek-slug");
  assert.equal(p.title, "yedek-slug");
  assert.equal(p.date, null);
  assert.equal(p.format, "standard");
});

test("decodeEntities: numeric and named entities", () => {
  assert.equal(decodeEntities("a&#038;b"), "a&b");
  assert.equal(decodeEntities("&#x41;"), "A");
  assert.equal(decodeEntities("&quot;x&quot;"), '"x"');
  assert.equal(decodeEntities("&lt;b&gt;"), "<b>");
  // &amp; must be decoded last, otherwise &amp;lt; -> < would occur
  assert.equal(decodeEntities("&amp;lt;"), "&lt;");
});

test("sortByDateDesc: newest first", () => {
  const sorted = sortByDateDesc([
    { slug: "orta", date: "2020-05-05T00:00:00+00:00" },
    { slug: "yeni", date: "2026-01-01T00:00:00+00:00" },
    { slug: "eski", date: "2014-01-03T00:00:00+00:00" },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["yeni", "orta", "eski"]);
});

test("sortByDateDesc: items without a date go last", () => {
  const sorted = sortByDateDesc([
    { slug: "yok", date: null },
    { slug: "var", date: "2020-01-01T00:00:00+00:00" },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["var", "yok"]);
});

test("sortByDateDesc: stable by slug for equal dates", () => {
  const d = "2020-01-01T00:00:00+00:00";
  const sorted = sortByDateDesc([
    { slug: "b", date: d }, { slug: "a", date: d },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["a", "b"]);
});

test("sortByDateDesc: same DAY, newest published timestamp wins", () => {
  // Stack order: on the same day, published (full timestamp) decides, not slug.
  const day = "2026-11-19";
  const sorted = sortByDateDesc([
    { slug: "once", date: day, published: "2026-11-19T10:00:00Z" },
    { slug: "sonra", date: day, published: "2026-11-19T15:00:00Z" },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["sonra", "once"], "newest published on top");
});

test("sortByDateDesc: panel post with published timestamp beats timestampless legacy on same day", () => {
  const day = "2026-11-19";
  const sorted = sortByDateDesc([
    { slug: "legacy", date: day },                                  // no timestamp -> day 00:00
    { slug: "panel", date: day, published: "2026-11-19T09:00:00Z" },
  ]);
  assert.equal(sorted[0].slug, "panel", "timestamped post is considered newer");
});

test("sortByDateDesc: changing the date changes the order (even if published stays)", () => {
  // Real case: 3 posts dated 10/11/12. When post 1 is moved to 13 it must rise
  // to the top (before the fix it STAYED because published was the primary key).
  const mk = (slug, date, published) => ({ slug, date, published });
  const before = sortByDateDesc([
    mk("p1", "2026-12-10", "2026-12-10T09:00:00Z"),
    mk("p2", "2026-12-11", "2026-12-11T09:00:00Z"),
    mk("p3", "2026-12-12", "2026-12-12T09:00:00Z"),
  ]);
  assert.deepEqual(before.map((p) => p.slug), ["p3", "p2", "p1"]);

  // p1 DATE moved to 13; published (first-publish timestamp) stays the SAME.
  const after = sortByDateDesc([
    mk("p1", "2026-12-13", "2026-12-10T09:00:00Z"),
    mk("p2", "2026-12-11", "2026-12-11T09:00:00Z"),
    mk("p3", "2026-12-12", "2026-12-12T09:00:00Z"),
  ]);
  assert.deepEqual(after.map((p) => p.slug), ["p1", "p3", "p2"], "p1 must rise to top");

  // Moving it back also works: dating p1 to 09 drops it to the bottom.
  const back = sortByDateDesc([
    mk("p1", "2026-12-09", "2026-12-10T09:00:00Z"),
    mk("p2", "2026-12-11", "2026-12-11T09:00:00Z"),
    mk("p3", "2026-12-12", "2026-12-12T09:00:00Z"),
  ]);
  assert.deepEqual(back.map((p) => p.slug), ["p3", "p2", "p1"], "p1 must drop to bottom");
});

test("sortByDateDesc: does not mutate the input", () => {
  const input = [
    { slug: "a", date: "2014-01-01T00:00:00+00:00" },
    { slug: "b", date: "2026-01-01T00:00:00+00:00" },
  ];
  const copy = JSON.parse(JSON.stringify(input));
  sortByDateDesc(input);
  assert.deepEqual(input, copy);
});

// Card covers were written as absolute URLs pointing to the OLD domain; cards
// were fetching images from outside and when the old site stopped responding,
// thumbnails on the Projects page disappeared. Our own domain is converted to
// a root-absolute path (files already live under site/wp-content).
test("localizeCover: own domain is converted to root-absolute path", () => {
  assert.equal(localizeCover("https://www.xr-masters.com/wp-content/uploads/a.jpg"),
    "/wp-content/uploads/a.jpg");
  assert.equal(localizeCover("http://xr-masters.com/wp-content/uploads/b.png"),
    "/wp-content/uploads/b.png");
});

test("localizeCover: other domains and relative paths are unchanged", () => {
  assert.equal(localizeCover("https://i.ytimg.com/vi/abc/mqdefault.jpg"),
    "https://i.ytimg.com/vi/abc/mqdefault.jpg");
  assert.equal(localizeCover("assets/blog/x.webp"), "assets/blog/x.webp");
  assert.equal(localizeCover(null), null);
});

test("parseLegacyPost: absolute og:image URL is localised", () => {
  const html = '<body class="single-post"><meta property="og:image" '
    + 'content="https://www.xr-masters.com/wp-content/uploads/2020/12/x.jpg">'
    + '<meta property="og:title" content="Baslik">';
  assert.equal(parseLegacyPost(html, "slug").cover, "/wp-content/uploads/2020/12/x.jpg");
});

// Most old pages had the WordPress DEFAULT image as og:image -> cards always
// showed the same grey placeholder. In that case the first real content image
// on the page becomes the cover.
test("parseLegacyPost: default og:image is replaced by the page's own image", () => {
  const html = '<body class="single-post">'
    + '<meta property="og:image" content="https://www.xr-masters.com/wp-content/uploads/2020/12/cropped-XRM-Default-Blog-Featured-Image-1.jpg">'
    + '<img src="/wp-content/uploads/2020/12/XR-Masters-Logo-Guide.png">'      // logo: filtered out
    + '<img data-lazy-src="/wp-content/uploads/2024/11/gercek-foto.jpg">';
  assert.equal(parseLegacyPost(html, "x").cover, "/wp-content/uploads/2024/11/gercek-foto.jpg");
});

test("parseLegacyPost: real og:image is left untouched", () => {
  const html = '<body class="single-post">'
    + '<meta property="og:image" content="/wp-content/uploads/2024/01/kapak.jpg">'
    + '<img src="/wp-content/uploads/2024/02/baska.jpg">';
  assert.equal(parseLegacyPost(html, "x").cover, "/wp-content/uploads/2024/01/kapak.jpg");
});

test("firstContentImage: logo/emblem/svg filtered out, null when nothing remains", () => {
  assert.equal(firstContentImage('<img src="/wp-content/uploads/a/logo.png">'), null);
  assert.equal(firstContentImage("<p>gorsel yok</p>"), null);
});
