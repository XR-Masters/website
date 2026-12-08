import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderCard, prependCards, countCards, humanDate, GRID_SIZE, removeCard,
  rebuildNewsGrid, rebuildProjectsGrid, countProjectCards, renderProjectCard,
} from "../tools/lib/listing.js";

// --- /projects/ gridi: tek tip kart, 2 kolon ---
// Gercek sayfanin iskeleti: loop-grid widget (desktop'ta 1 kolon) + loop container.
const projPage = (...items) =>
  `<head></head><div class="elementor-element elementor-element-5e4273df elementor-grid-1 `
  + `elementor-grid-tablet-2 elementor-widget elementor-widget-loop-grid" data-id="5e4273df">`
  + `<div class="elementor-loop-container elementor-grid" role="list">${items.join("")}</div>`
  // Elementor'un AJAX load-more bolgesi (statikte calismaz, degistirilir)
  + `<span class="e-load-more-spinner"><svg></svg></span>`
  + `<div class="e-load-more-anchor" data-page="1" data-max-page="3"></div>`
  + `<div class="e-loop__load-more elementor-button-wrapper">`
  + `<a class="elementor-button" role="button">Load More</a></div>`
  + `<div class="e-load-more-message"></div>`
  + `</div><body></body>`;

const oldLoopItem = (slug) =>
  `<div data-elementor-type="loop-item" class="elementor e-loop-item">`
  + `<a href="/xperiences/${slug}/">eski tile</a></div>`;

const projs = () => ([
  { slug: "yeni-proje", title: "Yeni Proje", teaser: "Ozet", cover: "assets/x.webp",
    url: "/xperiences/yeni-proje/" },
  { slug: "eski-proje", title: "Eski Proje", description: "Eski ozet",
    cover: "https://site/x.jpg", url: "/xperiences/eski-proje/" },
]);

test("rebuildProjectsGrid: tum projeler tek tip kart + desktop 2 kolon", () => {
  const html = rebuildProjectsGrid(projPage(oldLoopItem("eski-proje")), projs());
  assert.equal(countProjectCards(html), 2, "her proje bir kart");
  assert.ok(!html.includes('data-elementor-type="loop-item"'), "donmus tile'lar gider");
  assert.match(html, /elementor-element-5e4273df elementor-grid-2/, "desktop 2 kolon");
  assert.match(html, /elementor-grid-tablet-2/, "tablet ayari korunur");
  assert.match(html, /xrm-proj-css/, "kart CSS'i bir kez eklenir");
  // Tekrar calismak sonucu DEGISTIRMEZ (her build ayni cikti).
  assert.equal(rebuildProjectsGrid(html, projs()), html, "idempotent olmali");
});

test("renderProjectCard: XSS kacirilir, kapak yolu kok-mutlak olur", () => {
  const c = renderProjectCard({
    slug: "x", title: "<script>alert(1)</script>", teaser: "a & b",
    cover: "assets/blog/x.webp", url: "/xperiences/x/",
  });
  assert.ok(!c.includes("<script>"), "baslik kacirilmali");
  assert.match(c, /src="\/assets\/blog\/x\.webp"/);
  assert.match(c, /a &amp; b/);
});

test("rebuildProjectsGrid: ilk pageSize gorunur, kalani Load More ile acilir", () => {
  const many = Array.from({ length: 5 }, (_, i) => ({
    slug: `p${i}`, title: `P${i}`, teaser: "t", url: `/xperiences/p${i}/`,
  }));
  const html = rebuildProjectsGrid(projPage(oldLoopItem("x")), many, { pageSize: 2 });
  assert.equal(countProjectCards(html), 5, "tum projeler sayfada");
  // Yalniz KART siniflarini say (CSS kurali ve JS'teki gecisler degil).
  assert.equal((html.match(/<div class="xrm-proj xrm-lm-hidden/g) || []).length, 3,
    "ilk 2 gorunur, kalan 3 gizli");
  // Elementor'un AJAX bolgesi (spinner/anchor/mesaj) kendi butonumuzla degisti.
  assert.ok(!html.includes("e-load-more-anchor"), "AJAX capasi kalkmali");
  assert.ok(!html.includes("e-load-more-spinner"), "spinner kalkmali");
  assert.match(html, /class="xrm-load-more"/, "kendi butonumuz eklenmeli");
  // Tekrar calismak degistirmemeli.
  assert.equal(rebuildProjectsGrid(html, many, { pageSize: 2 }), html, "idempotent");
});

// Load More JAVASCRIPTSIZ olmali: bu sayfalarda WP Rocket'in "delay JS" katmani
// (addEventListener/inline onclick/onclick property'sini kuyruga aliyor) ve
// EAEL'in olu admin-ajax handler'i her JS baglamasini sabote ediyordu.
// Saf CSS (gizli checkbox + label) ikisinden de etkilenmez -- SOZLESME BUDUR.
test("Load More: JS kullanmaz, gizli checkbox + label ile acilir", () => {
  const html = rebuildProjectsGrid(projPage(), [
    { slug: "a", title: "A", url: "/xperiences/a/" },
    { slug: "b", title: "B", url: "/xperiences/b/" },
  ], { pageSize: 1 });
  assert.ok(!html.includes("addEventListener"), "JS baglamasi olmamali");
  assert.ok(!/<button[^>]*class="xrm-load-more"/.test(html), "buton degil label kullanilmali");
  assert.match(html, /<input type="checkbox" id="xrm-lm-t"/, "gizli checkbox eklenmeli");
  assert.match(html, /<label for="xrm-lm-t" class="xrm-load-more">Load More<\/label>/, "label buton");
  assert.match(html, /\.xrm-lm-t:not\(:checked\) ~ \* \.xrm-lm-hidden\{display:none!important\}/,
    "kartlar yalniz checkbox kapaliyken gizlenmeli");
  assert.match(html, /\.xrm-lm-t:checked ~ \* \.xrm-lm-wrap\{display:none!important\}/,
    "acilinca buton gizlenmeli");
  // Checkbox body'nin BASINDA olmali ki kardes (~) secici kartlara ulassin.
  assert.match(html, /<body[^>]*><input type="checkbox" id="xrm-lm-t"/, "checkbox body basinda");
});

test("Load More: onceki build'in blogu silinip guncel konur (kendini onarir)", () => {
  // Eski/bozuk blok tasiyan sayfa: strip + yeniden ekleme ile duzelir ve
  // tekrar build byte-ayni sonuc verir.
  const once = rebuildProjectsGrid(projPage(), [{ slug: "a", title: "A", url: "/xperiences/a/" }]);
  const twice = rebuildProjectsGrid(once, [{ slug: "a", title: "A", url: "/xperiences/a/" }]);
  assert.equal(twice, once, "tekrar build fark uretmemeli");
  assert.equal((once.match(/<!--xrm-lm-->/g) || []).length, 1, "blok bir kez durmali");
});

test("rebuildProjectsGrid: loop container yoksa sayfaya dokunmaz", () => {
  const plain = "<head></head><div>baska sayfa</div>";
  assert.equal(rebuildProjectsGrid(plain, [{ slug: "a", title: "A" }]), plain);
});

// Gercek sayfanin iskeleti: grid kabi + iki "export" karti.
const legacy = (slug, title) =>
  `<article class="eael-grid-post  eael-post-grid-column eael-pg-post-1 category-blog" data-id="1">`
  + `<picture><source srcset="/x-300.jpg.webp 300w" type="image/webp"></picture>`
  + `<a class="eael-grid-post-link" href="/${slug}/" title="${title}">${title}</a>`
  + `</article>`;

const page = (...cards) =>
  `<head></head><div class="eael-post-grid eael-post-appender eael-post-appender-abc `
  + `eael-post-grid-style-two" data-layout-mode="masonry">${cards.join("")}</div></div>`;

const post = (over = {}) => ({
  slug: "yeni-yazi", title: "Yeni Yazi", description: "Ozet",
  date: "2026-11-06T00:00:00+00:00", url: "/yeni-yazi/", id: 20001,
  category: "news", cover: "wp-content/uploads/a.jpg", ...over,
});

test("humanDate: mevcut kartlardaki bicim", () => {
  assert.equal(humanDate("2026-10-11T22:52:14+00:00"), "October 11, 2026");
  assert.equal(humanDate("2026-01-01"), "January 1, 2026");
});

test("humanDate: gecersiz tarih hata verir", () => {
  assert.throws(() => humanDate("abc"), /Invalid date/);
});

test("renderCard: grid'in bekledigi class'lar ve uc link", () => {
  const html = renderCard(post());
  assert.match(html, /<article class="eael-grid-post {2}eael-post-grid-column/);
  assert.match(html, /class="eael-entry-title"/);
  assert.match(html, /class="eael-post-elements-readmore-btn"/);
  // overlay + baslik + read-more: mevcut kartlarda da uc tane
  assert.equal((html.match(/\/yeni-yazi\//g) || []).length, 3);
});

test("renderCard: kapak yoksa link sayisi ikiye duser", () => {
  // overlay gorselin icinde; gorsel yoksa sadece baslik + read-more kalir
  const html = renderCard(post({ cover: null }));
  assert.equal((html.match(/\/yeni-yazi\//g) || []).length, 2);
});

test("renderCard: baslik ve ozet kacirilir (XSS)", () => {
  const html = renderCard(post({
    title: `<script>alert(1)</script>`, description: `a " b & c`,
  }));
  assert.ok(!html.includes("<script>"), "script etiketi gecmemeli");
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a &quot; b &amp; c/);
});

test("renderCard: kapak yoksa gorsel blogu hic yazilmaz", () => {
  const html = renderCard(post({ cover: null }));
  assert.ok(!html.includes("eael-entry-media"));
  assert.match(html, /eael-entry-title/, "metin kismi yine durmali");
});

test("renderCard: kok-mutlak ve tam URL kapaklar", () => {
  assert.match(renderCard(post({ cover: "wp-content/a.jpg" })),
    /src="\/wp-content\/a\.jpg"/);
  assert.match(renderCard(post({ cover: "/wp-content/a.jpg" })),
    /src="\/wp-content\/a\.jpg"/);
  assert.match(renderCard(post({ cover: "https://cdn.example/a.jpg" })),
    /src="https:\/\/cdn\.example\/a\.jpg"/);
  // eski export kalintisi goreli yol
  assert.match(renderCard(post({ cover: "../../wp-content/a.jpg" })),
    /src="\/wp-content\/a\.jpg"/);
});

test("prependCards: yeni kart basa gelir, eskiler korunur", () => {
  const a = legacy("eski-bir", "Eski Bir");
  const b = legacy("eski-iki", "Eski Iki");
  const out = prependCards(page(a, b), [post()]);
  assert.equal(countCards(out), 3);
  // sira: yeni, eski-bir, eski-iki
  const order = [...out.matchAll(/href="\/([a-z-]+)\/" title=/g)].map((m) => m[1]);
  assert.deepEqual(order, ["yeni-yazi", "eski-bir", "eski-iki"]);
  // export kartlari BIREBIR korunmali (webp <source> dahil)
  assert.ok(out.includes(a), "eski kart aynen durmali");
  assert.ok(out.includes(b));
});

test("prependCards: limit asilinca en eski kart duser", () => {
  const olds = Array.from({ length: GRID_SIZE }, (_, i) =>
    legacy(`eski-${i}`, `Eski ${i}`));
  const out = prependCards(page(...olds), [post()]);
  assert.equal(countCards(out), GRID_SIZE);
  assert.ok(out.includes("/yeni-yazi/"), "yeni kart girmeli");
  assert.ok(!out.includes(`/eski-${GRID_SIZE - 1}/`), "en eski kart dusmeli");
});

test("prependCards: tekrar calistirmak kart cogaltmaz", () => {
  const p = page(legacy("eski-bir", "Eski Bir"));
  const once = prependCards(p, [post()]);
  const twice = prependCards(once, [post()]);
  assert.equal(countCards(twice), 2);
  assert.equal(twice, once, "ikinci calistirma ayni sonucu vermeli");
});

test("prependCards: grid disindaki HTML'e dokunmaz", () => {
  const out = prependCards(page(legacy("e", "E")), [post()]);
  assert.ok(out.startsWith("<head></head>"));
  assert.ok(out.endsWith("</div></div>"));
});

test("removeCard: silinen slug'in karti cikar, digerleri (export) kalir", () => {
  const a = legacy("kalan-haber", "Kalan Haber");
  const b = legacy("silinen-haber", "Silinen Haber");
  const out = removeCard(page(a, b), "silinen-haber");
  assert.equal(countCards(out), 1);
  assert.ok(out.includes(a), "diger kart birebir kalmali");
  assert.ok(!out.includes("/silinen-haber/"), "silinen kart gitmeli");
});

test("removeCard: olmayan slug gridi degistirmez", () => {
  const p = page(legacy("x", "X"));
  assert.equal(removeCard(p, "yok-boyle"), p);
});

test("prependCards: grid kabi yoksa hata", () => {
  assert.throws(() => prependCards("<div>hic grid yok</div>", [post()]),
    /eael-post-grid container not found/);
});

test("prependCards: grid bos ise hata (yanlis yere yazmaktansa dur)", () => {
  assert.throws(() => prependCards(page(), [post()]),
    /no <article> found in grid/);
});

// --- rebuildNewsGrid + client-side Load More ---

// Grid + EAEL "Load More" butonu + gridden SONRA footer article'i (bozulmamali).
const pageLM = (...cards) =>
  `<head></head><body>`
  + `<div class="eael-post-grid eael-post-appender eael-post-appender-abc eael-post-grid-style-two" data-layout-mode="masonry">${cards.join("")}</div></div>`
  + `<div class="eael-load-more-button-wrap"><button class="eael-load-more-button" data-args="admin-ajax-stuff"><span>Load More</span></button></div>`
  + `<footer><article class="elementor-post">Ilgili</article></footer></body>`;

const newsList = (n) => Array.from({ length: n }, (_, i) =>
  post({ slug: `haber-${i}`, title: `Haber ${i}`, id: 1000 + i }));

test("rebuildNewsGrid: tum kartlar basilir, ilk GRID_SIZE gorunur kalani gizli", () => {
  const out = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE + 4));
  assert.equal(countCards(out), GRID_SIZE + 4, "tum kartlar gride girmeli");
  // Kart-ozel say (enjekte CSS/JS de "xrm-lm-hidden" string'i icerir).
  assert.equal((out.match(/eael-grid-post xrm-lm-hidden/g) || []).length, 4, "pageSize sonrasi gizli");
  assert.ok(out.includes('class="xrm-load-more"'), "client-side buton eklenmeli");
  assert.ok(!out.includes('eael-load-more-button"'), "olu EAEL AJAX butonu kalmamali");
  assert.ok(!out.includes("admin-ajax-stuff"), "EAEL data-args silinmeli");
  assert.match(out, /elementor-post/, "gridden sonraki footer article KORUNMALI");
  assert.ok(!out.includes("<script>"), "load-more JS'siz olmali (Rocket/EAEL sabote ediyordu)");
  assert.match(out, /<input type="checkbox" id="xrm-lm-t"/, "CSS toggle eklenmeli");
});

test("rebuildNewsGrid: pageSize altinda gizli kart/buton olmaz", () => {
  const out = rebuildNewsGrid(pageLM(), newsList(3));
  assert.equal(countCards(out), 3);
  assert.ok(!out.includes("eael-grid-post xrm-lm-hidden"), "hic kart gizli olmamali");
});

test("rebuildNewsGrid: idempotent (tekrar calismak degistirmez)", () => {
  const once = rebuildNewsGrid(pageLM(), newsList(GRID_SIZE + 2));
  const twice = rebuildNewsGrid(once, newsList(GRID_SIZE + 2));
  assert.equal(twice, once);
});

test("rebuildNewsGrid: grid yoksa HTML'e dokunmaz", () => {
  const h = "<body><p>grid yok</p></body>";
  assert.equal(rebuildNewsGrid(h, newsList(5)), h);
});
