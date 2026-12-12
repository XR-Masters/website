// The structured data the panel edits (12.1): clients, site, navigation. Same
// discipline as an item — validated, locked, never written half-way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { repoPath } from '../src/build/collect.js';
import { readData, saveData, readRedirects, EDITABLE } from '../src/server/api/data.js';

const env = {};
const snapshot = Object.fromEntries(
  ['clients', 'site', 'navigation'].map((n) => [n, readFileSync(repoPath(`data/${n}.json`), 'utf8')])
);
test.after(() => {
  for (const [name, text] of Object.entries(snapshot)) writeFileSync(repoPath(`data/${name}.json`), text, 'utf8');
});

test('only the four known files are editable, and nothing else can be named', () => {
  assert.deepEqual(EDITABLE.sort(), ['clients', 'forms', 'navigation', 'site']);
  for (const bad of ['../package.json', 'redirects', 'image-variants', 'legacy-redirects']) {
    assert.throws(() => readData(bad), (err) => err.status === 404);
  }
});

test('reading gives the data and a revision', () => {
  const loaded = readData('clients');
  assert.equal(loaded.file, 'data/clients.json');
  assert.ok(loaded.rev);
  assert.ok(Array.isArray(loaded.data.clients));
});

test('redirects are readable and never writable from the panel (7.2)', () => {
  const { redirects } = readRedirects();
  assert.ok(redirects.length > 100);
  assert.ok(redirects.every((r) => r.status === 301));
  assert.throws(() => readData('redirects'), (err) => err.status === 404);
});

test('a brand without a name, a logo, or with a logo that is not in the repo, is refused', async () => {
  const loaded = readData('clients');
  for (const broken of [
    { slug: 'x', name: '', logo: '/assets/none.webp' },
    { slug: 'x', name: 'X' },
    { slug: 'NOT A SLUG', name: 'X', logo: loaded.data.clients[0].logo },
    { slug: 'x', name: 'X', logo: '/assets/does-not-exist.webp' }
  ]) {
    await assert.rejects(
      () => saveData('clients', { data: { clients: [broken] }, baseRev: loaded.rev }, { env, rebuild: false }),
      (err) => { assert.equal(err.status, 422); assert.ok(err.extra.errors.length); return true; }
    );
  }
  assert.equal(readData('clients').rev, loaded.rev, 'a refused save must not have written anything');
});

test('a link the allowlist refuses is refused here too', async () => {
  const loaded = readData('site');
  const data = JSON.parse(JSON.stringify(loaded.data));
  data.socials = [{ label: 'Bad', href: 'javascript:alert(1)' }];
  await assert.rejects(
    () => saveData('site', { data, baseRev: loaded.rev }, { env, rebuild: false }),
    (err) => { assert.match(err.extra.errors.join(), /socials\[0\]\.href/); return true; }
  );
});

test('navigation needs at least one item, and a panel it knows', async () => {
  const loaded = readData('navigation');
  await assert.rejects(() => saveData('navigation', { data: { primary: [] }, baseRev: loaded.rev }, { env, rebuild: false }),
    (err) => err.status === 422);
  const data = JSON.parse(JSON.stringify(loaded.data));
  data.primary[0].panel = 'nonsense';
  await assert.rejects(() => saveData('navigation', { data, baseRev: loaded.rev }, { env, rebuild: false }),
    (err) => /unknown panel/.test(err.extra.errors.join()));
});

test('a stale revision is refused with the current content (L12)', async () => {
  const loaded = readData('site');
  await assert.rejects(
    () => saveData('site', { data: loaded.data, baseRev: 'something-else' }, { env, rebuild: false }),
    (err) => {
      assert.equal(err.status, 409);
      assert.ok(err.extra.rev);
      assert.equal(err.extra.current.name, loaded.data.name);
      return true;
    }
  );
});

test('a valid save writes, reports it is not synced, and keeps the file readable', async () => {
  const loaded = readData('clients');
  const data = JSON.parse(JSON.stringify(loaded.data));
  data.clients[0].url = '/projects/castrol-product-visualization/';
  const result = await saveData('clients', { data, baseRev: loaded.rev }, { env, rebuild: false });
  assert.equal(result.saved, true);
  assert.equal(result.synced, false);
  assert.match(result.syncReason, /not configured/);
  assert.equal(readData('clients').data.clients[0].url, '/projects/castrol-product-visualization/');
});
