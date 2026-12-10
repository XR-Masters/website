// Solutions tuvalinde fare ile gezinmeyi GERCEK tarayicida dener:
//   tekerlek  -> yakinlastir/uzaklastir
//   sol tus   -> bos alandan surükleyince tuval kayar
//   cift tik  -> %100
//   blok surükleme olcege gore dogru mesafe gider
//
//   node tools/test-canvas-zoom.js

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
const BASE = "http://127.0.0.1:4011";

const server = spawn(process.execPath, [path.join("tools", "dev-server.js")], {
  cwd: ROOT, stdio: "ignore",
  env: { ...process.env, PORT: "4011", GITHUB_CLIENT_ID: "test", GITHUB_CLIENT_SECRET: "test" },
});
process.on("exit", () => server.kill());

for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`${BASE}/api/config`)).ok) break; } catch { /* bekle */ }
  await new Promise((r) => setTimeout(r, 200));
}

let fails = 0;
const check = (name, ok, extra = "") => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) fails++;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });

// Girisi atla, editoru solutions kategorisinde ac (serbest tuval).
await page.evaluate(() => {
  document.getElementById("login").hidden = true;
  document.getElementById("app").hidden = false;
  document.getElementById("view-list").hidden = true;
  document.getElementById("view-builder").hidden = false;
});
await page.selectOption("#bld-cat", "solutions").catch(() => {});
await page.evaluate(() => {
  const cat = document.getElementById("bld-cat");
  if (cat.value !== "solutions") {
    cat.insertAdjacentHTML("beforeend", '<option value="solutions">Solutions</option>');
    cat.value = "solutions";
  }
  cat.dispatchEvent(new Event("change", { bubbles: true }));
});

const zoomNow = () => page.evaluate(() =>
  Number(document.getElementById("bld-canvas").style.zoom || 1));
const wrapBox = await page.locator(".bld-canvas-wrap").boundingBox();
const cx = wrapBox.x + wrapBox.width / 2, cy = wrapBox.y + wrapBox.height / 2;

console.log("\n=== serbest tuval ===");
check("tuval serbest modda", await page.locator("#bld-canvas.bld-free").count() === 1);

console.log("\n=== tekerlek ile zoom ===");
await page.mouse.move(cx, cy);
await page.mouse.wheel(0, -200);                 // yukari = yakinlastir
await page.waitForTimeout(120);
const zIn = await zoomNow();
check("yukari tekerlek yakinlastirir", zIn > 1.05, `zoom=${zIn.toFixed(2)}`);
check("yuzde rozeti gorunur", await page.locator(".bld-zoom-badge.show").count() === 1,
  (await page.locator(".bld-zoom-badge").textContent().catch(() => "")) || "");

await page.mouse.wheel(0, 600);                  // asagi = uzaklastir
await page.waitForTimeout(120);
const zOut = await zoomNow();
check("asagi tekerlek uzaklastirir", zOut < zIn, `zoom=${zOut.toFixed(2)}`);

for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
await page.waitForTimeout(150);
const zMin = await zoomNow();
check("en fazla uzaklasma sinirli", zMin >= 0.34, `zoom=${zMin.toFixed(2)}`);
for (let i = 0; i < 60; i++) await page.mouse.wheel(0, -400);
await page.waitForTimeout(150);
const zMax = await zoomNow();
check("en fazla yakinlasma sinirli", zMax <= 2.51, `zoom=${zMax.toFixed(2)}`);

console.log("\n=== cift tiklama %100'e doner ===");
await page.mouse.dblclick(cx, cy);
await page.waitForTimeout(150);
check("cift tiklama sifirlar", Math.abs(await zoomNow() - 1) < 0.001, `zoom=${await zoomNow()}`);

console.log("\n=== sol tus ile kaydirma ===");
await page.evaluate(() => {                      // kaydirilacak alan olsun
  const w = document.querySelector(".bld-canvas-wrap");
  w.scrollTop = 40; w.scrollLeft = 0;
});
const before = await page.evaluate(() => {
  const w = document.querySelector(".bld-canvas-wrap");
  return { top: w.scrollTop, left: w.scrollLeft };
});
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx - 120, cy - 60, { steps: 8 });
await page.mouse.up();
const after = await page.evaluate(() => {
  const w = document.querySelector(".bld-canvas-wrap");
  return { top: w.scrollTop, left: w.scrollLeft };
});
check("sol tusla surükleyince tuval kaydi",
  after.top > before.top || after.left > before.left,
  `once ${before.left}/${before.top} -> simdi ${after.left}/${after.top}`);

console.log("\n=== olcekli surükleme mesafesi ===");
// Blok ekle, zoom %200 yap, 100 ekran pikseli surükle -> blok 50 tuval px gitmeli.
await page.evaluate(() => {
      const btn = [...document.querySelectorAll('#bld-elements button.bld-el')]
    .find((b) => b.title === 'Text');
  if (btn) btn.click();
});
await page.waitForTimeout(200);
const added = await page.locator("#bld-canvas .bld-free-item").count();
if (!added) {
  console.log("  ATLA  palet butonu bulunamadi (blok eklenemedi)");
} else {
  // Zoom'u GERCEK yoldan (tekerlek) yap: ic degisken de guncellensin.
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 8 && await zoomNow() < 1.8; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(40);
  }
  const z = await zoomNow();
  const item = page.locator("#bld-canvas .bld-free-item").first();
  await item.scrollIntoViewIfNeeded();
  const grip = item.locator(".bld-grip");
  const box = await ((await grip.count()) ? grip : item).boundingBox();
  const startLeft = await item.evaluate((el) => parseFloat(el.style.left) || 0);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  const moved = (await item.evaluate((el) => parseFloat(el.style.left) || 0)) - startLeft;
  const want = 100 / z;         // ekran pikseli -> tuval pikseli
  check(`zoom %${Math.round(z * 100)}: 100 ekran px = ~${want.toFixed(0)} tuval px`,
    Math.abs(moved - want) < 12, `${moved.toFixed(0)}px`);
}

check("konsol hatasi yok", errors.length === 0, errors.slice(0, 2).join(" | "));
await browser.close();
server.kill();
console.log(`\n${fails ? `${fails} HATA` : "hepsi gecti"}`);
process.exit(fails ? 1 : 0);
