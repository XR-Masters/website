// The "Other Projects" sidebar on a single project page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rebuildRelatedProjects } from "../tools/lib/listing.js";

// Real skeleton: the breadcrumb, the heading, and the loop grid belonging to it.
const sidebarPage = (frozen = '<div class="e-loop-item">frozen card</div>') =>
  "<head></head><body>"
  + '<li itemprop="itemListElement" class="wpbf-breadcrumb">'
  + '<a href="https://www.xr-masters.com/xperiences/" itemprop="item">'
  + "<span itemprop=\"name\">Xperiences</span></a></li>"
  + '<h3 class="elementor-heading-title elementor-size-default">Other Xperiences</h3>'
  + `<div class="elementor-loop-container elementor-grid" role="list">${frozen}</div>`
  + "</body>";

const projects = () => ([
  { slug: "alpha", title: "Alpha", url: "/xperiences/alpha/", cover: "assets/a.jpg" },
  { slug: "beta", title: "Beta", url: "/xperiences/beta/", cover: "assets/b.jpg" },
  { slug: "gamma", title: "Gamma", url: "/xperiences/gamma/", cover: "assets/c.jpg" },
  { slug: "delta", title: "Delta", url: "/xperiences/delta/", cover: "assets/d.jpg" },
]);

test("related: a project page never recommends itself", () => {
  const out = rebuildRelatedProjects(sidebarPage(), projects(), "beta");
  assert.ok(!out.includes('href="/xperiences/beta/"'), "the page you are on must be left out");
  assert.match(out, /href="\/xperiences\/alpha\//);
  assert.match(out, /href="\/xperiences\/delta\//, "the next newest fills the free slot");
});

test("related: shows three, newest first, and drops the frozen export cards", () => {
  const out = rebuildRelatedProjects(sidebarPage(), projects(), "zeta");
  assert.equal((out.match(/class="xrm-proj e-loop-item"/g) ?? []).length, 3);
  assert.ok(!out.includes("frozen card"), "the WordPress copy must be replaced");
});

test("related: thumbnails come from each project's own cover", () => {
  const out = rebuildRelatedProjects(sidebarPage(), projects(), "zeta");
  assert.match(out, /src="\/assets\/a\.jpg"/);
  assert.match(out, /src="\/assets\/b\.jpg"/);
});

test("related: Xperiences wording becomes Projects, addresses stay /xperiences/", () => {
  const out = rebuildRelatedProjects(sidebarPage(), projects(), "zeta");
  assert.match(out, /<h3[^>]*>Other Projects<\/h3>/);
  assert.match(out, /<span itemprop="name">Projects<\/span>/);
  assert.match(out, /<a href="\/projects\/" itemprop="item">/, "crumb points at the real listing");
  assert.ok(!out.includes("Other Xperiences"));
  assert.match(out, /href="\/xperiences\/alpha\//, "URLs are untouched (F12)");
});

test("related: running twice changes nothing (idempotent)", () => {
  const once = rebuildRelatedProjects(sidebarPage(), projects(), "beta");
  assert.equal(rebuildRelatedProjects(once, projects(), "beta"), once);
});

test("related: a page without that sidebar is untouched", () => {
  const plain = "<head></head><body><p>no sidebar here</p></body>";
  assert.equal(rebuildRelatedProjects(plain, projects(), "alpha"), plain);
});

test("related: nothing to recommend leaves the old cards in place", () => {
  const out = rebuildRelatedProjects(sidebarPage(), [{ slug: "solo", title: "Solo" }], "solo");
  assert.ok(out.includes("frozen card"), "better the stale card than an empty box");
});
