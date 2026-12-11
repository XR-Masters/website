// Panel test in a real browser: clickability, login, publishing.
// node tools/test-ui.js
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:4000";
const EMAIL = "e.baykal1923@gmail.com";
const PASS = "Nisanege2011";
const SLUG = "ui-testi-gonderisi";

let fail = 0;
const ok = (c, m) => { if (!c) fail++; console.log(`  ${c ? "PASS  " : "FAIL  "} ${m}`); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
const badRequests = [];
page.on("pageerror", (e) => errors.push(String(e)));
const knownSiteGaps = [];
page.on("response", (r) => {
  if (r.status() < 400) return;
  const u = r.url().replace(BASE, "");
  // In step 4 we deliberately enter the wrong password; that 401 is expected.
  if (r.status() === 401 && u.endsWith("/api/login")) return;
  // Cloudflare bot-protection script: also present on the existing WordPress pages;
  // that endpoint does not exist in the static copy. Known site limitation, not a panel issue.
  if (u.includes("/cdn-cgi/")) { knownSiteGaps.push(`${r.status()} ${u}`); return; }
  badRequests.push(`${r.status()} ${u}`);
});

console.log("1) page opens");
await page.goto(BASE, { waitUntil: "networkidle" });
ok(await page.isVisible("#login"), "login screen visible");
ok(!(await page.isVisible("#app")), "app hidden");

console.log("2) are HIDDEN elements really hidden? (this was the previous bug)");
for (const id of ["confirm", "preview", "progress", "toast", "cover-thumb"]) {
  const visible = await page.isVisible(`#${id}`).catch(() => false);
  ok(!visible, `#${id} hidden`);
}

console.log("3) does the overlay swallow clicks?");
// can we actually type in the login fields?
await page.fill("#l-email", EMAIL);
await page.fill("#l-pass", PASS);
ok((await page.inputValue("#l-email")) === EMAIL, "typed into email field");

console.log("4) wrong password shows error");
await page.fill("#l-pass", "wrongpassword");
await page.click("#btn-login");
await page.waitForSelector("#login-error:not([hidden])", { timeout: 5000 });
ok(await page.isVisible("#login-error"), (await page.textContent("#login-error")).trim());

console.log("5) login with correct password");
await page.fill("#l-pass", PASS);
await page.click("#btn-login");
await page.waitForSelector("#app:not([hidden])", { timeout: 10000 });
ok(await page.isVisible("#app"), "app opened");
ok(!(await page.isVisible("#confirm")), "confirm dialog CLOSED (was the real bug)");
ok(!(await page.isVisible("#preview")), "preview CLOSED");
ok((await page.textContent("#username")).includes("Ege"), await page.textContent("#username"));

console.log("6) list loaded and clickable");
await page.waitForSelector(".item", { timeout: 10000 });
const count = await page.locator(".item").count();
ok(count > 0, `${count} rows shown`);
ok(await page.isEnabled("#btn-new"), "'New content' button is clickable");

console.log("7) category filters populated");
const cats = await page.locator("#filter-cat option").allTextContents();
ok(cats.length === 3, `filter options: ${cats.join(" / ")}`);
const fcats = await page.locator("#f-cat option").allTextContents();

console.log("8) editor opens");
await page.click("#btn-new");
await page.waitForSelector("#view-editor:not([hidden])", { timeout: 5000 });
ok(await page.isVisible("#f-title"), "title field visible");
ok(fcats.length === 2, `editor categories: ${fcats.join(" / ")}`);

console.log("9) Turkish slug is generated from title");
await page.fill("#f-title", "Panel UI Testi: Şğıöçü Denemesi");
await page.waitForTimeout(200);
const autoSlug = await page.inputValue("#f-slug");
ok(/^[a-z0-9-]+$/.test(autoSlug), `slug="${autoSlug}"`);

console.log("10) form is filled");
await page.fill("#f-slug", SLUG);
await page.fill("#f-desc", "Post created by real browser test.");
await page.fill("#f-body", "## Subtitle\n\nBody **text** here.");
const n = await page.textContent("#desc-count");
ok(Number(n) > 0, `description counter: ${n}`);

console.log("11) preview opens and iframe loads");
await page.click("#btn-preview");
await page.waitForSelector("#preview:not([hidden])", { timeout: 10000 });
ok(await page.isVisible("#preview"), "preview opened");
const frame = page.frameLocator("#preview-frame");
await frame.locator("h1").first().waitFor({ timeout: 15000 });
const h1 = await frame.locator("h1").first().textContent();
ok(h1.includes("Panel UI Testi"), `iframe h1: ${h1.trim().slice(0, 50)}`);
await page.click("#preview-close");
ok(!(await page.isVisible("#preview")), "preview closed");

console.log("12) publishing");
await page.click("#btn-publish");
await page.waitForSelector("#result-link:not([hidden])", { timeout: 60000 });
const href = await page.getAttribute("#result-link", "href");
ok(!!href, `result link: ${href}`);

console.log("13) published page actually opens");
const res = await page.request.get(BASE + href);
ok(res.ok(), `HTTP ${res.status()}`);
const html = await res.text();
ok(html.includes("Panel UI Testi"), "title on page");
ok(!/\{\{[A-Z_]+\}\}/.test(html), "no placeholder remaining");

console.log("14) visible in list");
await page.click("#btn-back");
await page.waitForSelector(".item", { timeout: 10000 });
ok(await page.locator(`.item:has-text("${SLUG}")`).count() > 0, "found in list");

console.log("15) delete confirmation opens and works");
await page.locator(`.item:has-text("${SLUG}") button:has-text("Sil")`).click();
await page.waitForSelector("#confirm:not([hidden])", { timeout: 5000 });
ok(await page.isVisible("#confirm"), "confirm dialog opened");
await page.click("#confirm-yes");
await page.waitForTimeout(3000);
await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector(".item", { timeout: 15000 });
ok(await page.locator(`.item:has-text("${SLUG}")`).count() === 0, "deleted");

console.log("16) no JS errors and no bad requests");
ok(errors.length === 0, errors.length ? errors.slice(0, 3).join(" | ") : "no JS errors");
ok(badRequests.length === 0,
  badRequests.length ? badRequests.slice(0, 5).join(" | ") : "panel requests clean");
if (knownSiteGaps.length) {
  console.log(`  NOTE   known site limitation (not panel): `
    + `${[...new Set(knownSiteGaps)].join(", ")}`);
}

await page.screenshot({ path: "tools/generated/panel-ui.png", fullPage: false });
console.log("\nscreenshot: tools/generated/panel-ui.png");
await browser.close();
console.log(`\n${fail === 0 ? "ALL UI TESTS PASSED" : `${fail} UI TEST(S) FAILED`}`);
process.exit(fail === 0 ? 0 : 1);
