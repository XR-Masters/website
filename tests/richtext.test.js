import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeRich, richToText } from "../tools/lib/richtext.js";

test("allowed inline tags are preserved", () => {
  const h = sanitizeRich("<strong>kalin</strong> <em>egik</em> <u>alti</u> <s>ustu</s>");
  assert.equal(h, "<strong>kalin</strong> <em>egik</em> <u>alti</u> <s>ustu</s>");
});

test("b/i -> strong/em normalize", () => {
  assert.equal(sanitizeRich("<b>x</b><i>y</i>"), "<strong>x</strong><em>y</em>");
});

test("script tag is stripped entirely, content is escaped", () => {
  const h = sanitizeRich("a<script>alert(1)</script>b");
  assert.ok(!h.includes("<script"));
  assert.ok(!h.includes("alert(1)</"));
  assert.equal(h, "aalert(1)b");
});

test("on* and unknown attributes are dropped", () => {
  const h = sanitizeRich('<span onmouseover="x()" style="color:#ff0000" class="y">z</span>');
  assert.equal(h, '<span style="color:#ff0000">z</span>');
});

test("disallowed tags like img/iframe are stripped (text content kept)", () => {
  assert.equal(sanitizeRich('<img src=x onerror=alert(1)>hi'), "hi");
  assert.equal(sanitizeRich('<iframe src="//evil"></iframe>hi'), "hi");
});

test("link schema allowlist: javascript: is downgraded to span", () => {
  assert.equal(sanitizeRich('<a href="javascript:alert(1)">t</a>'), "<span>t</span>");
  assert.match(sanitizeRich('<a href="https://x.com">t</a>'),
    /<a href="https:\/\/x\.com" rel="noopener noreferrer" target="_blank">t<\/a>/);
});

test("style allowlist: color/font/size pass, injection does not", () => {
  assert.equal(sanitizeRich('<span style="color:#abc">x</span>'), '<span style="color:#abc">x</span>');
  assert.equal(sanitizeRich('<span style="font-size:20px">x</span>'), '<span style="font-size:20px">x</span>');
  assert.equal(sanitizeRich('<span style="font-family:Roboto">x</span>'), '<span style="font-family:roboto">x</span>');
  // disallowed font / injection
  assert.equal(sanitizeRich('<span style="font-family:Comic Sans">x</span>'), "<span>x</span>");
  assert.equal(sanitizeRich('<span style="background:url(javascript:alert(1))">x</span>'), "<span>x</span>");
  assert.equal(sanitizeRich('<span style="width:9999px;position:fixed">x</span>'), "<span>x</span>");
  assert.equal(sanitizeRich('<span style="font-size:9999px">x</span>'), "<span>x</span>");
});

test("block tags: stripped in inlineOnly mode", () => {
  assert.equal(sanitizeRich("<p>a</p><h2>b</h2>", { inlineOnly: true }), "ab");
  assert.match(sanitizeRich("<p>a</p>"), /^<p>a<\/p>$/);
});

test("unclosed tags are closed, extra closing tags are ignored", () => {
  assert.equal(sanitizeRich("<strong>x"), "<strong>x</strong>");
  assert.equal(sanitizeRich("x</strong>"), "x");
});

test("div -> p normalize, br is preserved", () => {
  assert.equal(sanitizeRich("<div>a</div>"), "<p>a</p>");
  assert.equal(sanitizeRich("a<br>b"), "a<br>b");
});

test("bare < > in text are escaped", () => {
  assert.equal(sanitizeRich("1 < 2 > 0"), "1 &lt; 2 &gt; 0");
});

test("richToText: strips tags", () => {
  assert.equal(richToText("<strong>Merhaba</strong> <em>dunya</em>"), "Merhaba dunya");
});
