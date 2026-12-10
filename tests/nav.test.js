import { test } from "node:test";
import assert from "node:assert/strict";
import { injectSolutionsDropdown, solutionItems, VISIBLE_ITEMS } from "../tools/lib/nav.js";

// Menu icerik indeksinden beslenir (panelden yayinlanan solution otomatik girer).
const ITEMS = [
  { title: "AI Powered Avatars", url: "/solution/ai-powered-avatars/" },
  { title: "MyGeoVerse", url: "https://www.mygeoverse.com/" },
  { title: "AR Way Finding", url: "/solution/ar-way-finding/" },
];

// Gercek nav iskeleti (Elementor e-n-menu): Solutions ogesi emekli sayfaya linkli.
const page = () =>
  `<head></head><body><ul class="e-n-menu-heading">`
  + `<li class="e-n-menu-item"><div class="e-n-menu-title">`
  + `<a class="e-n-menu-title-container" href="/our-solutions-2-2/">`
  + `<span class="e-n-menu-title-text">Solutions</span></a></div></li>`
  + `<li class="e-n-menu-item"><div class="e-n-menu-title">`
  + `<a class="e-n-menu-title-container" href="/news/">`
  + `<span class="e-n-menu-title-text">News</span></a></div></li>`
  + `</ul></body>`;

test("dropdown: Solutions ogesine menu eklenir, emekli sayfaya link kalkar", () => {
  const out = injectSolutionsDropdown(page(), ITEMS);
  assert.match(out, /<ul id="xrm-solutions" class="xrm-sol-menu">/, "menu eklenmeli");
  assert.equal((out.match(/<li><a /g) || []).length, ITEMS.length, "her solution bir oge");
  // Emekli sayfaya giden nav linki DUSER (sayfa silinmez, tam adresle girilebilir).
  assert.ok(!out.includes('href="/our-solutions-2-2/"') || !/e-n-menu-title-container" href="\/our-solutions-2-2\//.test(out),
    "nav basligi artik emekli sayfaya gitmemeli");
  assert.match(out, /<span class="e-n-menu-title-text">Solutions<\/span>/, "baslik metni durur");
  assert.match(out, /href="\/news\/"/, "diger nav linkleri korunur");
  // Disa acilan linkler yeni sekmede.
  assert.match(out, /href="https:\/\/www\.mygeoverse\.com\/" target="_blank" rel="noopener"/);
});

test("dropdown: JS yok, saf CSS hover (Rocket/EAEL sabote edemesin)", () => {
  const out = injectSolutionsDropdown(page(), ITEMS);
  assert.ok(!out.includes("<script>"), "script enjekte edilmemeli");
  assert.ok(!out.includes("addEventListener"), "JS baglamasi olmamali");
  assert.match(out, /\.e-n-menu-item:hover \.xrm-sol-menu,\.xrm-sol-menu:hover\{display:block\}/);
});

test("dropdown: 8'den fazla oge menuyu buyutmez (kaydirilir)", () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ title: `S${i}`, url: `/solution/s${i}/` }));
  const out = injectSolutionsDropdown(page(), many);
  assert.equal((out.match(/<li><a /g) || []).length, 14, "hepsi listelenir");
  assert.match(out, new RegExp(`max-height:${VISIBLE_ITEMS * 44}px;overflow-y:auto`),
    "menu sabit yukseklikte kalip kaydirilir");
});

test("dropdown: XSS kacirilir", () => {
  const out = injectSolutionsDropdown(page(), [
    { title: '<script>alert(1)</script>', url: 'javascript:alert(1)' },
  ]);
  assert.ok(!out.includes("<script>alert"), "baslik kacirilmali");
  assert.ok(!out.includes('href="javascript:alert(1)"'), "url kacirilmali");
});

test("dropdown: tekrar calismak degistirmez (idempotent)", () => {
  const once = injectSolutionsDropdown(page(), ITEMS);
  assert.equal(injectSolutionsDropdown(once, ITEMS), once, "ikinci gecis fark uretmemeli");
  assert.equal((once.match(/<ul id="xrm-solutions" class="xrm-sol-menu">/g) || []).length, 1, "menu bir kez");
});

test("dropdown: Solutions nav'i olmayan sayfaya dokunmaz", () => {
  const plain = "<head></head><body><p>baska sayfa</p></body>";
  assert.equal(injectSolutionsDropdown(plain, ITEMS), plain);
});

test("solutionItems: indeksten yalniz solutions kayitlari menuye girer", () => {
  const items = solutionItems([
    { category: "news", slug: "haber", title: "Haber" },
    { category: "solutions", slug: "ar-way-finding", title: "AR Way Finding", url: "/solution/ar-way-finding/" },
    { category: "projects", slug: "proje", title: "Proje" },
    { category: "solutions", slug: "yeni", title: "Yeni" },     // url yoksa turetilir
  ]);
  assert.deepEqual(items, [
    { title: "AR Way Finding", url: "/solution/ar-way-finding/" },
    { title: "Yeni", url: "/solution/yeni/" },
  ]);
});
