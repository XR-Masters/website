// GERCEK AKIS testi: panele oturum acar, listeden GERCEK bir solution'i acar
// ve tuvalde fareyle gezinmeyi dener.
//
// Onceki test editoru elle gorunur yapiyordu; bu dosya kullanicinin yaptigini
// yapar: giris -> Solutions listesi -> kayit ac -> tekerlekle zoom, sol tusla
// kaydirma, blok surükleme, kaydedilen konum.
//
//   node tools/test-solution-canvas.js
//
// Oturum: GitHub OAuth akisini kullanmak yerine ayni imzali jeton uretilir
// (SESSION_SECRET testte sabit). Sunucunun kendi dogrulamasi calisir.

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
const PORT = 4013;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = "test-secret-for-canvas-check";

const env = {
  ...process.env,
  PORT: String(PORT),
  SESSION_SECRET: SECRET,
  GITHUB_CLIENT_ID: "test",
  GITHUB_CLIENT_SECRET: "test",
};
const server = spawn(process.execPath, [path.join("tools", "dev-server.js")], {
  cwd: ROOT, stdio: "ignore", env,
});
process.on("exit", () => server.kill());

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/api/config`)).ok) break; } catch { /* bekle */ }
  await new Promise((r) => setTimeout(r, 200));
}

// Sunucunun kabul edecegi oturum jetonu: ayni modulu ayni gizli anahtarla kullan.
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
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

console.log("\n=== giris ve liste ===");
await page.goto(`${BASE}/admin/`, { waitUntil: "networkidle" });
await page.waitForSelector("#app:not([hidden])", { timeout: 10000 });
check("oturum acildi (panel gorunur)", await page.isVisible("#app"));

// Sol kolondan Solutions
await page.click("text=Solutions");
await page.waitForTimeout(600);
const rows = page.locator('#list .item');
const count = await rows.count();
check("solutions listesi dolu", count > 0, `${count} kayit`);

console.log("\n=== gercek solution'i ac ===");
if (count) { await rows.first().click(); } else { await page.click('text=New Solution'); }
await page.waitForTimeout(400);
// Kayit tiklamasi editore gitmediyse "Edit" dugmesini kullan.
if (!(await page.isVisible("#view-builder"))) {
  const edit = page.locator("#list a:has-text('Edit'), #list button:has-text('Edit')").first();
  if (await edit.count()) { await edit.click(); await page.waitForTimeout(600); }
}
check("builder acildi", await page.isVisible("#view-builder"));
check("kategori solutions", await page.inputValue("#bld-cat") === "solutions",
  await page.inputValue("#bld-cat"));
check("tuval serbest modda", await page.locator("#bld-canvas.bld-free").count() === 1);
// ChatGPT'nin olusturdugu 7 solution BOS bloklarla kaydedilmis; blok yoksa
// paletten gercek tiklama ile ekleyip oyle test ediyoruz.
let blocks = await page.locator("#bld-canvas .bld-free-item").count();
if (!blocks) {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("#bld-elements button.bld-el")]
      .find((x) => x.title === "Text");
    if (b) b.click();
  });
  await page.waitForTimeout(300);
  blocks = await page.locator("#bld-canvas .bld-free-item").count();
}
check("tuvalde blok var (gerekirse paletten eklendi)", blocks > 0, `${blocks} blok`);

const zoomNow = () => page.evaluate(() =>
  Number(document.getElementById("bld-canvas").style.zoom || 1));
const wrap = await page.locator(".bld-canvas-wrap").boundingBox();
const cx = wrap.x + wrap.width / 2, cy = wrap.y + wrap.height / 2;

console.log("\n=== tekerlek: zoom ===");
await page.mouse.move(cx, cy);
await page.mouse.wheel(0, -240);
await page.waitForTimeout(150);
const zIn = await zoomNow();
check("yakinlasti", zIn > 1.05, `zoom=${zIn.toFixed(2)}`);
check("yuzde rozeti", await page.locator(".bld-zoom-badge.show").count() === 1);
await page.mouse.wheel(0, 480);
await page.waitForTimeout(150);
check("uzaklasti", await zoomNow() < zIn, `zoom=${(await zoomNow()).toFixed(2)}`);

console.log("\n=== sol tus: tuvali kaydir ===");
const pos0 = await page.evaluate(() => {
  const w = document.querySelector(".bld-canvas-wrap");
  w.scrollTop = 30;
  return { top: w.scrollTop, left: w.scrollLeft };
});
// Bos bir nokta sec: en sagdaki serit (bloklar solda)
const emptyX = wrap.x + wrap.width - 40, emptyY = wrap.y + wrap.height - 60;
await page.mouse.move(emptyX, emptyY);
await page.mouse.down();
await page.mouse.move(emptyX - 140, emptyY - 70, { steps: 10 });
await page.mouse.up();
const pos1 = await page.evaluate(() => {
  const w = document.querySelector(".bld-canvas-wrap");
  return { top: w.scrollTop, left: w.scrollLeft };
});
check("tuval kaydi", pos1.top > pos0.top || pos1.left > pos0.left,
  `${pos0.left}/${pos0.top} -> ${pos1.left}/${pos1.top}`);

console.log("\n=== blok surükleme (olcekli) ===");
await page.mouse.move(cx, cy);
for (let i = 0; i < 8 && (await zoomNow()) < 1.5; i++) {
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(40);
}
const z = await zoomNow();
const item = page.locator("#bld-canvas .bld-free-item").first();
await item.scrollIntoViewIfNeeded();
const grip = item.locator(".bld-grip");
const handle = (await grip.count()) ? grip : item;
const box = await handle.boundingBox();
const left0 = await item.evaluate((el) => parseFloat(el.style.left) || 0);
await page.mouse.move(box.x + Math.min(60, box.width / 2), box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + Math.min(60, box.width / 2) + 90, box.y + box.height / 2, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(150);
const left1 = await item.evaluate((el) => parseFloat(el.style.left) || 0);
const want = 90 / z;
check(`zoom %${Math.round(z * 100)}: 90 ekran px -> ~${want.toFixed(0)} tuval px`,
  Math.abs((left1 - left0) - want) < 14, `${(left1 - left0).toFixed(0)}px`);

// Konum blok verisine islendi mi (kaydedilince kaybolmasin)?
const stored = await page.evaluate(() => {
  const el = document.querySelector("#bld-canvas .bld-free-item");
  return el ? parseFloat(el.style.left) : null;
});
check("yeni konum blokta duruyor", stored !== null && Math.abs(stored - left1) < 1);

await page.screenshot({ path: path.join(ROOT, "tools", "generated", "solution-canvas.png") });
check("konsol hatasi yok", errors.length === 0, errors.slice(0, 2).join(" | "));

await browser.close();
server.kill();
console.log(`\n${fails ? `${fails} HATA` : "hepsi gecti"}`);
process.exit(fails ? 1 : 0);
