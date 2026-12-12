// Named after the behaviour they protect, not the function they call (Part 18).
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, escapeText, safeHref, sanitizeWithPolicy } from '../src/lib/sanitize.js';
import { richtext, plaintext, hasMarkup } from '../src/lib/richtext.js';

test('a script tag never survives, closed or not', () => {
  assert.equal(richtext('<script>alert(1)</script>'), '');
  assert.equal(richtext('<script>alert(1)'), '');
  assert.equal(richtext('a<script src="x.js"></script>b'), 'ab');
  assert.equal(richtext('<SCRIPT>alert(1)</SCRIPT>'), '');
});

test('event handlers are dropped, the element may stay', () => {
  assert.equal(richtext('<b onclick="steal()">hi</b>'), '<b>hi</b>');
  assert.equal(richtext('<span ONMOUSEOVER=alert(1)>hi</span>'), '<span>hi</span>');
});

test('javascript: and data: hrefs are refused', () => {
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('JaVaScRiPt:alert(1)'), null);
  assert.equal(safeHref('java\tscript:alert(1)'), null);
  assert.equal(safeHref('java' + String.fromCharCode(0) + 'script:alert(1)'), null);
  assert.equal(safeHref('java script:alert(1)'), null);
  assert.equal(safeHref('data:text/html,<script>'), null);
  assert.equal(safeHref('vbscript:msgbox'), null);
  assert.equal(safeHref('//evil.example/x'), null);
  assert.equal(safeHref('../relative'), null);
});

test('the hrefs we do allow come back unchanged', () => {
  assert.equal(safeHref('/news/'), '/news/');
  assert.equal(safeHref('#main'), '#main');
  assert.equal(safeHref('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeHref('mailto:info@xr-masters.com'), 'mailto:info@xr-masters.com');
});

test('a link with a refused href loses the href, not the text', () => {
  assert.equal(richtext('<a href="javascript:alert(1)">click</a>'), '<a href="#">click</a>');
});

test('external links get their new-tab attributes from the renderer', () => {
  assert.equal(
    richtext('<a href="https://example.com">x</a>'),
    '<a href="https://example.com" target="_blank" rel="noopener">x</a>'
  );
  assert.equal(richtext('<a href="/news/">x</a>'), '<a href="/news/">x</a>');
});

test('an author cannot set target, rel or any other attribute we own', () => {
  assert.equal(richtext('<a href="/x/" target="_top" rel="dofollow" id="x">y</a>'), '<a href="/x/">y</a>');
});

test('style is limited to token values', () => {
  assert.equal(richtext('<span style="color:var(--c-orange)">x</span>'), '<span style="color:var(--c-orange)">x</span>');
  assert.equal(richtext('<span style="color:red">x</span>'), '<span>x</span>');
  assert.equal(richtext('<span style="position:fixed;top:0">x</span>'), '<span>x</span>');
  assert.equal(
    richtext('<span style="background:url(javascript:alert(1))">x</span>'),
    '<span>x</span>'
  );
});

test('class is limited to the fixed set', () => {
  assert.equal(richtext('<span class="lead evil">x</span>'), '<span class="lead">x</span>');
  assert.equal(richtext('<span class="elementor-widget">x</span>'), '<span>x</span>');
});

test('unknown tags are unwrapped and their text survives', () => {
  assert.equal(richtext('<div><h1>Title</h1><p>text</p></div>'), 'Titletext');
  assert.equal(richtext('<iframe src="https://evil.example"></iframe>keep'), 'keep');
});

test('malformed and unbalanced markup is repaired, never echoed', () => {
  assert.equal(richtext('<b>bold'), '<b>bold</b>');
  assert.equal(richtext('</b>stray'), 'stray');
  assert.equal(richtext('<b><em>x</b></em>'), '<b><em>x</em></b>');
  assert.equal(richtext('<b'), '&lt;b');
});

test('comments and doctypes are removed', () => {
  assert.equal(richtext('a<!-- <script>x</script> -->b'), 'ab');
  assert.equal(richtext('<!doctype html>a'), 'a');
});

test('text is escaped, existing entities are left alone', () => {
  assert.equal(escapeText('a < b & c'), 'a &lt; b &amp; c');
  assert.equal(escapeText('&amp; &#39; &x'), '&amp; &#39; &amp;x');
  assert.equal(escapeHtml(`<"'&>`), '&lt;&quot;&#39;&amp;&gt;');
});

test('plaintext fields keep no markup at all', () => {
  assert.equal(plaintext('<b>bold</b> text'), 'bold text');
  assert.equal(hasMarkup('plain words'), false);
  assert.equal(hasMarkup('has <b>markup</b>'), true);
});

test('a policy that allows nothing still returns escaped text', () => {
  const out = sanitizeWithPolicy('<b>x</b> & y', { tags: [], attrs: () => null });
  assert.equal(out, 'x &amp; y');
});
