// The media library of 12.6: what is there, what uses it, and the refusal to
// delete a file something still points at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, existsSync, rmSync } from 'node:fs';
import { repoPath } from '../src/build/collect.js';
import { listMedia, deleteMedia } from '../src/server/api/media.js';

const items = listMedia();

test('the library lists real files with their size and dimensions', () => {
  assert.ok(items.length > 100, `only ${items.length} assets found`);
  for (const item of items.slice(0, 20)) {
    assert.match(item.path, /^\/assets\//);
    assert.ok(item.bytes > 0, `${item.path} has no bytes`);
    assert.ok(existsSync(repoPath(item.path.replace(/^\//, ''))), `${item.path} is not on disk`);
  }
});

test('the 400 and 800 px variants are not listed as separate files', () => {
  assert.equal(items.filter((i) => /-(400|800)\.webp$/.test(i.path)).length, 0,
    'a variant is showing up as its own library entry');
});

test('every cover in use reports the item that uses it', () => {
  const used = items.filter((i) => i.uses > 0);
  assert.ok(used.length > 50, `only ${used.length} assets are reported as used`);
  for (const item of used.slice(0, 10)) {
    for (const where of item.usedOn) {
      assert.match(where, /^(content|data)\//);
      assert.ok(existsSync(repoPath(where)), `${where} does not exist`);
    }
  }
});

test('search and the unused filter narrow the list', () => {
  const all = listMedia();
  const some = listMedia({ q: '2026' });
  assert.ok(some.length < all.length && some.length > 0);
  assert.ok(some.every((i) => i.path.includes('2026')));
  assert.ok(listMedia({ unused: true }).every((i) => i.uses === 0));
});

test('deleting a file something still uses is refused, and says what uses it', async () => {
  const used = items.find((i) => i.uses > 0);
  await assert.rejects(() => deleteMedia(used.path, { env: {} }), (err) => {
    assert.equal(err.status, 409);
    assert.ok(err.extra.usedOn.length > 0, 'the refusal must name what uses it');
    return true;
  });
  assert.ok(existsSync(repoPath(used.path.replace(/^\//, ''))), 'the file was deleted anyway');
});

test('a path that is not an asset path is refused before touching the disk', async () => {
  for (const bad of ['/etc/passwd', '/assets/../package.json', 'assets/x.webp', '/assets/x;rm.webp']) {
    await assert.rejects(() => deleteMedia(bad, { env: {} }), (err) => err.status === 400 || err.status === 404);
  }
});

test('a file nothing uses can be deleted, together with its variants', async () => {
  const rel = 'assets/2026/12/media-library-test.webp';
  const variant = 'assets/2026/12/media-library-test-400.webp';
  const png = Buffer.from('UklGRiIAAABXRUJQVlA4ICwAAAAwAQCdASoBAAEAAQAcJaQAA3AA/v3AgAA=', 'base64');
  writeFileSync(repoPath(rel), png);
  writeFileSync(repoPath(variant), png);
  try {
    const fresh = listMedia().find((i) => i.path === `/${rel}`);
    assert.ok(fresh, 'the new file is not in the library');
    assert.equal(fresh.uses, 0);

    const result = await deleteMedia(`/${rel}`, { env: {} });
    assert.deepEqual(result.deleted.sort(), [rel, variant].sort());
    assert.ok(!existsSync(repoPath(rel)));
    assert.ok(!existsSync(repoPath(variant)), 'the variant was left behind');
    assert.equal(result.synced, false, 'with no GitHub configured it must say so');
  } finally {
    for (const f of [rel, variant]) if (existsSync(repoPath(f))) rmSync(repoPath(f));
  }
});
