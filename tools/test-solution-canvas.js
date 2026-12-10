// GERCEK AKIS testi: panele oturum acar, listeden gercek bir solution'i acar.
//
// Beklenen (serbest tuval KALDIRILDI):
//   - bloklar blog paneliyle AYNI: alt alta, drop-zone'lu
//   - mavi banner onizlemesi ve 3 sablon duruyor
//   - tuvalde zoom/pan YOK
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
  try { if ((await fetch(`${BASE}/api/config`)).ok) break; } catch { /* bekle */ }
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

console.log("\n=== giris ve liste ===");
await page.goto(`${BASE}/admin/`, { waitUntil: "networkidle" });
await page.waitForSelector("#app:not([hidden])", { timeout: 10000 });
check("oturum acildi", await page.isVisible("#app"));
await page.click("text=Solutions");
await page.waitForTimeout(700);
const rows = page.locator("#list .item");
const count = await rows.count();
check("solutions listesi dolu", count > 0, `${count} kayit`);

console.log("\n=== solution duzenleyici ===");
if (count) await rows.first().locator("button:has-text('Edit')").click();
else await page.click("text=New Solution");
await page.waitForTimeout(700);
check("builder acildi", await page.isVisible("#view-builder"));
check("kategori solutions", (await page.inputValue("#bld-cat")) === "solutions");
check("SERBEST TUVAL YOK", await page.locator("#bld-canvas.bld-free").count() === 0);
check("mutlak konumlu blok yok", await page.locator("#bld-canvas .bld-free-item").count() === 0);
check("mavi banner onizlemesi var", await page.locator("#bld-canvas .bld-hero-prev").count() === 1);
check("3 sablon secimi duruyor",
  await page.locator("#bld-solution-template option").count() === 3,
  `${await page.locator("#bld-solution-template option").count()} secenek`);
check("sablon kutusu gorunur", await page.isVisible("#bld-solution-templates"));

console.log("\n=== blog paneliyle ayni duzen ===");
await page.evaluate(() => {
  const b = [...document.querySelectorAll("#bld-elements button.bld-el")].find((x) => x.title === "Text");
  if (b) b.click();
});
await page.waitForTimeout(400);
const blocks = await page.locator("#bld-canvas .bld-block").count();
check("blok eklendi", blocks > 0, `${blocks} blok`);
check("blog gibi drop-zone'lar var", await page.locator("#bld-canvas .bld-drop").count() > 0);
const abs = await page.evaluate(() => {
  const el = document.querySelector("#bld-canvas .bld-block");
  return el ? getComputedStyle(el).position : "yok";
});
check("bloklar akis duzeninde (absolute degil)", abs === "static" || abs === "relative", abs);

console.log("\n=== tuvalde zoom/pan YOK ===");
const wrap = await page.locator(".bld-canvas-wrap").boundingBox();
await page.mouse.move(wrap.x + wrap.width / 2, wrap.y + wrap.height / 2);
await page.mouse.wheel(0, -300);
await page.waitForTimeout(200);
const zoom = await page.evaluate(() => document.getElementById("bld-canvas").style.zoom || "");
check("tekerlek olcek degistirmiyor", zoom === "" || zoom === "1", `zoom="${zoom}"`);
check("zoom rozeti yok", await page.locator(".bld-zoom-badge").count() === 0);

console.log("\n=== 3 sablon uygulanabiliyor ===");
// Blok eklenince sag panel "Element" sekmesine geciyor; belge sekmesine don.
await page.click("#bld-tab-doc");
await page.waitForTimeout(250);
check("sablon secimi gorunur", await page.isVisible("#bld-solution-template"));
for (const name of ["standard", "showcase", "demo"]) {
  await page.selectOption("#bld-solution-template", name);
  page.once("dialog", (d) => d.accept());
  await page.click("#bld-apply-solution-template");
  await page.waitForTimeout(450);
  const n = await page.locator("#bld-canvas .bld-block").count();
  const layout = await page.locator("#bld-canvas .bld-hero-prev").getAttribute("data-layout");
  check(`${name}: bloklar geldi + banner degisti`, n >= 3 && layout === name, `${n} blok, banner=${layout}`);
}

await page.screenshot({ path: path.join(ROOT, "DEBUG-PICS", "panel-solution-flow.png") });
check("konsol hatasi yok", errors.length === 0, errors.slice(0, 2).join(" | "));

await browser.close();
server.kill();
console.log(`\n${fails ? `${fails} HATA` : "hepsi gecti"}`);
process.exit(fails ? 1 : 0);
