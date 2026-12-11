// ONE header and ONE footer for the whole site.
//
// site/header-footer/header.html and site/header-footer/footer.html are the
// single source. Every build replaces the header and footer region of every
// page in site/ with them, so editing one of those two files changes all 300+
// pages at once.
//
// No markers are needed: the <header class="...elementor-location-header"> and
// <footer class="wpbf-page-footer"> tags ARE the region. Replacing a region
// with itself is a no-op, so the injection is byte-idempotent by construction.
//
// Run order in build.js: shell first, nav dropdown second -- the dropdown is
// injected INSIDE the header, so a fresh header must be in place before it.

import fs from "node:fs";
import path from "node:path";

export const SHELL_DIR = "header-footer";

const HEADER_RE = /<header\b[^>]*elementor-location-header[^>]*>[\s\S]*?<\/header>/;
const FOOTER_RE = /<footer\b[^>]*wpbf-page-footer[^>]*>[\s\S]*?<\/footer>/;

// WP Rocket stamps a per-page hash on block elements. It is dead weight in a
// static export and it is the only reason the 316 pages had 11 "different"
// headers. Dropping it makes one shared copy possible.
const ROCKET_HASH = /\s*data-rocket-location-hash="[^"]*"/g;

const clean = (s) => s.replace(ROCKET_HASH, "");

// Pull the canonical header and footer out of one page (used once, to create
// the two files). Returns null for whichever region the page does not have.
export function extractShell(html) {
  const header = HEADER_RE.exec(html);
  const footer = FOOTER_RE.exec(html);
  return {
    header: header ? clean(header[0]) : null,
    footer: footer ? clean(footer[0]) : null,
  };
}

// Read the two files. Missing folder -> null, and the build simply skips the
// step (a half-written shell must never blank out 300 pages).
export function readShell(siteDir) {
  const dir = path.join(siteDir, SHELL_DIR);
  const read = (name) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) return null;
    const text = fs.readFileSync(file, "utf8").trim();
    return text || null;
  };
  const header = read("header.html");
  const footer = read("footer.html");
  return header || footer ? { header, footer } : null;
}

// Put the shared header/footer into one page. Pages without such a region are
// returned untouched.
export function applyShell(html, shell) {
  if (!shell) return html;
  let out = html;
  // Only the two regions are rewritten; the rest of the page is left alone (F1).
  if (shell.header) out = out.replace(HEADER_RE, () => shell.header);
  if (shell.footer) out = out.replace(FOOTER_RE, () => shell.footer);
  return out;
}
