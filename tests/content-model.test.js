import test from 'node:test';
import assert from 'node:assert/strict';
import { shortenSlug } from '../src/migrate/run.js';
import { parseFrontmatter, stringifyFrontmatter, isDateString, BOM } from '../src/lib/frontmatter.js';
import { itemUrl, listingUrl, parseUrl, outputPath, absolute, isValidSlug, redirectFor, assertNoChains, normaliseLegacy } from '../src/lib/urls.js';
import { validateItem, validateIndex } from '../src/lib/validate.js';
import { getType, TYPES } from '../src/lib/types.js';

const GOOD = `---
title: A title
slug: a-title
type: news
date: 2026-11-29
teaser: A teaser that is comfortably longer than forty characters, as the rules require.
cover: /assets/2026/12/x.png
coverAlt: Something that is not the title
tags: [one, two]
draft: false
---
{"blocks":[{"id":"b1","type":"text","props":{"html":"hi"}}]}`;

test('frontmatter parses flat scalars, lists and booleans', () => {
  const { data, body } = parseFrontmatter(GOOD, 'x.md');
  assert.equal(data.title, 'A title');
  assert.deepEqual(data.tags, ['one', 'two']);
  assert.equal(data.draft, false);
  assert.ok(body.startsWith('{"blocks"'));
});

test('a BOM is a parse error, not a surprise mid-document', () => {
  assert.throws(() => parseFrontmatter(BOM + GOOD, 'x.md'), /BOM/);
});

test('nested frontmatter is refused instead of reinterpreted', () => {
  const nested = '---\ntitle: x\nmeta: {a: 1}\n---\n';
  assert.throws(() => parseFrontmatter(nested, 'x.md'), /nested/);
  const indented = '---\ntitle: x\n  sub: 1\n---\n';
  assert.throws(() => parseFrontmatter(indented, 'x.md'), /flat/);
});

test('a duplicate key is an error, so a value can never be silently shadowed', () => {
  assert.throws(() => parseFrontmatter('---\ntitle: a\ntitle: b\n---\n', 'x.md'), /duplicate key/);
});

test('missing delimiters are named, not guessed', () => {
  assert.throws(() => parseFrontmatter('title: a\n', 'x.md'), /opening ---/);
  assert.throws(() => parseFrontmatter('---\ntitle: a\n', 'x.md'), /closing ---/);
});

test('frontmatter round-trips', () => {
  const { data, body } = parseFrontmatter(GOOD, 'x.md');
  const again = parseFrontmatter(stringifyFrontmatter(data, body), 'x.md');
  assert.deepEqual(again.data, data);
  assert.equal(again.body, body);
});

test('only real calendar dates pass', () => {
  assert.ok(isDateString('2026-02-28'));
  assert.equal(isDateString('2026-02-30'), false);
  assert.equal(isDateString('2026-2-8'), false);
  assert.equal(isDateString('yesterday'), false);
});

test('slug shape is enforced', () => {
  assert.ok(isValidSlug('ar-wayfinding-teos'));
  assert.equal(isValidSlug('AR-Wayfinding'), false);
  assert.equal(isValidSlug('double--hyphen'), false);
  assert.equal(isValidSlug('-leading'), false);
  assert.equal(isValidSlug('trailing-'), false);
  assert.equal(isValidSlug('a'.repeat(97)), false);
});

test('type and slug map to a URL and back', () => {
  assert.equal(itemUrl('news', 'x-y'), '/news/x-y/');
  assert.equal(itemUrl('projects', 'x-y'), '/projects/x-y/');
  assert.equal(itemUrl('solutions', 'x-y'), '/solutions/x-y/');
  assert.equal(itemUrl('page', 'about-us'), '/about-us/');
  assert.deepEqual(parseUrl('/news/x-y/'), { type: 'news', slug: 'x-y' });
  assert.deepEqual(parseUrl('/about-us/'), { type: 'page', slug: 'about-us' });
  assert.equal(parseUrl('/news/x-y'), null);
  assert.equal(listingUrl('news'), '/news/');
  assert.throws(() => listingUrl('page'), /no listing/);
});

test('a URL becomes exactly one output file', () => {
  assert.equal(outputPath('/'), 'index.html');
  assert.equal(outputPath('/news/'), 'news/index.html');
  assert.equal(outputPath('/news/x/'), 'news/x/index.html');
  assert.equal(outputPath('/sitemap.xml'), 'sitemap.xml');
});

test('absolute URLs are only ever built from the base we were given', () => {
  assert.equal(absolute('https://www.xr-masters.com/', '/news/'), 'https://www.xr-masters.com/news/');
  assert.equal(absolute('http://localhost:4000', '/news/'), 'http://localhost:4000/news/');
});

test('legacy addresses become one 301, and chains are a build error', () => {
  assert.deepEqual(redirectFor('/old-post/', 'news', 'old-post'), { from: '/old-post/', to: '/news/old-post/', status: 301 });
  assert.equal(redirectFor('/news/x/', 'news', 'x'), null);
  assert.equal(normaliseLegacy('https://www.xr-masters.com/Xperiences/Thing'), '/xperiences/thing/');
  assert.throws(() => assertNoChains([
    { from: '/a/', to: '/b/' },
    { from: '/b/', to: '/c/' }
  ]), /chain/);
  assert.throws(() => assertNoChains([{ from: '/a/', to: '/a/' }]), /loops/);
  assert.throws(() => assertNoChains([{ from: '/a/', to: '/b/' }, { from: '/a/', to: '/c/' }]), /share a source/);
  assert.ok(assertNoChains([{ from: '/a/', to: '/x/' }, { from: '/b/', to: '/x/' }]));
});

test('every content type names itself once, and the registry is the only namer', () => {
  for (const [key, type] of Object.entries(TYPES)) {
    assert.equal(type.key, key);
    assert.ok(type.singular && type.plural && type.contentDir && type.urlBase);
  }
  assert.throws(() => getType('xperiences'), /Unknown content type/);
});

function validate(overrides = {}, body = '{"blocks":[]}') {
  const { data } = parseFrontmatter(GOOD, 'x.md');
  return validateItem({ data: { ...data, ...overrides }, body }, {
    where: 'content/news/x.md',
    exists: () => true,
    sizeOf: () => 1000,
    today: '2026-12-12'
  });
}

test('a validation failure names the file and the field', () => {
  const { errors } = validate({ title: '' });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^content\/news\/x\.md \[title\]:/);
});

test('a teaser outside 40-200 characters fails', () => {
  assert.match(validate({ teaser: 'too short' }).errors[0], /\[teaser\]/);
  assert.equal(validate({ teaser: 'x'.repeat(201) }).errors.length, 1);
});

test('alt text that repeats the title fails', () => {
  assert.match(validate({ coverAlt: 'A title' }).errors[0], /\[coverAlt\]/);
});

test('a missing cover file fails with the path', () => {
  const { data } = parseFrontmatter(GOOD, 'x.md');
  const { errors } = validateItem({ data, body: '{"blocks":[]}' }, {
    where: 'x.md', exists: () => false, sizeOf: () => 0, today: '2026-12-12'
  });
  assert.match(errors.join(), /file not found: \/assets\/2026\/12\/x\.png/);
});

test('an oversized cover is reported, and does not stop the build', () => {
  // The migrated library is still WordPress's JPEGs; re-encoding needs a tool
  // nobody has approved yet, so this is a warning the report carries.
  const { data } = parseFrontmatter(GOOD, 'x.md');
  const { errors, warnings } = validateItem({ data, body: '{"blocks":[]}' }, {
    where: 'x.md', exists: () => true, sizeOf: () => 400 * 1024, today: '2026-12-12'
  });
  assert.deepEqual(errors, []);
  assert.match(warnings.join(), /\[cover\].*300 KB/);
});

test('markup in a plain-text field fails', () => {
  assert.match(validate({ teaser: `A teaser long enough to pass the length rule, with <b>markup</b> in it.` }).errors[0], /\[teaser\]/);
});

test('an unknown section value fails', () => {
  assert.match(validate({ sections: ['front-page'] }).errors[0], /\[sections\]/);
});

test('a solution without order or summary fails', () => {
  const { errors } = validateItem({
    data: { title: 'S', slug: 's', type: 'solutions', date: '2026-01-01', teaser: 'x'.repeat(50), cover: '/a.png', coverAlt: 'alt' },
    body: '{"blocks":[]}'
  }, { where: 's.md', exists: () => true, sizeOf: () => 10, today: '2026-12-12' });
  assert.match(errors.join(), /\[summary\]/);
  assert.match(errors.join(), /\[order\]/);
});

test('slugs are unique within a type, and a cross-type collision is reported', () => {
  const index = [
    { type: 'news', slug: 'x', file: 'a.md', date: '2026-01-01', title: 'A' },
    { type: 'news', slug: 'x', file: 'b.md', date: '2026-01-02', title: 'B' },
    { type: 'projects', slug: 'x', file: 'c.md', date: '2026-01-03', title: 'C' }
  ];
  const { errors, warnings } = validateIndex(index);
  assert.match(errors.join(), /duplicate news slug "x"/);
  assert.match(warnings.join(), /exists as news and projects/);
});

test('two solutions cannot share an order, and relatedSolutions must resolve', () => {
  const { errors } = validateIndex([
    { type: 'solutions', slug: 'a', order: 1, file: 'a.md', date: '2026-01-01', title: 'A' },
    { type: 'solutions', slug: 'b', order: 1, file: 'b.md', date: '2026-01-01', title: 'B' },
    { type: 'projects', slug: 'p', file: 'p.md', date: '2026-01-01', title: 'P', relatedSolutions: ['nope'] }
  ]);
  assert.match(errors.join(), /share order 1/);
  assert.match(errors.join(), /no solution "nope"/);
});

test('an over-long WordPress slug is cut to a whole word, not thrown away', () => {
  // A real article was parked for having a 106-character address. The cut has to
  // fit the rule, end on a word, and be the same every time the migration runs.
  const long = 'xr-masterss-ceo-is-one-of-the-26-turkish-geniuses-of-silicon-valley-according-to-platin-magazine-of-turkey';
  const short = shortenSlug(long);
  assert.ok(isValidSlug(short), `${short} is still not a valid slug`);
  assert.ok(long.startsWith(short), 'the short slug must be a prefix of the original');
  assert.doesNotMatch(short, /-$/, 'it must not end on a hyphen');
  assert.equal(shortenSlug(short), short, 'a slug that already fits is left alone');
  assert.equal(shortenSlug(long), short, 'the cut must be deterministic');
});

test('an item may say it is Turkish, and only a language the site knows', () => {
  assert.deepEqual(validate({ lang: 'tr' }).errors, []);
  assert.deepEqual(validate({ lang: 'tr' }).warnings.filter((w) => /\[lang\]/.test(w)), []);
  assert.match(validate({ lang: 'de' }).errors.join(), /\[lang\]: must be one of en, tr/);
});
