import { test } from "node:test";
import assert from "node:assert/strict";
import { fileCandidates, fileRelToUrl, canonicalRedirect } from "../tools/lib/paths.js";

// Files were moved into subdirectories (site/news, site/projects, site/solutions,
// site/forms) BUT URLs must stay the same as on the live site (F12). This file
// tests that promise: URL -> correct file, file -> correct URL.

test("blog post: /<slug>/ -> site/news/<slug>/index.html", () => {
  const c = fileCandidates("/hololens2-demo/");
  assert.ok(c.includes("news/hololens2-demo/index.html"), "must look in the news directory");
  // Section list and flat page are tried FIRST: /news/ list must not fall through to a blog post.
  assert.equal(c[0], "hololens2-demo/index.html");
  assert.ok(c.indexOf("hololens2-demo.html") < c.indexOf("news/hololens2-demo/index.html"));
});

test("singular page: /about-us/ -> about-us.html", () => {
  assert.ok(fileCandidates("/about-us/").includes("about-us.html"));
});

test("form page: /contact-us/ -> forms/contact-us.html", () => {
  assert.ok(fileCandidates("/contact-us/").includes("forms/contact-us.html"));
});

test("project: /xperiences/<slug>/ -> site/projects/<slug>/", () => {
  assert.equal(fileCandidates("/xperiences/teos/")[0], "projects/teos/index.html");
});

test("solution: /solution/<slug>/ -> site/solutions/<slug>/", () => {
  assert.equal(fileCandidates("/solution/ar-way-finding/")[0], "solutions/ar-way-finding/index.html");
});

test("home page", () => {
  assert.deepEqual(fileCandidates("/"), ["index.html"]);
});

test("fileRelToUrl: URL is the same regardless of file location", () => {
  assert.equal(fileRelToUrl("news/hololens2-demo/index.html"), "/hololens2-demo/");
  assert.equal(fileRelToUrl("news/index.html"), "/news/");          // list page
  assert.equal(fileRelToUrl("projects/index.html"), "/projects/");  // list page
  assert.equal(fileRelToUrl("projects/teos/index.html"), "/xperiences/teos/");
  assert.equal(fileRelToUrl("solutions/events/index.html"), "/solution/events/");
  assert.equal(fileRelToUrl("forms/contact-us.html"), "/contact-us/");
  assert.equal(fileRelToUrl("about-us.html"), "/about-us/");
  assert.equal(fileRelToUrl("index.html"), "/");
  // Pages with sub-pages (xr-masters-creators-society/creators) must not break.
  assert.equal(fileRelToUrl("xr-masters-creators-society/creators/index.html"),
    "/xr-masters-creators-society/creators/");
});

test("canonicalRedirect: directory-style URL redirects to canonical", () => {
  assert.equal(canonicalRedirect("/news/hololens2-demo/"), "/hololens2-demo/");
  assert.equal(canonicalRedirect("/projects/teos/"), "/xperiences/teos/");
  assert.equal(canonicalRedirect("/solutions/events/"), "/solution/events/");
  assert.equal(canonicalRedirect("/forms/contact-us/"), "/contact-us/");
});

test("canonicalRedirect: canonical URLs are not redirected (no loop)", () => {
  assert.equal(canonicalRedirect("/news/"), null);
  assert.equal(canonicalRedirect("/projects/"), null);
  assert.equal(canonicalRedirect("/hololens2-demo/"), null);
  assert.equal(canonicalRedirect("/xperiences/teos/"), null);
  assert.equal(canonicalRedirect("/wp-content/uploads/a.jpg"), null);
});
