// REAL FLOW test: opens a session in the panel, opens a real solution from the list.
//
// Expected (free canvas REMOVED):
//   - blocks are IDENTICAL to the blog panel: stacked, with drop-zones
//   - blue banner preview and 3 templates are present
//   - NO zoom/pan in the canvas
//
//   node tools/test-solution-canvas.js

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
const PORT = 4013;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = "test-secret-for-canvas-check";

const server = spawn(process.execPath, [path.join("tools", "dev-server.js")], {
  cwd: ROOT,
  stdio: "ignore",
  env: { ...process.env, PORT: String(PORT), SESSION_SECRET: SECRET,
    GITHUB_CLIENT_ID: "test", GITHUB_CLIENT_SECRET: "test" },
});
process.on("exit", () => server.kill());

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/api/config`)).ok) break; } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 200));
}

process.env.SESSION_SECRET = SECRET;
const { createSession, ALLOWED } = await import("../tools/lib/github-auth.js");
const { token } = createSession({ id: ALLOWED[0].id, login: ALLOWED[0].login });

let fails = 0;
const check = (name, ok, extra = "") => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) fails++;
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1480, height: 950 } });
await ctx.addCookies([{ name: "xrm_session", value: token, url: BASE }]);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) errors.push(m.text()); });

console.log("\n=== login and list ===");
await page.goto(`${BASE}/admin/`, { waitUntil: "networkidle" });
await page.waitForSelector("#app:not([hidden])", { timeout: 10000 });
check("session opened", await page.isVisible("#app"));
await page.click("text=Solutions");
await page.waitForTimeout(700);
const rows = page.locator("#list .item");
const count = await rows.count();
check("solutions list not empty", count > 0, `${count} records`);

console.log("\n=== solution editor ===");
if (count) await rows.first().locator("button:has-text('Edit')").click();
else await page.click("text=New Solution");
await page.waitForTimeout(700);
check("builder opened", await page.isVisible("#view-builder"));
check("category is solutions", (await page.inputValue("#bld-cat")) === "solutions");
check("NO FREE CANVAS", await page.locator("#bld-canvas.bld-free").count() === 0);
check("no absolutely-positioned block", await page.locator("#bld-canvas .bld-free-item").count() === 0);
check("blue banner preview present", await page.locator("#bld-canvas .bld-hero-prev").count() === 1);
check("3 template options present",
  await page.locator("#bld-solution-template option").count() === 3,
  `${await page.locator("#bld-solution-template option").count()} options`);
check("template box visible", await page.isVisible("#bld-solution-templates"));

console.log("\n=== same layout as blog panel ===");
await page.evaluate(() => {
  const b = [...document.querySelectorAll("#bld-elements button.bld-el")].find((x) => x.title === "Text");
  if (b) b.click();
});
await page.waitForTimeout(400);
const blocks = await page.locator("#bld-canvas .bld-block").count();
check("block added", blocks > 0, `${blocks} blocks`);
check("drop-zones present (like blog)", await page.locator("#bld-canvas .bld-drop").count() > 0);
const abs = await page.evaluate(() => {
  const el = document.querySelector("#bld-canvas .bld-block");
  return el ? getComputedStyle(el).position : "none";
});
check("blocks in flow layout (not absolute)", abs === "static" || abs === "relative", abs);

console.log("\n=== NO zoom/pan in canvas ===");
const wrap = await page.locator(".bld-canvas-wrap").boundingBox();
await page.mouse.move(wrap.x + wrap.width / 2, wrap.y + wrap.height / 2);
await page.mouse.wheel(0, -300);
await page.waitForTimeout(200);
const zoom = await page.evaluate(() => document.getElementById("bld-canvas").style.zoom || "");
check("scroll wheel does not change scale", zoom === "" || zoom === "1", `zoom="${zoom}"`);
check("no zoom badge", await page.locator(".bld-zoom-badge").count() === 0);

console.log("\n=== 3 templates can be applied ===");
// When a block is added the right panel switches to the "Element" tab; go back to the doc tab.
await page.click("#bld-tab-doc");
await page.waitForTimeout(250);
check("template selector visible", await page.isVisible("#bld-solution-template"));
for (const name of ["standard", "showcase", "demo"]) {
  await page.selectOption("#bld-solution-template", name);
  page.once("dialog", (d) => d.accept());
  await page.click("#bld-apply-solution-template");
  await page.waitForTimeout(450);
  const n = await page.locator("#bld-canvas .bld-block").count();
  const layout = await page.locator("#bld-canvas .bld-hero-prev").getAttribute("data-layout");
  check(`${name}: blocks loaded + banner changed`, n >= 3 && layout === name, `${n} blocks, banner=${layout}`);
}

await page.screenshot({ path: path.join(ROOT, "DEBUG-PICS", "panel-solution-flow.png") });
check("no console errors", errors.length === 0, errors.slice(0, 2).join(" | "));

await browser.close();
server.kill();
console.log(`\n${fails ? `${fails} FAILURE(S)` : "all passed"}`);
process.exit(fails ? 1 : 0);
