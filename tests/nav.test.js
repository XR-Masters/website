import { test } from "node:test";
import assert from "node:assert/strict";
import { injectSolutionsDropdown, solutionItems, VISIBLE_ITEMS, stripContactPopup } from "../tools/lib/nav.js";

// Menu is fed from the content index (a published solution automatically appears).
const ITEMS = [
  { title: "AI Powered Avatars", url: "/solution/ai-powered-avatars/" },
  { title: "MyGeoVerse", url: "https://www.mygeoverse.com/" },
  { title: "AR Way Finding", url: "/solution/ar-way-finding/" },
];

// Real nav skeleton (Elementor e-n-menu): Solutions item links to a retired page.
const page = () =>
  `<head></head><body><ul class="e-n-menu-heading">`
  + `<li class="e-n-menu-item"><div class="e-n-menu-title">`
  + `<a class="e-n-menu-title-container" href="/our-solutions-2-2/">`
  + `<span class="e-n-menu-title-text">Solutions</span></a></div></li>`
  + `<li class="e-n-menu-item"><div class="e-n-menu-title">`
  + `<a class="e-n-menu-title-container" href="/news/">`
  + `<span class="e-n-menu-title-text">News</span></a></div></li>`
  + `</ul></body>`;

test("dropdown: menu added to Solutions item, link to retired page removed", () => {
  const out = injectSolutionsDropdown(page(), ITEMS);
  assert.match(out, /<ul id="xrm-solutions" class="xrm-sol-menu">/, "menu must be added");
  assert.equal((out.match(/<li><a /g) || []).length, ITEMS.length, "one item per solution");
  // Nav link to the retired page REMOVED (page not deleted, still reachable by full URL).
  assert.ok(!out.includes('href="/our-solutions-2-2/"') || !/e-n-menu-title-container" href="\/our-solutions-2-2\//.test(out),
    "nav heading must no longer link to the retired page");
  assert.match(out, /<span class="e-n-menu-title-text">Solutions<\/span>/, "heading text stays");
  assert.match(out, /href="\/news\/"/, "other nav links preserved");
  // External links open in a new tab.
  assert.match(out, /href="https:\/\/www\.mygeoverse\.com\/" target="_blank" rel="noopener"/);
});

test("dropdown: no JS, pure CSS hover (Rocket/EAEL cannot sabotage)", () => {
  const out = injectSolutionsDropdown(page(), ITEMS);
  assert.ok(!out.includes("<script>"), "no script injected");
  assert.ok(!out.includes("addEventListener"), "no JS binding");
  assert.match(out, /\.e-n-menu-item:hover \.xrm-sol-menu,\.xrm-sol-menu:hover\{display:block\}/);
});

test("dropdown: more than 8 items does not expand the menu (scrollable)", () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ title: `S${i}`, url: `/solution/s${i}/` }));
  const out = injectSolutionsDropdown(page(), many);
  assert.equal((out.match(/<li><a /g) || []).length, 14, "all items listed");
  assert.match(out, new RegExp(`max-height:${VISIBLE_ITEMS * 44}px;overflow-y:auto`),
    "menu stays at fixed height and scrolls");
});

test("dropdown: XSS is escaped", () => {
  const out = injectSolutionsDropdown(page(), [
    { title: '<script>alert(1)</script>', url: 'javascript:alert(1)' },
  ]);
  assert.ok(!out.includes("<script>alert"), "title must be escaped");
  assert.ok(!out.includes('href="javascript:alert(1)"'), "url must be escaped");
});

test("dropdown: running twice changes nothing (idempotent)", () => {
  const once = injectSolutionsDropdown(page(), ITEMS);
  assert.equal(injectSolutionsDropdown(once, ITEMS), once, "second pass must produce no diff");
  assert.equal((once.match(/<ul id="xrm-solutions" class="xrm-sol-menu">/g) || []).length, 1, "menu once");
});

test("dropdown: does not touch pages without a Solutions nav item", () => {
  const plain = "<head></head><body><p>baska sayfa</p></body>";
  assert.equal(injectSolutionsDropdown(plain, ITEMS), plain);
});

// Contact Us is a real page, so the old popup overlay must not ship.
const POPUP = '<div data-elementor-type="popup" data-elementor-id="4561" class="elementor">'
  + '<div class="a"><div class="b">form</div></div></div>';
const withPopup = (extra = "") => `<body><p>page</p>${POPUP}${extra}</body>`;

test("contact popup: the whole nested block is removed", () => {
  const out = stripContactPopup(withPopup('<div class="keep">after</div>'));
  assert.ok(!out.includes('data-elementor-type="popup"'), "popup must be gone");
  assert.match(out, /<div class="keep">after<\/div>/, "markup after it stays");
  assert.match(out, /<p>page<\/p>/);
});

test("contact popup: a second run changes nothing (idempotent)", () => {
  const once = stripContactPopup(withPopup());
  assert.equal(stripContactPopup(once), once);
});

test("contact popup: pages without one are untouched", () => {
  const plain = "<body><p>nothing here</p></body>";
  assert.equal(stripContactPopup(plain), plain);
});

test("contact popup: an unbalanced block is left alone, never half-cut", () => {
  const broken = '<body><div data-elementor-type="popup"><div>oops</body>';
  assert.equal(stripContactPopup(broken), broken);
});

test("solutionItems: only solutions entries from the index enter the menu", () => {
  const items = solutionItems([
    { category: "news", slug: "haber", title: "Haber" },
    { category: "solutions", slug: "ar-way-finding", title: "AR Way Finding", url: "/solution/ar-way-finding/" },
    { category: "projects", slug: "proje", title: "Proje" },
    { category: "solutions", slug: "yeni", title: "Yeni" },     // url derived when absent
  ]);
  assert.deepEqual(items, [
    { title: "AR Way Finding", url: "/solution/ar-way-finding/" },
    { title: "Yeni", url: "/solution/yeni/" },
  ]);
});
