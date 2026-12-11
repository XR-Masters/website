// Tests the panel UI in a real browser.
//
// Login is GitHub OAuth so we cannot open a session; instead we load the panel
// and make the editor section visible manually. The markdown tools can then be
// tested against the real DOM.
//
// IMPORTANT: the panel cannot be loaded over file://. app.js is an ES module
// and the browser rejects module requests over file:// due to CORS; app.js
// would then never run and every check would silently fail.
// We therefore start the dev-server and test over http.
//
//   node tools/test-panel-ui.js

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
const BASE = "http://127.0.0.1:4000";

// Fake OAuth credentials: we don't use the login flow, we just need authReady to be true.
const server = spawn(process.execPath, [path.join("tools", "dev-server.js")], {
  cwd: ROOT, stdio: "ignore",
  env: { ...process.env, GITHUB_CLIENT_ID: "test", GITHUB_CLIENT_SECRET: "test" },
});
process.on("exit", () => server.kill());

async function waitForServer(ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(`${BASE}/api/config`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("dev-server did not start within 10 seconds");
}
await waitForServer();

let fails = 0;
const check = (name, ok, extra = "") => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) fails++;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });

const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(e.message));

await page.goto(BASE + "/", { waitUntil: "networkidle" });

console.log("\n=== login screen ===");
check("login section visible", await page.isVisible("#login"));
const btn = page.locator("#btn-login");
check("GitHub button present", await btn.isVisible());
check("button text", (await btn.textContent()).trim().includes("GitHub ile"),
  `"${(await btn.textContent()).trim()}"`);
check("GitHub icon (svg)", await page.locator("#btn-login svg").count() === 1);
check("button points to /api/login",
  (await btn.getAttribute("href")) === "/api/login");
check("email field ABSENT", await page.locator("#l-email").count() === 0);
check("password field ABSENT", await page.locator("#l-pass").count() === 0);
// No session on first visit is normal; no "session expired" error should be shown.
check("no error on clean open", !(await page.locator("#login-error").isVisible()),
  (await page.locator("#login-error").textContent()).trim());

await page.screenshot({
  path: path.join(ROOT, "tools", "generated", "panel-login.png"), fullPage: true,
});

// --- editor: skip login and make the panel visible ---
// Category selections are normally populated on login; we fill them manually
// here so that things like slug preview also work.
await page.evaluate(() => {
  document.getElementById("login").hidden = true;
  document.getElementById("app").hidden = false;
  document.getElementById("view-list").hidden = true;
  document.getElementById("view-editor").hidden = false;
});

console.log("\n=== markdown tools ===");
const tools = page.locator(".md-tools button");
// 12 core + 3 new (image upload, video, skeleton) = 15
check("15 tool buttons", await tools.count() === 15, `${await tools.count()} found`);

// Risky assumption: does data-prefix="&gt; " arrive as "> " in the browser?
const quote = await page.evaluate(() =>
  document.querySelector('[data-prefix]:not([data-prefix="## "])')
  && [...document.querySelectorAll("[data-prefix]")]
    .map((b) => b.dataset.prefix));
check("prefix values decoded (&gt; -> '> ')",
  quote.includes("> "), JSON.stringify(quote));

const body = page.locator("#f-body");

// bold
await body.fill("hello world");
await body.evaluate((t) => t.setSelectionRange(0, 5));
await page.locator('[data-wrap="**"]').click();
check("bold: wraps selection", await body.inputValue() === "**hello** world",
  await body.inputValue());

// toggle: pressing again removes it
await page.locator('[data-wrap="**"]').click();
check("bold: removed on second press", await body.inputValue() === "hello world",
  await body.inputValue());

// heading MUST go to line start, not at the cursor position
await body.fill("this is a line");
await body.evaluate((t) => t.setSelectionRange(7, 7));   // middle of "a line"
await page.locator('[data-prefix="## "]').click();
check("H2: inserted at line start", await body.inputValue() === "## this is a line",
  await body.inputValue());

// multiple lines
await body.fill("one\ntwo\nthree");
await body.evaluate((t) => t.setSelectionRange(0, 11));
await page.locator('[data-prefix="- "]').click();
check("list: applied to all selected lines",
  await body.inputValue() === "- one\n- two\n- three", JSON.stringify(await body.inputValue()));

// blockquote (entity test, real click)
await body.fill("quote");
await body.evaluate((t) => t.setSelectionRange(0, 0));
await page.locator('[data-prefix="> "]').click();
check("blockquote: adds '> '", await body.inputValue() === "> quote",
  JSON.stringify(await body.inputValue()));

// link
await body.fill("click");
await body.evaluate((t) => t.setSelectionRange(0, 5));
await page.locator('[data-md="link"]').click();
check("link: [selection](https://)",
  await body.inputValue() === "[click](https://)", await body.inputValue());

// ayirici
await body.fill("");
await page.locator('[data-md="hr"]').click();
check("hr: --- ekler", (await body.inputValue()).includes("---"));

// keyboard shortcut
await body.fill("shortcut");
await body.evaluate((t) => t.setSelectionRange(0, 8));
await body.press("Control+b");
check("Ctrl+B works", await body.inputValue() === "**shortcut**",
  await body.inputValue());

console.log("\n=== counters ===");
await body.fill("one two three four");
await page.waitForTimeout(100);
check("word counter", await page.locator("#body-words").textContent() === "4",
  await page.locator("#body-words").textContent());
check("char counter", await page.locator("#body-chars").textContent() === "18",
  await page.locator("#body-chars").textContent());

await page.screenshot({
  path: path.join(ROOT, "tools", "generated", "panel-editor.png"), fullPage: true,
});

console.log("\n=== console errors ===");
// API calls are faked so network errors are expected; no JS errors should appear
const real = errors.filter((e) => !/Failed to (load|fetch)|net::|401/i.test(e));
check("no JS errors", real.length === 0, real.slice(0, 3).join(" | "));

await browser.close();
console.log(`\n${fails === 0 ? "ALL PASSED" : `${fails} CHECK(S) FAILED`}`);
console.log("screenshots: tools/generated/panel-login.png, panel-editor.png");
process.exit(fails === 0 ? 0 : 1);
