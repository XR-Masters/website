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

test("parseLegacyPost: alanlari dogru cikarir", () => {
  const p = parseLegacyPost(SAMPLE, "mr-companies");
  assert.equal(p.slug, "mr-companies");
  assert.equal(p.source, "legacy");
  assert.equal(p.id, 7579);
  assert.equal(p.title, "M&R Companies AR");          // entity cozuldu
  assert.equal(p.description, "Aciklama metni");
  assert.equal(p.date, "2021-03-12T14:33:42+00:00");
  assert.equal(p.modified, "2022-07-24T14:47:26+00:00");
  assert.equal(p.cover, "../wp-content/uploads/2021/03/x.png");
  assert.equal(p.coverWidth, 1324);
  assert.equal(p.coverHeight, 834);
  assert.equal(p.format, "standard");
  assert.deepEqual(p.ownCss, []);                     // ikisi de paylasilan
});

test("parseLegacyPost: kendi Elementor CSS'ini ayirt eder", () => {
  const html = SAMPLE.replace("post-4534.css", "post-11218.css");
  assert.deepEqual(parseLegacyPost(html, "x").ownCss, ["11218"]);
});

test("parseLegacyPost: video formatini tanir", () => {
  const html = SAMPLE.replace("single-format-standard", "single-format-video");
  assert.equal(parseLegacyPost(html, "x").format, "video");
});

test("parseLegacyPost: og:title yoksa h1'e duser", () => {
  const html = SAMPLE.replace(/<meta property="og:title"[^>]*>/, "");
  assert.equal(parseLegacyPost(html, "x").title, "M&R Companies AR");
});

test("parseLegacyPost: hicbiri yoksa slug'a duser", () => {
  const p = parseLegacyPost("<html><body></body></html>", "yedek-slug");
  assert.equal(p.title, "yedek-slug");
  assert.equal(p.date, null);
  assert.equal(p.format, "standard");
});

test("decodeEntities: sayisal ve isimli entity'ler", () => {
  assert.equal(decodeEntities("a&#038;b"), "a&b");
  assert.equal(decodeEntities("&#x41;"), "A");
  assert.equal(decodeEntities("&quot;x&quot;"), '"x"');
  assert.equal(decodeEntities("&lt;b&gt;"), "<b>");
  // &amp; en son cozulmeli, yoksa &amp;lt; -> < olurdu
  assert.equal(decodeEntities("&amp;lt;"), "&lt;");
});

test("sortByDateDesc: en yeni once", () => {
  const sorted = sortByDateDesc([
    { slug: "orta", date: "2020-05-05T00:00:00+00:00" },
    { slug: "yeni", date: "2026-01-01T00:00:00+00:00" },
    { slug: "eski", date: "2014-01-03T00:00:00+00:00" },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["yeni", "orta", "eski"]);
});

test("sortByDateDesc: tarihi olmayan en sona", () => {
  const sorted = sortByDateDesc([
    { slug: "yok", date: null },
    { slug: "var", date: "2020-01-01T00:00:00+00:00" },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["var", "yok"]);
});

test("sortByDateDesc: ayni tarihte slug'a gore stabil", () => {
  const d = "2020-01-01T00:00:00+00:00";
  const sorted = sortByDateDesc([
    { slug: "b", date: d }, { slug: "a", date: d },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["a", "b"]);
});

test("sortByDateDesc: ayni GUN, published damgasina gore en yeni ustte", () => {
  // Stack sirasi: ayni gunde published (tam zaman) belirler, slug degil.
  const day = "2026-11-19";
  const sorted = sortByDateDesc([
    { slug: "once", date: day, published: "2026-11-19T10:00:00Z" },
    { slug: "sonra", date: day, published: "2026-11-19T15:00:00Z" },
  ]);
  assert.deepEqual(sorted.map((p) => p.slug), ["sonra", "once"], "en yeni published ustte");
});

test("sortByDateDesc: published'li panel postu, damgasiz legacy'nin ustunde (ayni gun)", () => {
  const day = "2026-11-19";
  const sorted = sortByDateDesc([
    { slug: "legacy", date: day },                                  // damgasiz -> gun 00:00
    { slug: "panel", date: day, published: "2026-11-19T09:00:00Z" },
  ]);
  assert.equal(sorted[0].slug, "panel", "damgali olan daha yeni sayilir");
});

test("sortByDateDesc: tarih degisince sira degisir (published sabit kalsa bile)", () => {
  // Gercek vaka: 3 post 10/11/12 tarihli. 1. postun tarihi 13 yapilinca listede
  // en uste gelmeli (eskiden published birincil anahtar oldugu icin KALIYORDU).
  const mk = (slug, date, published) => ({ slug, date, published });
  const before = sortByDateDesc([
    mk("p1", "2026-12-10", "2026-12-10T09:00:00Z"),
    mk("p2", "2026-12-11", "2026-12-11T09:00:00Z"),
    mk("p3", "2026-12-12", "2026-12-12T09:00:00Z"),
  ]);
  assert.deepEqual(before.map((p) => p.slug), ["p3", "p2", "p1"]);

  // p1'in TARIHI 13 oldu; published ilk yayin damgasi olarak AYNI kaldi.
  const after = sortByDateDesc([
    mk("p1", "2026-12-13", "2026-12-10T09:00:00Z"),
    mk("p2", "2026-12-11", "2026-12-11T09:00:00Z"),
    mk("p3", "2026-12-12", "2026-12-12T09:00:00Z"),
  ]);
  assert.deepEqual(after.map((p) => p.slug), ["p1", "p3", "p2"], "p1 en uste gelmeli");

  // Geriye almak da calisir: p1'i 09 yapinca en alta iner.
  const back = sortByDateDesc([
    mk("p1", "2026-12-09", "2026-12-10T09:00:00Z"),
    mk("p2", "2026-12-11", "2026-12-11T09:00:00Z"),
    mk("p3", "2026-12-12", "2026-12-12T09:00:00Z"),
  ]);
  assert.deepEqual(back.map((p) => p.slug), ["p3", "p2", "p1"], "p1 en alta inmeli");
});

test("sortByDateDesc: girdiyi degistirmez", () => {
  const input = [
    { slug: "a", date: "2014-01-01T00:00:00+00:00" },
    { slug: "b", date: "2026-01-01T00:00:00+00:00" },
  ];
  const copy = JSON.parse(JSON.stringify(input));
  sortByDateDesc(input);
  assert.deepEqual(input, copy);
});

// Kart kapaklari eski WordPress sitesine MUTLAK URL ile yaziliydi; kartlar
// gorselleri disaridan cekiyordu ve eski site yanit vermeyince Projects
// sayfasinda thumbnail'lar hic gorunmuyordu. Kendi alan adimiz kok-mutlak
// yola cevrilir (dosyalar zaten site/wp-content altinda).
test("localizeCover: kendi alan adi kok-mutlak yola cevrilir", () => {
  assert.equal(localizeCover("https://www.xr-masters.com/wp-content/uploads/a.jpg"),
    "/wp-content/uploads/a.jpg");
  assert.equal(localizeCover("http://xr-masters.com/wp-content/uploads/b.png"),
    "/wp-content/uploads/b.png");
});

test("localizeCover: baska alan adlari ve goreli yollar degismez", () => {
  assert.equal(localizeCover("https://i.ytimg.com/vi/abc/mqdefault.jpg"),
    "https://i.ytimg.com/vi/abc/mqdefault.jpg");
  assert.equal(localizeCover("assets/blog/x.webp"), "assets/blog/x.webp");
  assert.equal(localizeCover(null), null);
});

test("parseLegacyPost: og:image mutlak URL ise kapak yerellesir", () => {
  const html = '<body class="single-post"><meta property="og:image" '
    + 'content="https://www.xr-masters.com/wp-content/uploads/2020/12/x.jpg">'
    + '<meta property="og:title" content="Baslik">';
  assert.equal(parseLegacyPost(html, "slug").cover, "/wp-content/uploads/2020/12/x.jpg");
});

// Cogu eski sayfanin og:image'i WordPress VARSAYILAN gorseliydi -> kartlar hep
// ayni gri yer tutucuyu gosteriyordu. Boyle durumda sayfanin ilk gercek
// icerik gorseli kapak olur.
test("parseLegacyPost: varsayilan og:image yerine sayfanin kendi gorseli", () => {
  const html = '<body class="single-post">'
    + '<meta property="og:image" content="https://www.xr-masters.com/wp-content/uploads/2020/12/cropped-XRM-Default-Blog-Featured-Image-1.jpg">'
    + '<img src="/wp-content/uploads/2020/12/XR-Masters-Logo-Guide.png">'      // logo: elenir
    + '<img data-lazy-src="/wp-content/uploads/2024/11/gercek-foto.jpg">';
  assert.equal(parseLegacyPost(html, "x").cover, "/wp-content/uploads/2024/11/gercek-foto.jpg");
});

test("parseLegacyPost: gercek og:image varsa dokunulmaz", () => {
  const html = '<body class="single-post">'
    + '<meta property="og:image" content="/wp-content/uploads/2024/01/kapak.jpg">'
    + '<img src="/wp-content/uploads/2024/02/baska.jpg">';
  assert.equal(parseLegacyPost(html, "x").cover, "/wp-content/uploads/2024/01/kapak.jpg");
});

test("firstContentImage: logo/amblem/svg elenir, yoksa null", () => {
  assert.equal(firstContentImage('<img src="/wp-content/uploads/a/logo.png">'), null);
  assert.equal(firstContentImage("<p>gorsel yok</p>"), null);
});
