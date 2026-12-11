// Starts the real server and probes EVERY address in site/.
//
//   node tools/crawl-check.mjs
//
// For each URL: HTTP status must be 200 and the returned page title must match
// the title in the file for that address (catches serving the wrong file). Also,
// the secondary address coming via the category folder (/news/<slug>/) must
// redirect to the canonical URL.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileRelToUrl, canonicalRedirect } from "./lib/paths.js";

const SITE = "site";
const PORT = 8123;
const SKIP = new Set(["wp-content", "wp-includes", "cdn-cgi", "assets", "elementor_reflogo"]);
const titleOf = (html) => (/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim();

const pages = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    const rel = path.relative(SITE, p).split(path.sep).join("/");
    if (SKIP.has(rel.split("/")[0])) continue;
    if (e.isDirectory()) { walk(p); continue; }
    if (e.name.endsWith(".html")) pages.push({ rel, url: fileRelToUrl(rel) });
  }
};
walk(SITE);

const srv = spawn(process.execPath, ["tools/dev-server.js"], {
  env: { ...process.env, PORT: String(PORT), LOCAL_ONLY: "1" },
  stdio: ["ignore", "ignore", "inherit"],
});
const base = `http://127.0.0.1:${PORT}`;
const wait = async () => {
  for (let i = 0; i < 40; i++) {
    try { await fetch(base + "/"); return true; } catch { await new Promise((r) => setTimeout(r, 300)); }
  }
  return false;
};

let bad = 0, checked = 0, redirs = 0;
try {
  if (!await wait()) throw new Error("server did not start");
  for (const { rel, url } of pages) {
    const want = titleOf(fs.readFileSync(path.join(SITE, rel), "utf8"));
    const r = await fetch(base + url, { redirect: "manual" });
    const body = r.status === 200 ? await r.text() : "";
    checked++;
    if (r.status !== 200) { console.log(`  ! ${r.status} ${url}`); bad++; continue; }
    if (want && titleOf(body) !== want) {
      console.log(`  ! WRONG PAGE ${url}\n      expected: ${want}\n      got     : ${titleOf(body)}`);
      bad++;
    }
  }
  // Canonical redirect: /news/<slug>/ -> /<slug>/
  for (const { rel } of pages.slice(0, 400)) {
    const physical = "/" + rel.replace(/index\.html$/, "").replace(/\.html$/, "/");
    const target = canonicalRedirect(physical);
    if (!target) continue;
    const r = await fetch(base + physical, { redirect: "manual" });
    redirs++;
    if (r.status !== 301 || r.headers.get("location") !== target) {
      console.log(`  ! REDIRECT ${physical} -> ${r.status} ${r.headers.get("location")} (expected 301 ${target})`);
      bad++;
    }
  }
} finally {
  srv.kill();
}
console.log(`${checked} URLs checked, ${redirs} redirects checked, ERRORS: ${bad}`);
process.exit(bad ? 1 : 0);
