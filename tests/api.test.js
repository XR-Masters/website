// The content API of 12.9, including the two failures that cost the old site real
// data: a lookup without a type (L5) and a save over someone else's save (L12).
import { renderStatic } from '../src/build/render-item.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { repoPath } from '../src/build/collect.js';
import { DIST } from '../src/build/index.js';
import { listItems, getItem, saveItem, deleteItem, config, ApiError } from '../src/server/api/items.js';
import { sniff, stripJpegMetadata, uploadMedia, MAX_UPLOAD_BYTES } from '../src/server/api/media.js';
import { previewHtml } from '../src/server/api/preview.js';
import { removeLocal, readLocal, writeLocal } from '../src/server/persist.js';

const SLUG = 'api-journey-test-item';
const OTHER = 'api-journey-renamed-item';
const env = {}; // no GitHub configured: every save reports synced:false, truthfully

const draft = (overrides = {}) => ({
  type: 'news',
  slug: SLUG,
  data: {
    title: 'An item written by the API test',
    date: '2026-12-05',
    teaser: 'A teaser long enough to satisfy the rule that teasers are between forty and two hundred characters.',
    draft: true,
    ...overrides
  },
  body: '{"blocks":[{"id":"b1","type":"text","props":{"html":"Hello"}}]}'
});

function cleanup() {
  for (const slug of [SLUG, OTHER]) removeLocal(`content/news/2026-12-05-${slug}.md`);
}

test.after(cleanup);

test('create, read, edit, rename and delete, identified by type and slug throughout', async () => {
  cleanup();
  const created = await saveItem(draft(), { env, rebuild: false });
  assert.equal(created.saved, true);
  assert.equal(created.file, `content/news/2026-12-05-${SLUG}.md`);
  assert.equal(created.url, `/news/${SLUG}/`);
  assert.equal(created.synced, false, 'with no GitHub configured it must say so, not claim success');
  assert.match(created.syncReason, /not configured/);

  const read = getItem('news', SLUG);
  assert.equal(read.item.title, 'An item written by the API test');
  assert.ok(read.rev);

  const edited = await saveItem({
    ...draft({ title: 'Edited by the API test' }),
    baseRev: read.rev
  }, { env, rebuild: false });
  assert.notEqual(edited.rev, read.rev, 'a changed file must get a new revision');

  const renamed = await saveItem({
    ...draft({ title: 'Edited by the API test' }),
    slug: OTHER,
    originalType: 'news',
    originalSlug: SLUG,
    baseRev: edited.rev
  }, { env, rebuild: false });
  assert.equal(renamed.movedFrom, `content/news/2026-12-05-${SLUG}.md`);
  assert.ok(!existsSync(repoPath(renamed.movedFrom)), 'the old file must be gone after a rename');
  assert.ok(existsSync(repoPath(renamed.file)));

  const removed = await deleteItem('news', OTHER, { env, rebuild: false });
  assert.equal(removed.deleted, true);
  assert.ok(!existsSync(repoPath(removed.file)));
});

test('a stale revision is refused with 409 and the current content (L12)', async () => {
  cleanup();
  const first = await saveItem(draft(), { env, rebuild: false });
  await saveItem({ ...draft({ title: 'Someone else saved this' }), baseRev: first.rev }, { env, rebuild: false });

  await assert.rejects(
    () => saveItem({ ...draft({ title: 'My version' }), baseRev: first.rev }, { env, rebuild: false }),
    (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 409);
      assert.ok(err.extra.rev, 'the 409 must carry the current revision');
      assert.equal(err.extra.current.data.title, 'Someone else saved this',
        'the 409 must carry the current content so the author can compare');
      return true;
    }
  );
  await deleteItem('news', SLUG, { env, rebuild: false });
});

test('an item is identified by (type, slug): the same slug under another type is a different item', async () => {
  cleanup();
  await saveItem(draft(), { env, rebuild: false });
  assert.throws(() => getItem('projects', SLUG), (err) => err.status === 404);
  assert.doesNotThrow(() => getItem('news', SLUG));
  await deleteItem('news', SLUG, { env, rebuild: false });
  assert.throws(() => getItem('news', SLUG), (err) => err.status === 404);
});

test('a hostile or unknown identity is refused before anything touches the disk', async () => {
  for (const [type, slug] of [['news', '../../etc/passwd'], ['../build', 'x'], ['nope', 'x'], ['news', 'Upper']]) {
    assert.throws(() => getItem(type, slug), (err) => err.status === 400 || err.status === 404);
    await assert.rejects(() => saveItem({ type, slug, data: {}, body: '{"blocks":[]}' }, { env, rebuild: false }),
      (err) => err.status === 400);
  }
});

test('an invalid item is refused with the field named, and nothing is written', async () => {
  cleanup();
  await assert.rejects(
    () => saveItem({ type: 'news', slug: SLUG, data: { title: '', date: 'nope' }, body: '{"blocks":[]}' }, { env, rebuild: false }),
    (err) => {
      assert.equal(err.status, 422);
      assert.match(err.extra.errors.join(), /\[title\]/);
      assert.match(err.extra.errors.join(), /\[date\]/);
      return true;
    }
  );
  assert.ok(!existsSync(repoPath(`content/news/2026-12-05-${SLUG}.md`)));
});

test('publishing an item with a cover but no alt text is refused', async () => {
  await assert.rejects(
    () => saveItem({
      type: 'news',
      slug: SLUG,
      data: { ...draft().data, draft: false, cover: '/assets/does-not-matter.png' },
      body: '{"blocks":[]}'
    }, { env, rebuild: false }),
    (err) => {
      assert.equal(err.status, 422);
      assert.match(err.extra.errors.join(), /coverAlt/);
      return true;
    }
  );
});

test('the list and the config describe what is really there', async () => {
  cleanup();
  await saveItem(draft(), { env, rebuild: false });
  const items = listItems({ type: 'news', q: 'written by the API test' });
  assert.equal(items.length, 1);
  assert.equal(items[0].slug, SLUG);
  assert.equal(items[0].draft, true);
  assert.equal(listItems({ type: 'news', q: 'nothing matches this string' }).length, 0);
  const cfg = config();
  assert.ok(cfg.types.includes('news'));
  assert.ok(cfg.counts.news > 0);
  await deleteItem('news', SLUG, { env, rebuild: false });
});

test('the preview is rendered by the same function as the published page', () => {
  const { html } = previewHtml({
    type: 'news',
    slug: 'a-preview',
    data: { title: 'Preview title', date: '2026-12-05', teaser: 'x'.repeat(60) },
    body: '{"blocks":[{"id":"b1","type":"text","props":{"html":"Body text"}}]}'
  });
  assert.match(html, /<h1>Preview title<\/h1>/);
  assert.match(html, /Body text/);
  assert.match(html, /<header class="site-header">/, 'the preview wears the real shell');
  assert.ok(!html.includes('/news/a-preview/" >'), 'the preview never lists itself');

  // A preview that links a stylesheet nobody ever wrote is not a preview of
  // anything: it has to name the file the build put in dist.
  const href = /<link rel="stylesheet" href="([^"]+)"/.exec(html)[1];
  assert.ok(existsSync(path.join(DIST, href.replace(/^\//, ''))), `${href} is not in dist`);
});

test('an upload is judged by its bytes, not by what the client calls it', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  assert.deepEqual(sniff(png), { ext: '.png', mime: 'image/png' });
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')), null);
  assert.equal(sniff(Buffer.from('MZ')), null, 'an executable is not an image');
  assert.equal(sniff(Buffer.from('')), null);

  // A PHP file wearing a .png name is still not an image.
  await assert.rejects(
    () => uploadMedia({ name: 'innocent.png', data: Buffer.from('<?php system($_GET[0]); ?>').toString('base64') }),
    (err) => err.status === 415
  );
  await assert.rejects(() => uploadMedia({ data: '' }), (err) => err.status === 400);
  await assert.rejects(
    () => uploadMedia({ name: 'big.png', data: Buffer.alloc(MAX_UPLOAD_BYTES + 1024).toString('base64') }),
    (err) => err.status === 413 || err.status === 415
  );

  // An upload is served at once: the site is served from dist/, not the repo.
  const up = await uploadMedia({ name: 'served-now.png', data: png.toString('base64') }, { env: {} });
  try {
    assert.ok(existsSync(path.join(DIST, up.path.slice(1))), `${up.path} is not in dist`);
  } finally {
    removeLocal(up.path.slice(1));
    removeLocal(path.relative(repoPath(''), path.join(DIST, up.path.slice(1))));
  }
});

test('EXIF is stripped from a JPEG, and the image still starts and ends as a JPEG', () => {
  const exif = Buffer.concat([
    Buffer.from([0xff, 0xd8]),                                  // SOI
    Buffer.from([0xff, 0xe1, 0x00, 0x10]), Buffer.from('Exif\0\0GPSHERE'), // APP1
    Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x00, 0x00]),          // a real segment
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0x02, 0x03])     // image data
  ]);
  const clean = stripJpegMetadata(exif);
  assert.ok(!clean.includes(Buffer.from('GPSHERE')), 'EXIF must not survive');
  assert.equal(clean[0], 0xff);
  assert.equal(clean[1], 0xd8);
  assert.ok(clean.includes(Buffer.from([0xff, 0xda])), 'the image data must survive');
});

test('the list hands the panel a 400 px thumbnail when one exists, never a file that does not', () => {
  const items = listItems({ type: 'news' });
  const small = items.filter((i) => i.thumb?.endsWith('-400.webp'));
  assert.ok(small.length > 0, 'no item got its 400 px variant');
  for (const i of items.filter((x) => x.thumb)) {
    assert.ok(existsSync(repoPath(i.thumb.slice(1))) || existsSync(repoPath(`public${i.thumb}`)), `${i.slug}: ${i.thumb} does not exist`);
  }
  // No cover, no thumbnail: the panel draws the default, the API does not pretend.
  for (const i of items.filter((x) => !x.cover)) assert.equal(i.thumb, null);
});

test('a new solution goes to the top, the others slide down, and slide back up when it is deleted', async () => {
  const before = listItems({ type: 'solutions' });
  const files = Object.fromEntries(before.map((i) => [i.slug, getItem('solutions', i.slug)]));
  const originals = Object.values(files).map((f) => [f.file, readLocal(f.file)]);
  const slug = 'api-new-solution-on-top';
  try {
    // As it happened live: Save and an edit a moment later, the edit with no order.
    const data = { title: 'A new solution', summary: 'A summary.', date: '2026-12-05', draft: true };
    await Promise.all([
      saveItem({ type: 'solutions', slug, data: { ...data, order: 99 }, body: '{"blocks":[]}' }, { env, rebuild: false }),
      saveItem({ type: 'solutions', slug, data: { ...data, order: null }, body: '{"blocks":[]}', originalSlug: slug }, { env, rebuild: false })
    ]);
    const after = Object.fromEntries(listItems({ type: 'solutions' }).map((i) => [i.slug, i.order]));
    assert.equal(after[slug], 1);
    for (const i of before) assert.equal(after[i.slug], i.order + 1, i.slug);
    // Editing it again moves nothing.
    const again = getItem('solutions', slug);
    await saveItem({ type: 'solutions', slug, data: again.item, body: again.body, originalSlug: slug, baseRev: again.rev }, { env, rebuild: false });
    assert.equal(getItem('solutions', before[0].slug).item.order, before[0].order + 1);
    // Deleting it lets every other one slide back up.
    await deleteItem('solutions', slug, { env, rebuild: false });
    const back = Object.fromEntries(listItems({ type: 'solutions' }).map((i) => [i.slug, i.order]));
    for (const i of before) assert.equal(back[i.slug], i.order, i.slug);
  } finally {
    removeLocal(`content/solutions/2026-12-05-${slug}.md`);
    for (const [file, text] of originals) writeLocal(file, text);
  }
});

test('a page is saved as plain HTML and rendered as it is; other types may not hold plain HTML', async () => {
  const slug = 'api-html-page';
  const rel = `content/pages/${slug}.md`;
  const html = '<section class="intro">\n  <h2>Hello</h2>\n  <p>Edited as <strong>code</strong>.</p>\n</section>';
  try {
    const saved = await saveItem({ type: 'page', slug, data: { title: 'An HTML page', date: '2026-12-05', draft: true }, body: html }, { env, rebuild: false });
    assert.ok(readLocal(saved.file).endsWith(html + '\n') || readLocal(saved.file).endsWith(html), 'the file holds the HTML itself');
    assert.equal(getItem('page', slug).html, html);
    await assert.rejects(saveItem(draft({}), { env, rebuild: false }).then(() => saveItem({ ...draft(), body: '<p>raw</p>', originalSlug: SLUG }, { env, rebuild: false })),
      (err) => err instanceof ApiError && err.extra.errors.some((e) => /plain HTML is for pages only/.test(e)));
  } finally {
    removeLocal(rel);
    for (const f of [rel, `content/pages/2026-12-05-${slug}.md`]) removeLocal(f);
    cleanup();
  }
});

test('a page kept as its whole HTML file is served as it is, with the current stylesheet, script and address', () => {
  const doc = '<!doctype html>\n<html><head><link rel="canonical" href="https://old.example/x/" /><link rel="stylesheet" href="/assets/css/site.00000000.css" /></head>'
    + '<body><a href="https://old.example/about-us/">About</a><script src="/assets/js/reveal.11111111.js" defer></script></body></html>\n';
  const shell = { cssHref: '/assets/css/site.abcdef12.css', jsHref: '/assets/js/reveal.12345678.js' };
  const { html } = renderStatic({ type: 'page', slug: 'x', blocks: [{ id: 'html', type: 'html', props: { html: doc } }] }, { baseUrl: 'https://new.example', shell });
  assert.equal(html, doc.trimEnd().replaceAll('https://old.example', 'https://new.example')
    .replace('site.00000000.css', 'site.abcdef12.css').replace('reveal.11111111.js', 'reveal.12345678.js'));
});

test('a shared link shows the JPEG copy of a WebP cover, since link previews show no WebP', async () => {
  const { shareable } = await import('../templates/shell.js');
  const cover = '/assets/2022/06/nft-summit-istanbul-2022-0-03d138d7.webp';
  assert.equal(shareable(cover), cover.replace('.webp', '-share.jpg'));
  assert.equal(shareable('/brand/default-cover.webp'), '/brand/default-cover-share.jpg');
  assert.equal(shareable('/assets/2024/01/our-solutions-2-2-0-1a0d2402.png'), '/assets/2024/01/our-solutions-2-2-0-1a0d2402.png');
  assert.equal(shareable('/assets/none/missing.webp'), '/assets/none/missing.webp');
});

test('the shared picture states its size, read from the file, so WhatsApp shows it large', async () => {
  const { imageSize } = await import('../templates/shell.js');
  assert.deepEqual(imageSize('/assets/2022/06/nft-summit-istanbul-2022-0-03d138d7-share.jpg'), [729, 291]);
  assert.deepEqual(imageSize('/assets/2024/01/our-solutions-2-2-0-1a0d2402.png'), [1926, 1080]);
  assert.equal(imageSize('/assets/none/missing.jpg'), null);
});
