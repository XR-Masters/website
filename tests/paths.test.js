import { test } from "node:test";
import assert from "node:assert/strict";
import { fileCandidates, fileRelToUrl, canonicalRedirect } from "../tools/lib/paths.js";

// Dosyalar klasorlere tasindi (site/news, site/projects, site/solutions,
// site/forms) AMA adresler canli sitedeki gibi kalmali (F12). Bu dosya o
// sozu test eder: URL -> dogru dosya, dosya -> dogru URL.

test("blog postu: /<slug>/ -> site/news/<slug>/index.html", () => {
  const c = fileCandidates("/hololens2-demo/");
  assert.ok(c.includes("news/hololens2-demo/index.html"), "news klasorune bakmali");
  // Bolum listesi ve duz sayfa ONCE denenir: /news/ listesi blog postuna dusmesin.
  assert.equal(c[0], "hololens2-demo/index.html");
  assert.ok(c.indexOf("hololens2-demo.html") < c.indexOf("news/hololens2-demo/index.html"));
});

test("tekil sayfa: /about-us/ -> about-us.html", () => {
  assert.ok(fileCandidates("/about-us/").includes("about-us.html"));
});

test("form sayfasi: /contact-us/ -> forms/contact-us.html", () => {
  assert.ok(fileCandidates("/contact-us/").includes("forms/contact-us.html"));
});

test("proje: /xperiences/<slug>/ -> site/projects/<slug>/", () => {
  assert.equal(fileCandidates("/xperiences/teos/")[0], "projects/teos/index.html");
});

test("solution: /solution/<slug>/ -> site/solutions/<slug>/", () => {
  assert.equal(fileCandidates("/solution/ar-way-finding/")[0], "solutions/ar-way-finding/index.html");
});

test("ana sayfa", () => {
  assert.deepEqual(fileCandidates("/"), ["index.html"]);
});

test("fileRelToUrl: yerlesim degisse de adres ayni", () => {
  assert.equal(fileRelToUrl("news/hololens2-demo/index.html"), "/hololens2-demo/");
  assert.equal(fileRelToUrl("news/index.html"), "/news/");          // liste sayfasi
  assert.equal(fileRelToUrl("projects/index.html"), "/projects/");  // liste sayfasi
  assert.equal(fileRelToUrl("projects/teos/index.html"), "/xperiences/teos/");
  assert.equal(fileRelToUrl("solutions/events/index.html"), "/solution/events/");
  assert.equal(fileRelToUrl("forms/contact-us.html"), "/contact-us/");
  assert.equal(fileRelToUrl("about-us.html"), "/about-us/");
  assert.equal(fileRelToUrl("index.html"), "/");
  // Alt sayfasi olan sayfalar (xr-masters-creators-society/creators) bozulmaz.
  assert.equal(fileRelToUrl("xr-masters-creators-society/creators/index.html"),
    "/xr-masters-creators-society/creators/");
});

test("canonicalRedirect: klasor adiyla gelen ikinci adres kanonige gider", () => {
  assert.equal(canonicalRedirect("/news/hololens2-demo/"), "/hololens2-demo/");
  assert.equal(canonicalRedirect("/projects/teos/"), "/xperiences/teos/");
  assert.equal(canonicalRedirect("/solutions/events/"), "/solution/events/");
  assert.equal(canonicalRedirect("/forms/contact-us/"), "/contact-us/");
});

test("canonicalRedirect: kanonik adresler yonlendirilmez (dongu olmaz)", () => {
  assert.equal(canonicalRedirect("/news/"), null);
  assert.equal(canonicalRedirect("/projects/"), null);
  assert.equal(canonicalRedirect("/hololens2-demo/"), null);
  assert.equal(canonicalRedirect("/xperiences/teos/"), null);
  assert.equal(canonicalRedirect("/wp-content/uploads/a.jpg"), null);
});
