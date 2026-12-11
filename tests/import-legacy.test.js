import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToBlocks, contentRegion } from "../tools/lib/import-legacy.js";

// Old /xperiences/ pages had no markdown source -> they were "not editable" in the panel.
// Now the page content is converted to blocks; when the user edits and saves,
// text/images/videos are NOT LOST.
const page = (inner) =>
  `<html><body><div class="elementor-element elementor-element-abc123 elementor-widget `
  + `elementor-widget-theme-post-content" data-id="abc123">`
  + `<div class="elementor-widget-container">${inner}</div></div></body></html>`;

test("htmlToBlocks: paragraph, heading, image and video converted to blocks in order", () => {
  const blocks = htmlToBlocks(page(
    "<h2>Ara baslik</h2><p>Birinci paragraf.</p>"
    + '<img data-lazy-src="https://www.xr-masters.com/wp-content/uploads/a.jpg" src="data:image/svg+xml,x">'
    + '<iframe src="https://www.youtube.com/embed/UR7JAy2d5fs"></iframe>'
    + "<p>Ikinci paragraf.</p>"));
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "text", "image", "youtube", "text"]);
  assert.equal(blocks[0].props.level, "h2");
  assert.match(blocks[1].props.html, /Birinci paragraf\./);
  // The lazy placeholder (data:) must be replaced with the REAL URL and localised.
  assert.equal(blocks[2].props.src, "/wp-content/uploads/a.jpg");
  assert.match(blocks[3].props.url, /UR7JAy2d5fs/);
});

test("htmlToBlocks: raw HTML does not pass through (XSS escaped)", () => {
  const blocks = htmlToBlocks(page('<p>guvenli <script>alert(1)</script><b onclick="x()">kalin</b></p>'));
  const html = blocks.map((b) => b.props.html).join("");
  assert.ok(!html.includes("<script"), "script must be stripped");
  assert.ok(!html.includes("onclick"), "event attributes must be stripped");
  assert.match(html, /kalin/, "text content is preserved");
});

test("htmlToBlocks: empty paragraphs are skipped, returns empty array when no content", () => {
  assert.deepEqual(htmlToBlocks(page("<p></p><p>  </p>")), []);
  assert.deepEqual(htmlToBlocks("<html><body>icerik kabi yok</body></html>"), []);
});

test("contentRegion: entry-content (blog theme) is also supported", () => {
  const html = '<section class="entry-content article-content"><p>Metin</p></section>';
  assert.match(contentRegion(html), /<p>Metin<\/p>/);
});
