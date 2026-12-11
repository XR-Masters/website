import { test } from "node:test";
import assert from "node:assert/strict";
import {
  esc, safeUrl, inline, videoEmbed, styleString, renderBlock, renderBlocks,
  defaultProps, TYPES, firstImageSrc, pageCss,
} from "../tools/lib/blocks.js";

test("firstImageSrc: src of the first image block (no leading slash, cover format)", () => {
  const blocks = [
    { type: "heading", props: { html: "Baslik" } },
    { type: "image", props: { src: "/assets/blog/2026/11/foto.webp" } },
    { type: "image", props: { src: "/assets/blog/ikinci.webp" } },
  ];
  assert.equal(firstImageSrc(blocks), "assets/blog/2026/11/foto.webp");
});

test("firstImageSrc: falls back to first image in gallery/slider when no image block", () => {
  assert.equal(firstImageSrc([
    { type: "text", props: { html: "yazi" } },
    { type: "gallery", props: { images: [{ src: "assets/blog/g1.webp" }] } },
  ]), "assets/blog/g1.webp");
  assert.equal(firstImageSrc([
    { type: "slider", props: { slides: [{ src: "assets/blog/s1.webp" }] } },
  ]), "assets/blog/s1.webp");
});

test("firstImageSrc: finds image nested inside columns", () => {
  assert.equal(firstImageSrc([
    { type: "columns", props: { children: [
      [{ type: "text", props: {} }],
      [{ type: "image", props: { src: "assets/blog/kolon.webp" } }],
    ] } },
  ]), "assets/blog/kolon.webp");
});

test("firstImageSrc: returns null when no image or src is unsafe", () => {
  assert.equal(firstImageSrc([{ type: "text", props: { html: "x" } }]), null);
  assert.equal(firstImageSrc([{ type: "image", props: { src: "javascript:alert(1)" } }]), null);
  assert.equal(firstImageSrc([]), null);
  assert.equal(firstImageSrc(null), null);
});

test("firstImageSrc: external http image is returned as-is", () => {
  assert.equal(firstImageSrc([{ type: "image", props: { src: "https://cdn.x/a.jpg" } }]),
    "https://cdn.x/a.jpg");
});

test("esc: dangerous characters are escaped", () => {
  assert.equal(esc(`<script>&"'`), "&lt;script&gt;&amp;&quot;&#39;");
});

test("safeUrl: schema allowlist + protocol-relative blocked", () => {
  assert.equal(safeUrl("https://x.com"), "https://x.com");
  assert.equal(safeUrl("mailto:a@b.c"), "mailto:a@b.c");
  assert.equal(safeUrl("/yerel/yol"), "/yerel/yol");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("data:text/html,x"), null);
  assert.equal(safeUrl("//evil.com"), null);
});

test("inline: raw HTML is escaped, only our tags are allowed", () => {
  const out = inline("<b>x</b> **kalin** *egik* [t](https://a.com)");
  assert.ok(!out.includes("<b>"), "raw HTML must not pass through");
  assert.ok(out.includes("&lt;b&gt;"));
  assert.ok(out.includes("<strong>kalin</strong>"));
  assert.ok(out.includes("<em>egik</em>"));
  assert.match(out, /<a href="https:\/\/a\.com"[^>]*>t<\/a>/);
});

test("inline: javascript: link falls back to plain text", () => {
  const out = inline("[x](javascript:alert(1))");
  assert.ok(!/href=/.test(out), "unsafe link must not produce an href");
  assert.ok(out.includes("x"));
});

test("videoEmbed: YouTube/Vimeo ID extracted with strict regex (nocookie)", () => {
  assert.equal(videoEmbed("https://youtu.be/dQw4w9WgXcQ").src,
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ").src,
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbed("https://vimeo.com/123456789").src,
    "https://player.vimeo.com/video/123456789");
  assert.equal(videoEmbed("https://evil.com/x"), null);
  assert.equal(videoEmbed("https://youtube.com/watch?v=short"), null);
});

test("styleString: allowlist only, url()/javascript rejected", () => {
  assert.equal(styleString({ align: "center" }), "text-align:center");
  assert.equal(styleString({ color: "#fff" }), "color:#fff");
  assert.equal(styleString({ padding: 20 }), "padding:20px");
  // injection attempts return empty string
  assert.equal(styleString({ background: "url(javascript:alert(1))" }), "");
  assert.equal(styleString({ color: "red;}body{display:none" }), "");
  assert.equal(styleString({ align: "center;x:y" }), "");
  assert.equal(styleString({ fontSize: 99999 }), "");
});

test("renderBlock: script in heading is escaped", () => {
  const html = renderBlock({ type: "heading", props: { text: "<script>alert(1)</script>", level: "h2" } });
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.match(html, /^<h2 class="xb-heading"/);
});

test("renderBlock: invalid level falls back to h2", () => {
  const html = renderBlock({ type: "heading", props: { text: "x", level: "h9" } });
  assert.match(html, /^<h2 /);
});

test("renderBlock: youtube renders iframe for valid URL, empty box for invalid", () => {
  const ok = renderBlock({ type: "youtube", props: { url: "https://youtu.be/dQw4w9WgXcQ", ratio: "16:9" } });
  assert.match(ok, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ"/);
  const bad = renderBlock({ type: "youtube", props: { url: "https://evil.com" } });
  assert.ok(!bad.includes("<iframe"));
  assert.match(bad, /xb-empty/);
});

test("renderBlock: image with unsafe src renders empty box", () => {
  const bad = renderBlock({ type: "image", props: { src: "javascript:alert(1)" } });
  assert.ok(!bad.includes("<img"));
  const ok = renderBlock({ type: "image", props: { src: "/assets/a.webp", alt: "x" } });
  assert.match(ok, /<img class="xb-img" src="\/assets\/a\.webp" alt="x"/);
});

test("renderBlock: spacer height is clamped", () => {
  assert.match(renderBlock({ type: "spacer", props: { height: 40 } }), /height:40px/);
  assert.match(renderBlock({ type: "spacer", props: { height: 999999 } }), /height:40px/); // invalid -> default
});

test("renderBlocks: entire body is safe from script injection", () => {
  const html = renderBlocks([
    { type: "text", props: { text: "<img src=x onerror=alert(1)>" } },
    { type: "button", props: { text: "git", url: "javascript:alert(1)" } },
  ]);
  assert.ok(!/<img src=x onerror/.test(html));
  assert.ok(!/javascript:/.test(html));
  assert.match(html, /^<div class="xb-page">/);
});

test("renderBlock: text/heading rich HTML (props.html) is printed safely", () => {
  const html = renderBlock({ type: "text", props: {
    html: '<span style="color:#ff0000;font-size:20px">renkli</span><b>kalin</b><script>x</script><a href="javascript:1">k</a>',
    style: {},
  } });
  assert.match(html, /<span style="color:#ff0000;font-size:20px">renkli<\/span>/);
  assert.match(html, /<strong>kalin<\/strong>/);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("javascript:"));
});

test("renderBlock: falls back to legacy props.text when props.html is absent", () => {
  assert.match(renderBlock({ type: "heading", props: { text: "Baslik", level: "h2", style: {} } }),
    /<h2 class="xb-heading"[^>]*>Baslik<\/h2>/);
});

test("renderBlock: columns renders inner blocks recursively and safely", () => {
  const html = renderBlock({
    type: "columns",
    props: {
      cols: "2", style: {},
      children: [
        [{ type: "heading", props: { text: "Sol", level: "h3" } }],
        [{ type: "text", props: { text: "<script>x</script>" } }],
      ],
    },
  });
  assert.match(html, /xb-cols xb-cols-2/);
  assert.equal((html.match(/class="xb-col"/g) || []).length, 2);
  assert.match(html, /<h3 class="xb-heading"[^>]*>Sol<\/h3>/);
  assert.ok(!html.includes("<script>"), "inner block must also be escaped");
});

test("renderBlock: gallery images are safe, out-of-schema src is skipped", () => {
  const html = renderBlock({
    type: "gallery",
    props: {
      cols: "2", style: {},
      images: [
        { src: "/a.webp", alt: "x\"y" },
        { src: "javascript:alert(1)", alt: "kotu" },
        { src: "/b.webp", alt: "" },
      ],
    },
  });
  assert.match(html, /xb-gallery xb-gallery-2/);
  assert.equal((html.match(/<img /g) || []).length, 2, "out-of-schema image must be skipped");
  assert.match(html, /alt="x&quot;y"/);
  assert.ok(!html.includes("javascript:"));
});

test("renderBlock: empty gallery/slider renders placeholder box", () => {
  assert.match(renderBlock({ type: "gallery", props: { images: [] } }), /xb-empty/);
  assert.match(renderBlock({ type: "slider", props: { slides: [] } }), /xb-empty/);
});

test("renderBlock: slider slides + dots + autoplay flag", () => {
  const html = renderBlock({
    type: "slider",
    props: { dots: true, autoplay: true, style: {}, slides: [{ src: "/a.webp", alt: "a", caption: "başlık" }, { src: "/b.webp" }] },
  });
  assert.equal((html.match(/class="xb-slide"/g) || []).length, 2);
  assert.equal((html.match(/class="xb-dot"/g) || []).length, 2);
  assert.match(html, /data-autoplay="1"/);
  assert.match(html, /xb-slide-cap">başlık/);
});

test("renderBlock: postlist renders placeholder without ctx, cards with ctx", () => {
  const empty = renderBlock({ type: "postlist", props: { source: "news", count: 3, columns: "3" } });
  assert.match(empty, /xb-empty/);
  const ctx = { posts: [
    { category: "news", title: "A", slug: "a", url: "/a/", cover: "assets/x.webp" },
    { category: "projects", title: "B", slug: "b", url: "/xperiences/b/", cover: null },
    { category: "news", title: "C", slug: "c", url: "/c/" },
  ] };
  const html = renderBlock({ type: "postlist", props: { source: "news", count: 5, columns: "2" } }, ctx);
  assert.match(html, /xb-postlist xb-postlist-2/);
  assert.equal((html.match(/class="xb-post"/g) || []).length, 2, "only news source");
  assert.match(html, /src="\/assets\/x\.webp"/, "root-absolute cover");
  assert.match(html, /xb-post-t">A</);
});

test("renderBlock: postlist title is XSS-safe", () => {
  const html = renderBlock({ type: "postlist", props: { source: "all", count: 3 } },
    { posts: [{ category: "news", title: "<script>x</script>", slug: "s", url: "/s/" }] });
  assert.ok(!html.includes("<script>"));
  assert.match(html, /&lt;script&gt;/);
});

test("defaultProps: columns starts with two empty columns", () => {
  const p = defaultProps("columns");
  assert.deepEqual(p.children, [[], []]);
});

test("defaultProps: style and field defaults for every type", () => {
  for (const type of Object.keys(TYPES)) {
    const p = defaultProps(type);
    assert.ok(p.style && typeof p.style === "object", `${type} missing style`);
    for (const f of TYPES[type].fields) assert.ok(f.k in p, `${type}.${f.k} missing`);
  }
});

// Free canvas (bucket) REMOVED: solutions uses the same stacked layout as the blog.
// Old records may still have props.pos; render must IGNORE it without deleting data.
test("renderBlocks: stacked layout in all categories (position data ignored)", () => {
  const blocks = [
    { type: "title", props: { html: "Baslik", pos: { x: 60, y: 40, w: 600, h: 80 } } },
    { type: "text", props: { html: "Metin", pos: { x: 700, y: 160, w: 420, h: 200 } } },
  ];
  const html = renderBlocks(blocks);
  assert.match(html, /class="xb-page"/);
  assert.ok(!html.includes("xb-canvas"), "no canvas wrapper");
  assert.ok(!html.includes("xb-abs"), "no absolute positioning");
  assert.ok(!html.includes("top:40px"), "position style must not be printed");
  assert.ok(html.indexOf("Baslik") < html.indexOf("Metin"), "DOM order preserved");
});

test("renderBlocks: ctx.free no longer changes layout", () => {
  const blocks = [{ type: "text", props: { html: "A", pos: { x: 9, y: 9 } } }];
  assert.equal(renderBlocks(blocks, { free: true }), renderBlocks(blocks));
});
