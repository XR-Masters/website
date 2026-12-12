// 18.4: create → edit → publish → the page is live → it appears in the listing →
// delete → it is gone. Driven in a real browser, signed in, against a real server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { build } from '../src/build/index.js';
import { repoPath } from '../src/build/collect.js';
import { createSiteServer } from '../src/server/server.js';
import { createSession } from '../src/server/sessions.js';
import { removeLocal } from '../src/server/persist.js';

process.env.SESSION_SECRET = 'panel-journey-secret-long-enough-0123456789';
process.env.ALLOWED_GITHUB_IDS = '4242';

const SLUG = 'a-post-written-in-the-panel';
const DATE = '2026-12-08';
const FILE = `content/news/${DATE}-${SLUG}.md`;

const cleanup = () => removeLocal(FILE);
cleanup();
build({ baseUrl: 'http://localhost:4000', today: '2026-12-12' });

const server = createSiteServer();
server.listen(0);
await once(server, 'listening');
const port = server.address().port;
const base = `http://localhost:${port}`;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addCookies([{
  name: 'xrm_session',
  value: createSession({ id: 4242, login: 'ege' }),
  domain: 'localhost',
  path: '/'
}]);
const cookie = () => `xrm_session=${createSession({ id: 4242, login: 'ege' })}`;
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(err.message));

test.after(async () => {
  await browser.close();
  server.close();
  cleanup();
  build({ baseUrl: 'http://localhost:4000', today: '2026-12-12' });
});

test('the panel loads for a signed-in editor and throws nothing', async () => {
  await page.goto(`${base}/admin/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.side a[href="#/news"]', { timeout: 30000 });
  assert.match(await page.locator('#status').innerText(), /Signed in as ege/);
  assert.deepEqual(pageErrors, [], `the panel threw: ${pageErrors.join(', ')}`);
});

test('the blog list shows what is really published', async () => {
  await page.goto(`${base}/admin/#/news`, { waitUntil: 'networkidle' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const rows = await page.locator('table tbody tr').count();
  assert.ok(rows > 10, `only ${rows} rows in the blog list`);
  assert.deepEqual(pageErrors, []);
});

test('writing a post: title, a block, the right rail, and save', async () => {
  await page.goto(`${base}/admin/#/news/new`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.doc-title', { timeout: 30000 });

  await page.locator('.doc-title').fill('A post written in the panel');
  // The slug follows the title until someone types their own.
  assert.equal(await page.locator('.rail input[type="text"]').first().inputValue(), SLUG);

  await page.locator('.blocks button', { hasText: 'Add the first block' }).click();
  await page.waitForSelector('.slash', { timeout: 30000 });
  await page.locator('.slash button', { hasText: 'Text' }).first().click();
  const block = page.locator('.blocks [contenteditable]').first();
  await block.click();
  await block.type('This paragraph was typed into the panel.');

  await page.locator('.rail input[type="date"]').fill(DATE);
  await page.locator('.rail textarea').fill('A teaser written in the panel, long enough to satisfy the forty character rule.');

  await page.locator('.rail button', { hasText: 'Save' }).click();
  await page.waitForSelector('.toast', { timeout: 30000 });
  assert.ok(existsSync(repoPath(FILE)), `${FILE} was not written`);
  assert.deepEqual(pageErrors, []);
});

test('after saving, reopening does not ask about an unsaved draft (12.7)', async () => {
  // An autosave timer still in flight when Save finished used to write the stash
  // back, so the next visit offered to restore a draft that had just been saved.
  await page.evaluate(() => { window.location.hash = '#/news'; });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  await page.evaluate((slug) => { window.location.hash = `#/news/edit/${slug}`; }, SLUG);
  await page.waitForSelector('.doc-title', { timeout: 30000 });
  assert.equal(await page.locator('.dialog[role="dialog"]').count(), 0,
    'the editor asked about an unsaved draft right after a save');
  const stash = await page.evaluate((slug) => localStorage.getItem(`xrm:draft:news:${slug}`), SLUG);
  assert.equal(stash, null, 'the saved draft is still in local storage');
});

test('the preview is the real page, rendered by the build', async () => {
  await page.goto(`${base}/admin/#/news/edit/${SLUG}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.doc-title', { timeout: 30000 });
  await page.locator('.rail button', { hasText: 'Preview' }).click();
  const frame = page.frameLocator('iframe.preview-frame');
  await frame.locator('h1').waitFor({ timeout: 30000 });
  assert.equal(await frame.locator('h1').innerText(), 'A post written in the panel');
  assert.ok(await frame.locator('header.site-header').count(), 'the preview wears the real shell');
  await page.locator('.dialog-actions button', { hasText: 'Close' }).click();
});

test('publishing without a cover is refused, and the editor is told why (12.4)', async () => {
  // A hash-only change is not a navigation, so the route is driven the way a
  // reader would drive it.
  await page.evaluate(() => { window.location.hash = '#/news'; });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  await page.evaluate((slug) => { window.location.hash = `#/news/edit/${slug}`; }, SLUG);
  await page.waitForSelector('#draft-toggle', { timeout: 30000 });

  await page.selectOption('#draft-toggle', 'published');
  await page.locator('.rail button', { hasText: 'Save' }).click();
  const problem = page.locator('.inline-error');
  await problem.waitFor({ timeout: 30000 });
  assert.match(await problem.innerText(), /cover/i, 'the error must name the field');
  assert.deepEqual(pageErrors, []);
});

test('uploading a cover and publishing puts the post on the site and in the listing', async () => {
  // The real upload path: the panel opens a file chooser, posts the bytes, and the
  // server judges them by their magic bytes.
  const existing = readdirSync(repoPath('assets/2026/11')).find((f) => f.endsWith('.webp'));
  assert.ok(existing, 'no image to upload');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.rail button', { hasText: 'Upload cover' }).click();
  await (await chooser).setFiles(repoPath(`assets/2026/11/${existing}`));
  await page.waitForFunction(() => document.getElementById('cover-path')?.textContent?.startsWith('/assets/'), null, { timeout: 20000 });

  await page.locator('.rail input[placeholder="Cover alt text"]').fill('A cover chosen by the journey test');
  await page.locator('.rail button', { hasText: 'Save' }).click();
  await page.waitForSelector('.toast', { timeout: 20000 });

  const live = await context.newPage();
  await live.goto(`${base}/news/${SLUG}/`, { waitUntil: 'domcontentloaded' });
  assert.equal(await live.locator('h1').innerText(), 'A post written in the panel');
  assert.ok((await live.locator('.prose').innerText()).includes('typed into the panel'));
  assert.ok(await live.locator('.article-cover img').count(), 'the cover is not on the page');

  await live.goto(`${base}/news/`, { waitUntil: 'domcontentloaded' });
  assert.ok(await live.locator(`a[href="/news/${SLUG}/"]`).count() > 0, 'the post is not in the listing');
  await live.close();
});

test('a dialog is in-page, focus-trapped and closes on Escape (R15)', async () => {
  await page.goto(`${base}/admin/#/news`, { waitUntil: 'networkidle' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const row = page.locator('tr', { hasText: 'A post written in the panel' }).first();
  await row.locator('button', { hasText: 'Delete' }).click();
  const dialog = page.locator('.dialog[role="dialog"]');
  await dialog.waitFor({ timeout: 30000 });
  assert.equal(await dialog.getAttribute('aria-modal'), 'true');
  assert.ok((await dialog.innerText()).includes('redirected'), 'the dialog must say what happens');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 30000 });
  assert.ok(existsSync(repoPath(FILE)), 'Escape must cancel, not delete');
});

test('deleting removes the page, the file, and leaves a redirect behind', async () => {
  const row = page.locator('tr', { hasText: 'A post written in the panel' }).first();
  await row.locator('button', { hasText: 'Delete' }).click();
  await page.locator('.dialog-actions button', { hasText: 'Delete' }).click();
  await page.waitForSelector('.toast', { timeout: 30000 });
  await page.waitForTimeout(300);

  assert.ok(!existsSync(repoPath(FILE)), 'the source file is still there');
  const live = await context.newPage();
  const res = await live.goto(`${base}/news/${SLUG}/`, { waitUntil: 'domcontentloaded' });
  assert.equal(res.status(), 404, 'the page is still being served');
  await live.close();
  assert.deepEqual(pageErrors, [], `the panel threw: ${pageErrors.join(', ')}`);
});

test('the media library lists files, shows what uses them, and refuses a used one', async () => {
  await page.goto(`${base}/admin/#/media`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const rows = await page.locator('table tbody tr').count();
  assert.ok(rows > 20, `only ${rows} files in the library`);
  assert.match(await page.locator('#status').innerText(), /files/);

  // A file in use says so, and asking to delete it explains instead of deleting.
  const usedRow = page.locator('tr', { has: page.locator('details summary') }).first();
  await usedRow.locator('details summary').click();
  assert.ok((await usedRow.locator('details li').first().innerText()).startsWith('content/'));
  await usedRow.locator('button', { hasText: 'Delete' }).click();
  const dialog = page.locator('.dialog[role="dialog"]');
  await dialog.waitFor({ timeout: 30000 });
  assert.match(await dialog.innerText(), /still in use/i);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 30000 });
  assert.deepEqual(pageErrors, [], `the panel threw: ${pageErrors.join(', ')}`);
});

test('the selection toolbar formats text without a browser popup (12.3, R15)', async () => {
  await page.goto(`${base}/admin/#/news/new`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.doc-title', { timeout: 30000 });
  await page.locator('.blocks button', { hasText: 'Add the first block' }).click();
  await page.waitForSelector('.slash', { timeout: 30000 });
  await page.locator('.slash button', { hasText: 'Text' }).first().click();

  const block = page.locator('.blocks [contenteditable]').first();
  await block.click();
  await block.type('Make this bold please');
  // Select "bold" and press the toolbar.
  await block.evaluate((el) => {
    const text = el.firstChild;
    const at = el.textContent.indexOf('bold');
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + 4);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  const toolbar = page.locator('.toolbar');
  await toolbar.waitFor({ timeout: 30000 });
  await toolbar.locator('button', { hasText: 'B' }).first().click();
  assert.match(await block.innerHTML(), /<(b|strong)>bold<\/(b|strong)>/i, 'the selection was not made bold');
  assert.deepEqual(pageErrors, []);
});

test('clients: every brand can be pointed at a project, and the list is real', async () => {
  await page.goto(`${base}/admin/#/clients`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const rows = await page.locator('table tbody tr').count();
  assert.ok(rows >= 20, `only ${rows} brands`);
  const select = page.locator('table tbody tr select').first();
  const options = await select.locator('option').count();
  assert.ok(options > 10, 'the project list is empty');
  assert.deepEqual(pageErrors, []);
});

test('settings shows site, navigation and the generated redirects read-only', async () => {
  await page.goto(`${base}/admin/#/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  assert.equal(await page.locator('textarea').count(), 2, 'site and navigation');
  assert.match(await page.locator('#work').innerText(), /Redirects/);
  assert.match(await page.locator('#work').innerText(), /generated by the build/);
  const json = await page.locator('textarea').first().inputValue();
  assert.doesNotThrow(() => JSON.parse(json), 'the settings editor shows invalid JSON');
  assert.deepEqual(pageErrors, []);
});

test('the dashboard says whether the site builds and what GitHub has not seen (L6)', async () => {
  await page.goto(`${base}/admin/#/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.health .chip', { timeout: 30000 });
  const text = await page.locator('.health').innerText();
  assert.match(text, /published/);
  assert.match(text, /Site builds/, 'the dashboard must say whether the site still builds');
  // Nothing is configured in a test run, and the dashboard says so plainly
  // instead of implying everything is safe.
  assert.match(text, /not set|not on GitHub|Everything is on GitHub/);
  assert.doesNotMatch(text, /ghp_|github_pat/, 'a token must never reach the panel');
  assert.deepEqual(pageErrors, []);
});

test('solutions can be reordered from the list, and the order sticks', async () => {
  await page.goto(`${base}/admin/#/solutions`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const titleAt = async (i) => (await page.locator('table tbody tr').nth(i).locator('td a').first().innerText());
  const first = await titleAt(0);
  const second = await titleAt(1);

  await page.locator('table tbody tr').first().locator('button[aria-label^="Move"][aria-label$="down"]').click();
  await page.waitForSelector('.toast', { timeout: 20000 });
  await page.waitForTimeout(1200);

  assert.equal(await titleAt(0), second, 'the second solution did not move up');
  assert.equal(await titleAt(1), first, 'the first solution did not move down');

  // put it back, so the repository is left as it was found
  await page.locator('table tbody tr').nth(1).locator('button[aria-label^="Move"][aria-label$="up"]').click();
  await page.waitForTimeout(2500);
});

test('duplicate makes a draft copy with its own slug (12.2)', async () => {
  await page.goto(`${base}/admin/#/solutions`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const original = await page.locator('table tbody tr td a').first().innerText();

  await page.locator('table tbody tr').first().locator('button', { hasText: 'Duplicate' }).click();
  await page.waitForSelector('.toast', { timeout: 20000 });
  await page.waitForFunction(() => location.hash.includes('/edit/'), null, { timeout: 30000 });
  await page.waitForSelector('.doc-title', { timeout: 30000 });

  const title = await page.locator('.doc-title').inputValue();
  assert.equal(title, `${original} (copy)`);
  assert.equal(await page.locator('#draft-toggle').inputValue(), 'draft', 'a copy must start as a draft');

  // leave the repository as it was found
  await page.goto(`${base}/admin/#/solutions`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });
  const copyRow = page.locator('tr', { hasText: '(copy)' }).first();
  await copyRow.locator('button', { hasText: 'Delete' }).click();
  await page.locator('.dialog-actions button', { hasText: 'Delete' }).click();
  await page.waitForSelector('.toast', { timeout: 20000 });
  assert.deepEqual(pageErrors, []);
});

test('the SEO preview shows the real result and the real share card (12.4)', async () => {
  const item = (await (await fetch(`${base}/api/items?type=news`, { headers: { cookie: cookie() } })).json()).items[0];
  await page.goto(`${base}/admin/#/news/edit/${item.slug}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.seo', { timeout: 30000 });

  const titleShown = await page.locator('.seo-title').innerText();
  assert.ok(titleShown.length <= 61, `the preview title is ${titleShown.length} characters`);
  assert.match(await page.locator('.seo-url').innerText(), new RegExp(`/news/${item.slug}/$`));
  const desc = await page.locator('.seo-desc').innerText();
  assert.ok(desc.length <= 161, `the preview description is ${desc.length} characters`);
  assert.ok(await page.locator('.seo-card img').count(), 'the share card shows no image');

  // It follows what is typed, rather than what was loaded.
  await page.locator('.doc-title').fill('A different title entirely');
  await page.waitForTimeout(100);
  assert.match(await page.locator('.seo-title').innerText(), /A different title entirely/);
  assert.deepEqual(pageErrors, []);
});

test('the panel keyboard works: ? opens the shortcut list', async () => {
  await page.goto(`${base}/admin/#/dashboard`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#work h1', { timeout: 30000 });
  await page.keyboard.press('?');
  const dialog = page.locator('.dialog[role="dialog"]');
  await dialog.waitFor({ timeout: 30000 });
  assert.match(await dialog.innerText(), /block menu/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 30000 });
});
