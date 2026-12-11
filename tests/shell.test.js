import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { extractShell, applyShell, readShell } from "../tools/lib/shell.js";

const page = (header, footer, body = "<main>page body</main>") =>
  `<html><body>${header}${body}${footer}</body></html>`;

const HEADER = '<header data-rocket-location-hash="abc" data-elementor-type="header"'
  + ' class="elementor elementor-10598 elementor-location-header">OLD NAV</header>';
const FOOTER = '<footer data-rocket-location-hash="def" id="footer"'
  + ' class="wpbf-page-footer">OLD FOOTER</footer>';

const SHELL = {
  header: '<header data-elementor-type="header" class="elementor elementor-location-header">NEW NAV</header>',
  footer: '<footer id="footer" class="wpbf-page-footer">NEW FOOTER</footer>',
};

test("one header/footer file replaces the region on a page", () => {
  const out = applyShell(page(HEADER, FOOTER), SHELL);
  assert.match(out, /NEW NAV/);
  assert.match(out, /NEW FOOTER/);
  assert.doesNotMatch(out, /OLD NAV|OLD FOOTER/);
  assert.match(out, /<main>page body<\/main>/, "page content must stay untouched");
});

test("a second run changes nothing (idempotent)", () => {
  const once = applyShell(page(HEADER, FOOTER), SHELL);
  assert.equal(applyShell(once, SHELL), once);
});

test("pages without a header/footer region are returned untouched", () => {
  const plain = "<html><body><main>no shell here</main></body></html>";
  assert.equal(applyShell(plain, SHELL), plain);
});

test("no shell files -> page is not touched (never blank out the site)", () => {
  const src = page(HEADER, FOOTER);
  assert.equal(applyShell(src, null), src);
});

test("extractShell drops the per-page WP Rocket hash", () => {
  const { header, footer } = extractShell(page(HEADER, FOOTER));
  assert.doesNotMatch(header + footer, /data-rocket-location-hash/);
  assert.match(header, /OLD NAV/);
  assert.match(footer, /OLD FOOTER/);
});

// The real files: one header and one footer for the whole site.
test("the site ships exactly one header and one footer file", () => {
  const shell = readShell("site");
  assert.ok(shell?.header, "site/header-footer/header.html must exist");
  assert.ok(shell?.footer, "site/header-footer/footer.html must exist");
});

test("Contact Us in the nav is a plain link, not an Elementor anchor/popup", () => {
  const header = fs.readFileSync("site/header-footer/header.html", "utf8");
  assert.match(header, /href="\/contact-us\/"/, "it must point at the real page");
  assert.doesNotMatch(header, /e-anchor/,
    "the e-anchor class makes Elementor swallow the click instead of navigating");
  assert.doesNotMatch(header, /elementor-action%3Aaction%3Dpopup/, "no popup action left");
});

test("extractShell reports a missing region as null", () => {
  const { header, footer } = extractShell("<html><body>nothing</body></html>");
  assert.equal(header, null);
  assert.equal(footer, null);
});
