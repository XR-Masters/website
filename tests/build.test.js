import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { build, DIST } from '../src/build/index.js';
import { repoPath, collect } from '../src/build/collect.js';
import { header } from '../templates/shell.js';
import { escapeHtml } from '../src/lib/sanitize.js';
import { buildTwice } from '../tools/build-twice.js';
import { legacyGrep } from '../tools/legacy-grep.js';
import { linkCheck } from '../tools/link-check.js';
import { a11yCheck } from '../tools/a11y-check.js';
import { weightCheck } from '../tools/weight-check.js';
import { seoCheck } from '../tools/seo-check.js';

const BASE = 'https://www.xr-masters.com';
// The real date: a pinned one turns every newer post into a scheduled one.
const TODAY = new Date().toISOString().slice(0, 10);
// The headings are the client's words, in data/site.json; the tests read them from
// there so that rewriting copy never breaks a test (R12).
const RAW_COPY = JSON.parse(readFileSync(repoPath('data/site.json'), 'utf8')).sections;
// As the renderer writes it: "Updates & Recent" reaches the page as "&amp;".
const COPY = Object.fromEntries(Object.entries(RAW_COPY).map(([k, v]) => [k, escapeHtml(v)]));
const result = build({ baseUrl: BASE, today: TODAY });
const read = (rel) => readFileSync(path.join(DIST, rel), 'utf8');
const pages = () => result.files.filter((f) => f.endsWith('.html'));

test('the build succeeds with no errors', () => {
  assert.deepEqual(result.errors, []);
});

test('every page type is produced', () => {
  for (const rel of ['index.html', 'news/index.html', 'projects/index.html',
    'solutions/index.html', '404.html', 'sitemap.xml', 'robots.txt', 'feed.xml']) {
    assert.ok(result.files.includes(rel), `missing ${rel}`);
  }
  assert.ok(pages().some((f) => f.startsWith('news/') && f !== 'news/index.html'));
});

test('building twice produces identical bytes (R3)', () => {
  const { problems } = buildTwice();
  assert.deepEqual(problems, []);
});

test('the WordPress inheritance cannot reappear in the output (18.6)', () => {
  assert.deepEqual(legacyGrep().problems, []);
});

test('no broken internal link, no absolute internal URL in a body (R14)', () => {
  assert.deepEqual(linkCheck().problems, []);
});

test('the Part 14 accessibility rules hold on every page', () => {
  assert.deepEqual(a11yCheck().problems, []);
});

test('the Part 15 weight budgets hold on every page', () => {
  assert.deepEqual(weightCheck().problems, []);
});

test('the Part 13 SEO tags are present and consistent on every page', () => {
  assert.deepEqual(seoCheck().problems, []);
});

test('the header comes from one partial, so every page carries the same one (L2)', () => {
  const { index, site, nav } = collect({ today: TODAY });
  for (const rel of pages()) {
    const url = `/${rel.replace(/index\.html$/, '')}`;
    const expected = header({ site, nav, index, currentUrl: url });
    assert.ok(read(rel).includes(expected), `${rel} does not use the header partial verbatim`);
  }
});

test('nothing a visitor needs depends on JavaScript (R1)', () => {
  for (const rel of pages()) {
    const html = read(rel);
    assert.doesNotMatch(html, /\son(click|change|submit|load|mouseover)\s*=/, `${rel} has an inline handler`);
    // The only script elements are our JSON-LD blocks and the one deferred file.
    const scripts = html.match(/<script\b[^>]*>/g) || [];
    for (const tag of scripts) {
      assert.ok(
        tag.includes('application/ld+json') || tag.includes('reveal.') ,
        `${rel} has an unexpected script: ${tag}`
      );
    }
  }
});

test('the navigation opens without JavaScript and marks the current page', () => {
  const html = read('news/index.html');
  assert.match(html, /<input class="nav-toggle" type="checkbox"/, 'the mobile menu is a checkbox, not a script');
  assert.match(html, /aria-current="page"/);
  const css = read(result.files.find((f) => f.endsWith('.css')));
  assert.match(css, /\.has-panel:focus-within > \.nav-panel/, 'the panel must open on focus, not only hover');
});

test('Load more is a plain link to the next page, with no hidden toggle (L4)', () => {
  // Never the CSS checkbox again: clicking its label moved focus to it and Chrome
  // scrolled the page. A link works with no script; reveal.js enhances it.
  const listing = read('news/index.html');
  assert.doesNotMatch(listing, /batch-toggle|<label class="load-more/, 'the hidden toggle is back');
  assert.doesNotMatch(listing, /class="pager"|>Older<|>Newer</, 'Older/Newer is back');
  const pages = result.files.filter((f) => /^news\/page\/\d+\/index\.html$/.test(f));
  assert.ok(pages.length > 0, 'a 200-post listing must be paginated');
  assert.match(listing, /<a class="btn btn-secondary load-more-btn" rel="next" href="\/news\/page\/2\/" data-load-more/);
  // The count is what is really left after this page.
  const news = result.index.filter((i) => i.type === 'news').length;
  assert.match(listing, new RegExp(`aria-label="Load more, ${news - 12} more news"`));
  // The last page has nothing more to load, so it offers nothing.
  assert.doesNotMatch(read(pages.sort((a, b) => parseInt(a.split('/')[2]) - parseInt(b.split('/')[2])).at(-1)), /data-load-more/);
});

test('a draft never reaches dist', () => {
  // Borrow a cover that really exists, whatever the content library holds today.
  const borrowedCover = result.index.find((i) => i.cover)?.cover;
  const file = repoPath('content/news/2026-12-01-draft-only-for-this-test.md');
  writeFileSync(file, `---
title: Draft that must not ship
slug: draft-only-for-this-test
type: news
date: 2026-12-01
teaser: A draft exists to be invisible, and this teaser is long enough to satisfy the rule.
cover: ${borrowedCover}
coverAlt: A cover borrowed by this test
draft: true
---
{"blocks":[]}
`, 'utf8');
  try {
    const run = build({ baseUrl: BASE, today: TODAY });
    assert.deepEqual(run.errors, []);
    assert.ok(!run.files.includes('news/draft-only-for-this-test/index.html'));
    assert.ok(!read('news/index.html').includes('draft-only-for-this-test'));
    assert.ok(!read('sitemap.xml').includes('draft-only-for-this-test'));
  } finally {
    unlinkSync(file);
    build({ baseUrl: BASE, today: TODAY });
  }
});

test('a validation failure names the file and the field, and writes nothing', () => {
  const file = repoPath('content/news/2026-12-02-broken-for-this-test.md');
  writeFileSync(file, `---
title: Broken
slug: broken-for-this-test
type: news
date: 2026-12-02
teaser: short
---
{"blocks":[]}
`, 'utf8');
  try {
    const run = build({ baseUrl: BASE, today: TODAY });
    assert.ok(run.errors.length > 0);
    assert.match(run.errors.join('\n'), /content\/news\/2026-12-02-broken-for-this-test\.md \[teaser\]/);
    assert.deepEqual(run.files, [], 'a failing build writes nothing');
  } finally {
    unlinkSync(file);
    build({ baseUrl: BASE, today: TODAY });
  }
});

test('a file whose name disagrees with its date or slug is an error', () => {
  const file = repoPath('content/news/wrong-name.md');
  writeFileSync(file, `---
title: Misnamed
slug: misnamed-for-this-test
type: news
date: 2026-12-03
teaser: The file name carries the date and the slug, so the two can never drift apart.
cover: ${result.index.find((i) => i.cover)?.cover}
coverAlt: A cover borrowed by this test
---
{"blocks":[]}
`, 'utf8');
  try {
    const run = build({ baseUrl: BASE, today: TODAY });
    assert.match(run.errors.join('\n'), /should be named 2026-12-03-misnamed-for-this-test\.md/);
  } finally {
    unlinkSync(file);
    build({ baseUrl: BASE, today: TODAY });
  }
});

test('an empty section renders nothing instead of an empty shell', () => {
  const home = read('index.html');
  const hasLogos = readFileSync(repoPath('data/clients.json'), 'utf8').includes('"logo"');
  if (!hasLogos) assert.ok(!home.includes(COPY.clients), 'the empty logo section rendered a shell');
  assert.ok(home.includes(COPY.updates), 'the sections that do have content are there');
});

/** The newest post, whatever it happens to be: the tests must not name content. */
const newestNews = result.index.filter((i) => i.type === 'news')[0];

test('the homepage lists are generated, and a featured post is still in Most Recent', () => {
  const home = read('index.html');
  const featuredBlock = home.slice(home.indexOf('Featured'), home.indexOf(COPY.updates));
  const featuredSlug = /href="\/news\/([a-z0-9-]+)\//.exec(featuredBlock);
  assert.ok(featuredSlug, 'the featured section lists nothing');
  const recentBlock = home.slice(home.indexOf(COPY.updates));
  assert.ok(recentBlock.includes(`/news/${featuredSlug[1]}/`), 'a featured post disappeared from Most Recent');
});

test('an article never recommends the page the reader is on (L3)', () => {
  const html = read(`news/${newestNews.slug}/index.html`);
  const more = html.slice(html.indexOf('More from the blog'));
  assert.ok(!more.includes(`/news/${newestNews.slug}/`), 'the related list recommends the current page');
  assert.match(more, /href="\/news\/[a-z0-9-]+\//, 'the related list is empty');
});

test('canonical, og:url and the sitemap all use PUBLIC_URL', () => {
  const html = read(`news/${newestNews.slug}/index.html`);
  assert.ok(html.includes(`<link rel="canonical" href="${BASE}/news/${newestNews.slug}/"`));
  assert.ok(html.includes(`property="og:url" content="${BASE}/news/${newestNews.slug}/"`));
  assert.ok(read('sitemap.xml').includes(`${BASE}/news/${newestNews.slug}/`));
  assert.ok(read('robots.txt').includes(`${BASE}/sitemap.xml`));
});

test('every item shares its own cover, not the one it inherited (L8)', () => {
  const articles = pages().filter((f) => f.startsWith('news/') &&
    f !== 'news/index.html' && !f.startsWith('news/page/'));
  for (const rel of articles) {
    const html = read(rel);
    const og = /<meta property="og:image" content="([^"]+)"/.exec(html);
    assert.ok(og, `${rel} has no og:image`);
    const local = og[1].replace(BASE, '').replace(/^\//, '');
    assert.ok(existsSync(path.join(DIST, local)), `${rel}: og:image missing from dist`);
    // The cover named in the page body is the cover shared, not a neighbour's: the
    // shared picture is that cover, or the JPEG copy of it link previews can show.
    assert.ok(html.includes(`src="/${local.replace(/-share\.jpg$/, '.webp')}"`), `${rel}: og:image is not this item's own cover`);
  }
});

test('the generated redirect table is written for review and served from dist', () => {
  assert.ok(existsSync(repoPath('data/redirects.json')));
  const table = JSON.parse(read('redirects.json'));
  assert.ok(Array.isArray(table.redirects));
  for (const r of table.redirects) {
    assert.equal(r.status, 301, 'only 301s');
    assert.ok(r.from.endsWith('/') && r.to.startsWith('/'));
  }
});

test('the 404 page is noindex and not in the sitemap', () => {
  assert.match(read('404.html'), /name="robots" content="noindex/);
  assert.ok(!read('sitemap.xml').includes('404'));
});

test('an item dated ahead is scheduled: it stays out of dist until the day comes', () => {
  const borrowedCover = result.index.find((i) => i.cover)?.cover;
  const file = repoPath('content/news/2027-06-01-scheduled-for-this-test.md');
  writeFileSync(file, `---
title: Scheduled, not published
slug: scheduled-for-this-test
type: news
date: 2027-06-01
teaser: A post dated ahead is scheduled, and this teaser is long enough to satisfy the rule.
cover: ${borrowedCover}
coverAlt: A cover borrowed by this test
---
{"blocks":[]}
`, 'utf8');
  try {
    const run = build({ baseUrl: BASE, today: TODAY });
    assert.deepEqual(run.errors, []);
    assert.ok(!run.files.includes('news/scheduled-for-this-test/index.html'), 'a scheduled item reached dist');
    assert.ok(!read('news/index.html').includes('scheduled-for-this-test'));
    assert.ok(!read('sitemap.xml').includes('scheduled-for-this-test'));

    // And on the day, it is simply published — no second action needed.
    const later = build({ baseUrl: BASE, today: '2027-06-01' });
    assert.ok(later.files.includes('news/scheduled-for-this-test/index.html'), 'it never became published');
  } finally {
    unlinkSync(file);
    build({ baseUrl: BASE, today: TODAY });
  }
});

test('a Turkish item marks its own words as Turkish, and the menus stay English (WCAG 3.1.2)', () => {
  build();
  const html = readFileSync(path.join(DIST, 'news/hololens-2-de-ne-yenilik-var/index.html'), 'utf8');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<article class="article" lang="tr">/);
  const english = readFileSync(path.join(DIST, 'news/hololens2-demo/index.html'), 'utf8');
  assert.doesNotMatch(english, /lang="tr"/);
});

test('no two projects or news posts share one cover: a shared link would show another post\'s picture', () => {
  for (const type of ['projects', 'news']) {
    const seen = new Map();
    for (const i of collect().index.filter((x) => x.type === type && x.cover && !x.cover.startsWith('/brand/'))) {
      assert.ok(!seen.has(i.cover), `${i.slug} and ${seen.get(i.cover)} share ${i.cover}`);
      seen.set(i.cover, i.slug);
    }
  }
});

test('the solutions page follows each solution\'s order, and shows its own photo', () => {
  const html = read('solutions/index.html');
  const shown = [...html.matchAll(/<h2><a href="\/solutions\/([^/]+)\//g)].map((m) => m[1]);
  const expected = result.index.filter((i) => i.type === 'solutions')
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999)).map((i) => i.slug);
  assert.deepEqual(shown, expected);
  for (const s of result.index.filter((i) => i.type === 'solutions' && i.cover)) {
    assert.ok(html.includes(`src="${s.cover}"`), `${s.slug} shows no photo on the solutions page`);
  }
});

test('the home banner carries the live 3D: a place for it, and the script that fetches it, with the photograph still under it', () => {
  const html = read('index.html');
  assert.match(html, /<div class="hero-model" data-model="hero"><\/div>/);
  assert.match(html, /<div class="hero-image"><img /, 'the photograph stays: it is the banner without the 3D');
  const scene = /data-scene="(\/assets\/js\/scene\.[0-9a-f]{8}\.js)"/.exec(html);
  assert.ok(scene, 'the script tag names the 3D bundle');
  assert.ok(existsSync(path.join(DIST, scene[1].slice(1))), 'the 3D bundle is in dist');
});

test('every page ends with the newsletter sign-up, and without a form service it offers the email instead of a dead form', () => {
  for (const rel of ['index.html', 'about-us/index.html', 'news/index.html']) {
    const html = read(rel);
    assert.match(html, /class="wrap footer-newsletter"/, `${rel} has the newsletter sign-up`);
    assert.match(html, /<h2 class="footer-newsletter-head">Join Our Newsletter<\/h2>/);
  }
  const footer = read('index.html');
  assert.ok(!/footer-newsletter-form" method="post"/.test(footer), 'no form that posts nowhere');
  assert.match(footer, /mailto:[^"]+\?subject=Newsletter/);
});

test('with a form service the footer posts to /newsletter/, and that post is accepted as the newsletter form', async () => {
  const { footer } = await import('../templates/shell.js');
  const html = footer({ site: collect().site, index: [], newsletterAction: '/newsletter/' });
  assert.match(html, /<form class="footer-newsletter-form" method="post" action="\/newsletter\/">/);
  for (const name of ['name', 'email', 'consent', 'company_website']) assert.match(html, new RegExp(`name="${name}"`));
  const { validateSubmission } = await import('../src/build/render-form.js');
  const form = collect().forms.forms.find((f) => f.slug === 'newsletter');
  const ok = validateSubmission(form, { name: 'Ada Lovelace', email: 'ada@example.com', consent: 'yes', company_website: '', opened_at: '0' });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.spam, null);
});
