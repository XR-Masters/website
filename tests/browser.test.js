// 18.3, and the reason L14 exists: every one of the worst bugs on the old site was
// found by opening the page and clicking, not by reading code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { build } from '../src/build/index.js';
import { createSiteServer } from '../src/server/server.js';
import { readFileSync } from 'node:fs';
import { repoPath } from '../src/build/collect.js';

const COPY = JSON.parse(readFileSync(repoPath('data/site.json'), 'utf8')).sections;

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'browser-test-secret-long-enough-0123456789';
process.env.ALLOWED_GITHUB_IDS = '4242';
process.env.FORMS_ENDPOINT = '/contact-us/';

const built = build({ baseUrl: 'http://localhost:4000', today: '2026-12-12' });
assert.deepEqual(built.errors, []);

const server = createSiteServer();
server.listen(0);
await once(server, 'listening');
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch();

test.after(async () => {
  await browser.close();
  server.close();
});

async function open(path = '/', options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  return { context, page, errors };
}

const firstNews = built.index.find((i) => i.type === 'news');

test('no page throws a script error, with or without JavaScript', async () => {
  for (const path of ['/', '/news/', `${firstNews.url}`, '/contact-us/']) {
    const { context, page, errors } = await open(path);
    await page.waitForTimeout(200);
    assert.deepEqual(errors, [], `${path} threw: ${errors.join(', ')}`);
    await context.close();
  }
});

test('the navigation panel opens on hover and the keyboard reaches it (10.2)', async () => {
  const { context, page } = await open('/');
  const panel = page.locator('.has-panel').first().locator('.nav-panel');
  assert.equal(await panel.isVisible(), false, 'the panel must start closed');

  await page.locator('.has-panel > .nav-link').first().hover();
  await panel.waitFor({ state: 'visible', timeout: 15000 });

  // And by keyboard, which is the part the old site never had.
  await page.mouse.move(0, 0);
  await panel.waitFor({ state: 'hidden', timeout: 15000 });
  await page.locator('.has-panel > .nav-link').first().focus();
  await panel.waitFor({ state: 'visible', timeout: 15000 });
  const inPanel = panel.locator('a').first();
  assert.ok(await inPanel.isVisible());
  await context.close();
});

test('a panel entry without an icon still gets the full text column', async () => {
  // The solutions have no icon, and a fixed 32 px icon column put the title in the
  // icon slot: it wrapped one letter per line. The panel must also fit the window.
  const { context, page } = await open('/');
  await page.locator('.has-panel > .nav-link').first().focus();
  await page.waitForTimeout(250);
  const panel = page.locator('.nav-panel').first();
  await panel.waitFor({ state: 'visible' });

  const title = panel.locator('.np-title').first();
  const box = await title.boundingBox();
  assert.ok(box.width > 120, `a panel title is only ${Math.round(box.width)} px wide`);
  const lineHeight = await title.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  assert.ok(box.height <= lineHeight * 2.2, 'a panel title is wrapping over more than two lines');

  const panelBox = await panel.boundingBox();
  assert.ok(panelBox.y + panelBox.height <= 900, 'the panel runs past the bottom of the window');
  await context.close();
});

test('Contact navigates on the first click — the bug the old site shipped', async () => {
  const { context, page } = await open('/');
  await page.getByRole('link', { name: 'Contact', exact: true }).first().click();
  await page.waitForURL('**/contact-us/', { timeout: 15000 });
  assert.match(page.url(), /\/contact-us\/$/);
  assert.equal(await page.locator('h1').innerText(), 'Contact us');
  await context.close();
});

test('the whole site works with JavaScript disabled (R1)', async () => {
  const { context, page } = await open('/', { javaScriptEnabled: false });
  // Every section is visible: nothing waits for a script to be revealed.
  for (const heading of [COPY.solutions, COPY.updates]) {
    assert.ok(await page.getByRole('heading', { name: heading }).first().isVisible(),
      `${heading} is invisible without JavaScript`);
  }
  await page.getByRole('link', { name: 'Contact', exact: true }).first().click();
  await page.waitForURL('**/contact-us/');
  assert.ok(await page.locator('main form').isVisible(), 'the form must exist without JavaScript');
  await context.close();
});

test('Load more appends in place, keeps the reader where they are, and a reload starts over (L4)', async () => {
  const { context, page } = await open('/news/');
  const cards = page.locator('.listing .grid > article.card');
  assert.equal(await cards.count(), 12);
  const more = page.locator('[data-load-more]');
  await more.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await more.click();
  await page.waitForFunction(() => document.querySelectorAll('.listing .grid > article.card').length === 24);
  assert.equal(new URL(page.url()).pathname, '/news/', 'the address must not change');
  assert.equal(await page.evaluate(() => window.scrollY), before, 'the page jumped (L4)');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('article.card') !== null), true,
    'focus must land on the first new card');
  await page.reload();
  assert.equal(await cards.count(), 12, 'a reload starts again at the first set');

  // Without JavaScript it is a link to the next page, and it still works.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const plainPage = await plain.newPage();
  await plainPage.goto(`${base}/news/`);
  await plainPage.locator('[data-load-more]').click();
  await plainPage.waitForURL(`${base}/news/page/2/`);
  assert.ok(await plainPage.locator('article.card').count() > 0);
  await plain.close();
  await context.close();
});

test('an article never recommends the page the reader is on (L3)', async () => {
  const { context, page } = await open(firstNews.url);
  const related = page.locator('section', { hasText: 'More from the blog' }).first();
  const hrefs = await related.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  assert.ok(hrefs.length > 0, 'the related list is empty');
  assert.ok(!hrefs.includes(firstNews.url), 'the article recommends itself');
  await context.close();
});

test('a form with a missing field comes back with an error summary that focuses (11.2)', async () => {
  const { context, page } = await open('/contact-us/');
  await page.locator('#f-name').fill('');
  await page.locator('main button[type="submit"]').click();
  await page.waitForSelector('.form-error', { timeout: 15000 });
  const links = await page.locator('.form-error a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  assert.ok(links.includes('#f-name'), 'the summary must link to the empty field');
  await page.locator('.form-error a').first().click();
  const focused = await page.evaluate(() => document.activeElement?.id || document.location.hash);
  assert.ok(String(focused).includes('name'), `focus went to ${focused}`);
  await context.close();
});

test('on a phone the burger opens the menu and every item is reachable', async () => {
  const { context, page } = await open('/', { viewport: { width: 390, height: 780 } });
  const list = page.locator('.nav-list');
  assert.equal(await list.isVisible(), false, 'the menu must start closed on a phone');
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await page.locator('label.nav-burger').click();
  await list.waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'opening the menu scrolled the page');
  const items = await list.locator('a').count();
  assert.ok(items >= 5, `only ${items} links in the mobile menu`);
  await context.close();
});

test('reduced motion means no transitions', async () => {
  const { context, page } = await open('/', { reducedMotion: 'reduce' });
  const duration = await page.evaluate(() => {
    const card = document.querySelector('.card') || document.body;
    return getComputedStyle(card).transitionDuration;
  });
  const ms = duration.endsWith('ms') ? parseFloat(duration) : parseFloat(duration) * 1000;
  assert.ok(ms < 50, `transitions still run: ${duration}`);
  await context.close();
});

test('the skip link is the first thing the keyboard reaches, and it works', async () => {
  const { context, page } = await open('/');
  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => document.activeElement?.className);
  assert.match(String(first), /skip-link/);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  assert.match(page.url(), /#main$/);
  await context.close();
});

test('focus is always visible', async () => {
  const { context, page } = await open('/');
  await page.locator('.nav-link').first().focus();
  const outline = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return `${style.outlineWidth} ${style.outlineStyle}`;
  });
  assert.match(outline, /3px solid/, `the focus ring is "${outline}"`);
  await context.close();
});

test('the fonts a page asks for actually load', async () => {
  const { context, page } = await open('/');
  const failed = [];
  page.on('response', (res) => {
    if (res.url().includes('/fonts/') && !res.ok()) failed.push(`${res.status()} ${res.url()}`);
  });
  await page.reload({ waitUntil: 'load' });
  const family = await page.evaluate(() => getComputedStyle(document.querySelector('h1')).fontFamily);
  assert.match(family, /Montserrat/);
  assert.deepEqual(failed, []);
  await context.close();
});
