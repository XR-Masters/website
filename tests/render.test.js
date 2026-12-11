import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderPost, patchJsonLd, postIdFor, postUrl, NEW_ID_BASE, TITLE_SUFFIX, SITE_URL,
} from "../tools/lib/render.js";
import { loadTypeAssets, getType, TYPES, underType } from "../tools/lib/content-types.js";

const ASSETS = {
  news: loadTypeAssets("news"),
  projects: loadTypeAssets("projects"),
  solutions: loadTypeAssets("solutions"),
};

const post = (over = {}) => ({
  slug: over.slug ?? "ornek-icerik",
  data: {
    title: "Örnek İçerik",
    date: "2026-03-01",
    description: "Kısa açıklama",
    ...over.data,
  },
  body: over.body ?? "Gövde metni burada.",
});

// --- same checks for both categories ---
for (const key of ["news", "projects"]) {
  const assets = ASSETS[key];
  const label = TYPES[key].label;

  test(`[${key}] all placeholders are filled`, () => {
    const { html } = renderPost(post(), assets);
    assert.equal(html.match(/\{\{[A-Z_]+\}\}/g), null);
  });

  test(`[${key}] source content identity does not leak`, () => {
    const { html } = renderPost(post(), assets);
    const { sourcePostId, sourceSlug } = assets.meta;
    if (sourcePostId) {
      assert.ok(!html.includes(sourcePostId), `source post id leaked: ${sourcePostId}`);
    }
    assert.ok(!html.includes(sourceSlug), `source slug leaked: ${sourceSlug}`);
  });

  test(`[${key}] title, h1 and canonical are correct`, () => {
    const { html } = renderPost(post(), assets);
    assert.ok(html.includes(`<title>Örnek İçerik${TITLE_SUFFIX}</title>`));
    assert.match(html, /<h1[^>]*>Örnek İçerik<\/h1>/);
    const url = postUrl("ornek-icerik", key);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), url);
  });

  test(`[${key}] URL uses the category's folder`, () => {
    const { entry } = renderPost(post(), assets);
    assert.equal(entry.category, key);
    // News lives at root (/<slug>/), projects under a subfolder (/xperiences/<slug>/)
    assert.equal(entry.url, `/${underType(TYPES[key], "ornek-icerik")}/`);
    assert.equal(postUrl("x", key), `${SITE_URL}/${underType(TYPES[key], "x")}/`);
    assert.ok(!entry.url.includes("//"), "URL must not contain double slashes");
  });

  test(`[${key}] CSS set matches the template`, () => {
    const { html } = renderPost(post(), assets);
    const shared = ["7", "4534", "4552", "4561", "6865", "10598"];
    const ids = [...new Set([...html.matchAll(/post-(\d+)\.css/g)].map((m) => m[1]))];
    const own = ids.filter((i) => !shared.includes(i)).sort().join(",");
    assert.equal(own, assets.meta.commonOwnCss ?? "", `${label} own CSS`);
  });

  // The template ITSELF already contains strings that look dangerous: 1
  // href="javascript:", 1 'onerror' in WP Rocket prefetch JS, Google
  // Tag Manager's 1 <noscript><iframe>, and ~46 script tags.
  // The right question is not "is it on the page" but "did render ADD a new one".
  const DANGER = {
    "javascript:": /javascript:/gi,
    "<script": /<script/gi,
    onerror: /onerror/gi,
    "<iframe": /<iframe/gi,
  };

  test(`[${key}] XSS payload does not add new dangerous markers to the page`, () => {
    const count = (s, re) => (s.match(re) || []).length;
    const base = Object.fromEntries(
      Object.entries(DANGER).map(([k, re]) => [k, count(assets.template, re)]));

    const { html } = renderPost(post({
      body: "<script>alert(1)</script>\n\n[x](javascript:alert(1))\n\n"
        + "<img src=x onerror=alert(1)>\n\n<iframe src=//evil.com></iframe>\n\n"
        + "[y](data:text/html,<script>alert(1)</script>)",
    }), assets);

    for (const [name, re] of Object.entries(DANGER)) {
      assert.equal(count(html, re), base[name],
        `'${name}' count changed: ${base[name]} -> ${count(html, re)}`);
    }
    // the payload in the body must have been converted to text
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"),
      "script payload was not escaped");
  });

  test(`[${key}] HTML in title is escaped`, () => {
    const { html } = renderPost(post({
      data: { title: '<img src=x onerror=alert(1)>', date: "2026-03-01" },
    }), assets);
    assert.ok(!/<img src=x onerror/i.test(html));
    assert.ok(html.includes("&lt;img src=x onerror"));
  });

  test(`[${key}] </script> in title does not break JSON-LD`, () => {
    const { html } = renderPost(post({
      data: { title: 'a</script><script>alert(1)</script>', date: "2026-03-01" },
    }), assets);
    const m = /<script type="application\/ld\+json" class="xrm-schema">([\s\S]*?)<\/script>/
      .exec(html);
    assert.ok(m, "json-ld block not found");
    assert.doesNotThrow(() => JSON.parse(m[1]), "JSON was corrupted");
    assert.ok(!/<script>alert\(1\)<\/script>/.test(html));
  });

  test(`[${key}] invalid slug is rejected`, () => {
    assert.throws(() => renderPost(post({ slug: "../../kotu" }), assets),
      /Invalid slug/);
  });

  test(`[${key}] empty body is rejected`, () => {
    assert.throws(() => renderPost(post({ body: "   " }), assets), /body is empty/);
  });

  test(`[${key}] invalid date is rejected`, () => {
    assert.throws(
      () => renderPost(post({ data: { title: "a", date: "olmayan" } }), assets),
      /Invalid date/);
  });

  test(`[${key}] description is generated from body when absent`, () => {
    const { entry } = renderPost(post({
      data: { title: "a", date: "2026-03-01", description: undefined },
      body: "Bu metin aciklama olarak kullanilacak.",
    }), assets);
    assert.ok(entry.description.startsWith("Bu metin aciklama"));
  });

  test(`[${key}] cover image becomes an absolute URL in og:image`, () => {
    const { html } = renderPost(post({
      data: { title: "a", date: "2026-03-01", cover: "assets/blog/2026/10/x.webp" },
    }), assets);
    assert.match(html,
      /<meta property="og:image" content="https:\/\/www\.xr-masters\.com\/assets\/blog\/2026\/10\/x\.webp">/);
  });

  test(`[${key}] video content is marked as format=video`, () => {
    const { html, entry } = renderPost(post({
      data: { title: "a", date: "2026-03-01", video: "https://youtu.be/abc" },
    }), assets);
    assert.equal(entry.format, "video");
    // 'single-format-*' only exists on WordPress posts; xperiences is its own
    // post type so its body class does not carry such a field.
    if (/single-format-/.test(assets.meta.bodyClassRaw)) {
      assert.match(html, /single-format-video/);
    } else {
      assert.ok(!/single-format-/.test(html),
        "this category should have no format class at all");
    }
  });
}

// --- post with block body (editor: blocks) ---
test("[news] block body is embedded into the real template + XSS is escaped", () => {
  const body = JSON.stringify([
    { type: "heading", props: { text: "Merhaba", level: "h2", style: {} } },
    { type: "text", props: { text: "<script>x</script>govde", style: {} } },
  ]);
  const { html, entry } = renderPost({
    slug: "blok-post",
    data: { title: "Blok Post", date: "2026-03-01", editor: "blocks", teaser: "kisa ozet" },
    body,
  }, ASSETS.news);
  assert.match(html, /<h2 class="xb-heading"[^>]*>Merhaba<\/h2>/);
  assert.ok(!html.includes("<script>x"), "block body XSS must be escaped");
  assert.ok(html.includes(".xb-page"), "block styles must be embedded");
  assert.equal(entry.teaser, "kisa ozet");
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.xr-masters\.com\/blok-post\/">/);
});

test("[news] teaser is derived from body: heading skipped, 3-4 sentences (block + markdown)", () => {
  // Block body: HEADING (project title) and image are skipped; first 3-4
  // sentences are taken from the body text (5th sentence must not appear).
  const body = JSON.stringify([
    { type: "heading", props: { text: "Proje Basligi", level: "h2", style: {} } },
    { type: "image", props: { src: "assets/x.webp", style: {} } },
    { type: "text", props: { text: "Birinci cumle. Ikinci cumle. Ucuncu cumle. Dorduncu cumle. Besinci cumle.", style: {} } },
  ]);
  const blk = renderPost({
    slug: "teaser-blok", data: { title: "T", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  assert.ok(!blk.entry.teaser.includes("Proje Basligi"), "heading must not appear in teaser");
  assert.match(blk.entry.teaser, /^Birinci cumle\./);
  assert.ok(blk.entry.teaser.includes("Dorduncu cumle."), "at least 4 sentences must be taken");
  assert.ok(!blk.entry.teaser.includes("Besinci cumle"), "more than 4 sentences must not be taken");
  assert.equal(blk.entry.description, blk.entry.teaser);

  // Markdown body: heading line (#) is skipped, body sentences are taken.
  const md = renderPost({
    slug: "teaser-md", data: { title: "T", date: "2026-03-01" },
    body: "# Proje Basligi\n\nBirinci cumle. Ikinci cumle. Ucuncu cumle.",
  }, ASSETS.news);
  assert.ok(!md.entry.teaser.includes("Proje Basligi"), "markdown heading must not appear in teaser");
  assert.match(md.entry.teaser, /^Birinci cumle\./);
});

test("[news] when first heading repeats the title its style is moved to H1 (double-title fix)", () => {
  // Author added the title again as a heading block AND styled it.
  // Expected: no repeat in the body, style (font/size) is moved into the page H1.
  const body = JSON.stringify([
    { type: "heading", props: { level: "h2", style: {},
      html: '<span style="font-size:18px;font-family:Georgia">My Great Title, Here.</span>' } },
    { type: "text", props: { style: {}, html: "Govde metni burada." } },
  ]);
  const { html } = renderPost({
    slug: "cift-baslik", data: { title: "My Great Title,Here.", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  assert.ok(!/<h2 class="xb-heading"[^>]*>(?:<span[^>]*>)?My Great Title/.test(html),
    "duplicate heading must not be rendered in the body");
  // H1 now carries the style: font-size/font-family moved inside H1.
  assert.match(html, /<h1 class="entry-title"[^>]*>\s*<span style="font-size:18px;font-family:georgia">My Great Title, Here\.<\/span>/);
  assert.match(html, /Govde metni burada\./);
  // SEO plain text is preserved (style must not bleed into <title>/og).
  assert.ok(!/<title>[^<]*<span/.test(html), "<title> must be plain text");

  // A first heading that does NOT match the title is preserved.
  const body2 = JSON.stringify([
    { type: "heading", props: { level: "h2", style: {}, html: "Baska Baslik" } },
  ]);
  const r2 = renderPost({
    slug: "ciftd2", data: { title: "Asil Baslik", date: "2026-03-01", editor: "blocks" }, body: body2,
  }, ASSETS.news);
  assert.match(r2.html, /<h2 class="xb-heading"[^>]*>Baska Baslik<\/h2>/);
});

test("[news] Title block: style is moved to H1, title appears only once", () => {
  const body = JSON.stringify([
    { type: "title", props: { level: "h1", style: {},
      html: '<span style="font-size:40px;color:#004165">Benim Basligim</span>' } },
    { type: "text", props: { style: {}, html: "Govde." } },
  ]);
  const { html } = renderPost({
    slug: "title-blok", data: { title: "Benim Basligim", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  assert.match(html, /<h1 class="entry-title"[^>]*>\s*<span style="font-size:40px;color:#004165">Benim Basligim<\/span>/);
  assert.ok(!/xb-heading[^>]*>(?:<span[^>]*>)?Benim Basligim/.test(html), "must not repeat in body");
});

test("[news] Teaser block: card summary comes ONLY from this block", () => {
  const body = JSON.stringify([
    { type: "title", props: { level: "h1", style: {}, html: "Benim Basligim" } },
    { type: "teaser", props: { style: {}, html: "Kisa ozet burada." } },
    { type: "text", props: { style: {}, html: "Govde birinci. Govde ikinci. Govde ucuncu." } },
  ]);
  const { html, entry } = renderPost({
    slug: "teaser-blok-2", data: { title: "Benim Basligim", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  // Card summary = teaser block (NOT body sentences).
  assert.equal(entry.teaser, "Kisa ozet burada.");
  assert.ok(!entry.teaser.includes("Govde"), "body text must not bleed into teaser");
  // Also printed on the page (sub-heading).
  assert.match(html, /<div class="xb-teaser"[^>]*>Kisa ozet burada\.<\/div>/);

  // When there is NO teaser block the old behaviour (first body sentences) is preserved.
  const body2 = JSON.stringify([
    { type: "text", props: { style: {}, html: "Govde birinci. Govde ikinci." } },
  ]);
  const r2 = renderPost({
    slug: "teaser-yok", data: { title: "T", date: "2026-03-01", editor: "blocks" }, body: body2,
  }, ASSETS.news);
  assert.match(r2.entry.teaser, /^Govde birinci\./);
});

test("[news] inline h2 inside a text block is a sub-heading and must not appear in teaser", () => {
  // Content pasted from Word: sub-heading as h2 inside a TEXT block.
  const body = JSON.stringify([
    { type: "text", props: { style: {},
      html: "<h2>Sharing Our Experience at the ISMAR Tutorial</h2><p>Govde birinci. Govde ikinci.</p>" } },
  ]);
  const { html, entry } = renderPost({
    slug: "ismar-h2", data: { title: "T", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  assert.ok(!entry.teaser.includes("Sharing Our Experience"), "sub-heading must not appear in teaser");
  assert.match(entry.teaser, /^Govde birinci\./);
  // Heading is preserved on the page (gets header appearance via CSS).
  assert.match(html, /<h2>Sharing Our Experience at the ISMAR Tutorial<\/h2>/);
  assert.match(html, /\.xb-page h2:not\(\.xb-heading\)/, "sub-heading CSS must be embedded");
});

test("[news] unfilled blocks are skipped in production (template leftovers)", () => {
  // Starter template: title+teaser+text filled, VIDEO and last TEXT left empty.
  const body = JSON.stringify([
    { type: "title", props: { level: "h1", style: {}, html: "Benim Basligim" } },
    { type: "teaser", props: { style: {}, html: "Kisa ozet." } },
    { type: "text", props: { style: {}, html: "Govde." } },
    { type: "youtube", props: { style: {}, url: "", ratio: "16:9" } },
    { type: "text", props: { style: {}, text: "" } },
  ]);
  const { html } = renderPost({
    slug: "sablon-artik", data: { title: "Benim Basligim", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  assert.ok(!html.includes("Enter a valid YouTube"), "empty video editor text must not go live");
  assert.ok(!/<div class="xb-text"[^>]*><\/div>/.test(html), "empty text block must not be rendered");
  assert.match(html, /Govde\./);

  // Everything empty -> must not be publishable.
  assert.throws(() => renderPost({
    slug: "hepsi-bos", data: { title: "T", date: "2026-03-01", editor: "blocks" },
    body: JSON.stringify([{ type: "text", props: { style: {}, text: "" } },
      { type: "youtube", props: { style: {}, url: "" } }]),
  }, ASSETS.news), /empty/i);
});

test("[news] post whose title was written in a TEXT block: no duplicate title (Teos case)", () => {
  // Real case: first block is NOT title/heading but a TEXT block with nested span+strong.
  const body = JSON.stringify([
    { type: "text", props: { style: {},
      html: '<span style="font-family:roboto"><strong><span style="font-size:25px">Teos Baslik</span></strong></span>' } },
    { type: "text", props: { style: {}, html: "Govde metni." } },
  ]);
  const { html } = renderPost({
    slug: "teos", data: { title: "Teos Baslik", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  // Title ONLY in H1, style preserved.
  assert.match(html, /<h1 class="entry-title"[^>]*>\s*<span[^>]*><strong><span style="font-size:25px">Teos Baslik<\/span>/);
  assert.ok(!/<div class="xb-text"[^>]*>(?:<span[^>]*>|<strong>)*Teos Baslik/.test(html),
    "must not be rendered again in the body");
  assert.match(html, /Govde metni\./);
});

test("[news] block CSS: standard spacing + link blue is enforced", () => {
  const body = JSON.stringify([
    { type: "text", props: { style: {},
      html: '<a href="https://x.com"><span style="color:rgb(38,38,38)">Link</span></a>' } },
  ]);
  const { html } = renderPost({
    slug: "css-kontrol", data: { title: "T", date: "2026-03-01", editor: "blocks" }, body,
  }, ASSETS.news);
  // p/ul/ol inside the body use our standard spacing instead of the theme margin.
  assert.match(html, /\.xb-page p,\.xb-page ul,\.xb-page ol\{margin:0 0 10px;\}/);
  // Inline color on a span inside a link is overridden (link stays blue).
  assert.match(html, /\.xb-page a:not\(\.xb-button\):not\(\.xb-post\) \*\{color:#0068A3!important;\}/);
});

test("[news] invalid block JSON throws", () => {
  assert.throws(() => renderPost(
    { slug: "x", data: { title: "a", date: "2026-03-01", editor: "blocks" }, body: "{bozuk" },
    ASSETS.news), /JSON/);
});

// --- T2 gallery / T3 body video ---
test("[T3] YouTube link in body is converted to iframe embed", () => {
  for (const body of [
    "Giris.\n\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n\nDevam.",
    "Giris.\n\nhttps://youtu.be/dQw4w9WgXcQ\n\nDevam.",
    "[izle](https://www.youtube.com/watch?v=dQw4w9WgXcQ)",
  ]) {
    const { html } = renderPost(post({ body }), ASSETS.news);
    assert.match(html,
      /<iframe src="https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ"/, body);
  }
});

test("[T3] Vimeo link is converted to player URL", () => {
  const { html } = renderPost(post({
    body: "x\n\nhttps://vimeo.com/123456789\n\ny",
  }), ASSETS.news);
  assert.match(html, /<iframe src="https:\/\/player\.vimeo\.com\/video\/123456789"/);
});

test("[T3] non-video link does not produce an iframe, link is preserved", () => {
  const { html } = renderPost(post({
    body: "x\n\nhttps://example.com/sayfa\n\ny",
  }), ASSETS.news);
  // the template already has a GTM <iframe>; we must NOT add a new player
  assert.ok(!/xrm-video/.test(html), "regular link must not become a player");
  assert.match(html, /href="https:\/\/example\.com\/sayfa"/);
});

test("[T3] invalid ID (strict regex) does not produce an iframe", () => {
  // not 11 characters -> not accepted as a YouTube ID, injection path closed
  const { html } = renderPost(post({
    body: "x\n\nhttps://www.youtube.com/watch?v=short\n\ny",
  }), ASSETS.news);
  assert.ok(!/youtube\.com\/embed/.test(html), "invalid ID must not be embedded");
});

test("[T2] gallery is rendered as images after the body", () => {
  const { html } = renderPost(post({
    data: { title: "a", date: "2026-03-01",
      gallery: "assets/blog/2026/11/a.webp, assets/blog/2026/11/b.webp" },
  }), ASSETS.news);
  assert.match(html, /<div class="xrm-gallery">/);
  assert.match(html, /<img src="\/assets\/blog\/2026\/11\/a\.webp"[^>]*loading="lazy"/);
  assert.equal((html.match(/xrm-gallery-item/g) || []).length, 2);
});

test("[T1] sections comma-separated string is converted to an entry array", () => {
  const { entry } = renderPost(post({
    data: { title: "a", date: "2026-03-01", sections: "featured, media" },
  }), ASSETS.news);
  assert.deepEqual(entry.sections, ["featured", "media"]);
});

// --- category-specific ---
test("[news] has-post-thumbnail is removed when there is no cover", () => {
  const { html } = renderPost(post(), ASSETS.news);
  const art = /<article id="post-\d+" class="([^"]*)"/.exec(html);
  assert.ok(art, "article tag not found");
  assert.ok(!art[1].includes("has-post-thumbnail"), art[1]);
});

test("[projects] elementor wrapper post id is updated", () => {
  const { html, entry } = renderPost(post(), ASSETS.projects);
  const w = /data-elementor-type="single-post"[^>]*class="([^"]*)"/.exec(html);
  assert.ok(w, "wrapper not found");
  assert.ok(w[1].includes(`post-${entry.id}`), w[1]);
  assert.ok(!w[1].includes(`post-${ASSETS.projects.meta.sourcePostId}`));
});

test("[projects] shared Elementor template CSS is preserved", () => {
  const { html } = renderPost(post(), ASSETS.projects);
  assert.ok(html.includes("post-7864.css"), "7864 template CSS is gone");
});

// --- helpers ---
test("getType: unknown category throws", () => {
  assert.throws(() => getType("olmayan"), /Unknown category/);
  assert.equal(getType("news").key, "news");
});

test("renderPost: throws when type is not provided", () => {
  assert.throws(
    () => renderPost(post(), { ...ASSETS.news, type: null }),
    /category \(type\) is required/);
});

test("postIdFor: stable and does not collide with legacy ids", () => {
  assert.equal(postIdFor("abc"), postIdFor("abc"));
  assert.notEqual(postIdFor("abc"), postIdFor("abd"));
  assert.ok(postIdFor("herhangi") >= NEW_ID_BASE);
  assert.ok(postIdFor("herhangi") > 11603, "must be above the highest legacy id");
});

test("patchJsonLd: WebPage and inner breadcrumb are patched", () => {
  const url = postUrl("yeni", "news");
  const out = patchJsonLd(ASSETS.news.seoGraph, {
    url,
    title: "Yeni Baslik", description: "acik",
    publishedIso: "2026-03-01T00:00:00+00:00",
    modifiedIso: "2026-03-02T00:00:00+00:00",
  });
  const page = out["@graph"].find((n) => n["@type"] === "WebPage");
  assert.equal(page["@id"], url);
  assert.equal(url, `${SITE_URL}/yeni/`, "news URL must be at root");
  assert.equal(page.datePublished, "2026-03-01T00:00:00+00:00");
  assert.equal(page.dateModified, "2026-03-02T00:00:00+00:00");
  assert.equal(page.breadcrumb.itemListElement.at(-1).name, "Yeni Baslik");
});

test("patchJsonLd: does not mutate the input", () => {
  const before = JSON.stringify(ASSETS.news.seoGraph);
  patchJsonLd(ASSETS.news.seoGraph, {
    url: "https://x/", title: "T",
    publishedIso: "2026-01-01T00:00:00+00:00",
    modifiedIso: "2026-01-01T00:00:00+00:00",
  });
  assert.equal(JSON.stringify(ASSETS.news.seoGraph), before);
});

test("patchJsonLd: throws when WebPage node is missing", () => {
  assert.throws(() => patchJsonLd({ "@graph": [{ "@type": "WebSite" }] }, {
    url: "https://x/", title: "T",
    publishedIso: "2026-01-01T00:00:00+00:00",
    modifiedIso: "2026-01-01T00:00:00+00:00",
  }), /WebPage node not found/);
});

// Solution template: blue banner at the TOP (title + image alongside), content
// BELOW (sub-heading, summary, body text).
test("[solutions] banner: title + cover image side by side", () => {
  const { html } = renderPost({
    slug: "sol-banner",
    data: { title: "AR Way Finding", date: "2026-12-09", cover: "wp-content/uploads/a.jpg" },
    body: "Govde metni.",
  }, ASSETS.solutions);
  assert.match(html, /<section class="xrm-sol-hero" data-layout="standard">/, "blue banner must be present");
  assert.match(html, /<h1 class="xrm-sol-title"[^>]*>AR Way Finding<\/h1>/, "title in banner");
  assert.match(html, /<div class="xrm-sol-hero-img"><img src="\/wp-content\/uploads\/a\.jpg"/,
    "cover image in banner, next to the title");
  assert.match(html, /<section class="xrm-sol-body entry-content">/, "content below the banner");
});

test("[solutions] no empty image box in banner when there is no cover", () => {
  const { html } = renderPost({
    slug: "sol-kapaksiz", data: { title: "Events", date: "2026-12-09" }, body: "Metin.",
  }, ASSETS.solutions);
  assert.match(html, /<h1 class="xrm-sol-title"[^>]*>Events<\/h1>/);
  // Class name appears in CSS; the MARKUP box must not be rendered.
  assert.ok(!/<div class="xrm-sol-hero-img">/.test(html), "image box must not be rendered at all");
});

test("[solutions] block body: title in banner, blocks in body", () => {
  const body = JSON.stringify([
    { type: "heading", props: { level: "h2", html: "Ara baslik", pos: { x: 40, y: 260, w: 600, h: 60 } } },
    { type: "teaser", props: { html: "Kisa ozet", pos: { x: 40, y: 340, w: 600, h: 60 } } },
    { type: "text", props: { html: "Govde metni", pos: { x: 40, y: 430, w: 600, h: 120 } } },
  ]);
  const { html, entry } = renderPost({
    slug: "sol-blok", data: { title: "Events", date: "2026-12-09", editor: "blocks" }, body,
  }, ASSETS.solutions);
  assert.match(html, /<h1 class="xrm-sol-title"[^>]*>Events<\/h1>/, "title comes from banner");
  assert.match(html, /xb-heading[^>]*>Ara baslik/, "sub-heading in body");
  // Summary is now INSIDE THE BANNER (below the title) -- must NOT be repeated in the body.
  assert.match(html, /<p class="xrm-sol-hero-teaser">Kisa ozet<\/p>/, "summary in banner");
  assert.ok(!/class="xb-teaser"/.test(html), "summary must not appear a second time in the body");
  assert.equal(entry.teaser, "Kisa ozet", "card summary from teaser block");
});

// --- SHARE CARD (WhatsApp/LinkedIn/X preview) ---
// Problem: og:image was hard-coded to the OLD domain, file not there
// (404) -> no image on shared links. twitter:image was a STATIC image
// left over from the source page the template was scraped from (same on every page).
test("[share] og:image and twitter:image are the post's OWN cover, same URL", () => {
  const { html } = renderPost({
    slug: "paylas", data: { title: "Paylasim", date: "2026-12-10", cover: "assets/blog/2026/12/x.webp" },
    body: "Govde metni burada.",
  }, ASSETS.solutions);
  const og = /<meta property="og:image" content="([^"]*)"/.exec(html);
  const tw = /<meta name="twitter:image" content="([^"]*)"/.exec(html);
  assert.ok(og, "og:image must be present");
  assert.ok(tw, "twitter:image must be present");
  assert.equal(tw[1], og[1], "both must point to the same image");
  assert.match(og[1], /\/assets\/blog\/2026\/12\/x\.webp$/, "post's own cover");
  assert.ok(og[1].startsWith(SITE_URL), "absolute URL from the site's own domain");
  assert.ok(!/Zeynep|Perihan/.test(html), "no leftover image from the template source");
});

test("[share] no image tag is rendered when there is no cover", () => {
  const { html } = renderPost({
    slug: "paylas-kapaksiz", data: { title: "Kapaksiz", date: "2026-12-10" },
    body: "Sadece metin var.",
  }, ASSETS.solutions);
  assert.ok(!/<meta name="twitter:image"/.test(html), "empty twitter:image must not remain");
});
