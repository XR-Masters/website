import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToBlocks, contentRegion } from "../tools/lib/import-legacy.js";

// Eski /xperiences/ sayfalarinin markdown kaynagi yoktu -> panelde
// "not editable" idiler. Artik sayfanin icerigi bloklara cevrilir; kullanici
// duzenleyip kaydedince metin/gorsel/video KAYBOLMAZ.
const page = (inner) =>
  `<html><body><div class="elementor-element elementor-element-abc123 elementor-widget `
  + `elementor-widget-theme-post-content" data-id="abc123">`
  + `<div class="elementor-widget-container">${inner}</div></div></body></html>`;

test("htmlToBlocks: paragraf, baslik, gorsel ve video sirayla bloga cevrilir", () => {
  const blocks = htmlToBlocks(page(
    "<h2>Ara baslik</h2><p>Birinci paragraf.</p>"
    + '<img data-lazy-src="https://www.xr-masters.com/wp-content/uploads/a.jpg" src="data:image/svg+xml,x">'
    + '<iframe src="https://www.youtube.com/embed/UR7JAy2d5fs"></iframe>'
    + "<p>Ikinci paragraf.</p>"));
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "text", "image", "youtube", "text"]);
  assert.equal(blocks[0].props.level, "h2");
  assert.match(blocks[1].props.html, /Birinci paragraf\./);
  // Lazy yer tutucu (data:) degil GERCEK adres alinir ve yerellesir.
  assert.equal(blocks[2].props.src, "/wp-content/uploads/a.jpg");
  assert.match(blocks[3].props.url, /UR7JAy2d5fs/);
});

test("htmlToBlocks: ham HTML gecmez (XSS kacirilir)", () => {
  const blocks = htmlToBlocks(page('<p>guvenli <script>alert(1)</script><b onclick="x()">kalin</b></p>'));
  const html = blocks.map((b) => b.props.html).join("");
  assert.ok(!html.includes("<script"), "script atilmali");
  assert.ok(!html.includes("onclick"), "olay oznitelikleri atilmali");
  assert.match(html, /kalin/, "metin korunur");
});

test("htmlToBlocks: bos paragraflar atlanir, icerik yoksa bos dizi", () => {
  assert.deepEqual(htmlToBlocks(page("<p></p><p>  </p>")), []);
  assert.deepEqual(htmlToBlocks("<html><body>icerik kabi yok</body></html>"), []);
});

test("contentRegion: entry-content (blog temasi) da desteklenir", () => {
  const html = '<section class="entry-content article-content"><p>Metin</p></section>';
  assert.match(contentRegion(html), /<p>Metin<\/p>/);
});
