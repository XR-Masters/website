// "It compiles" is not "it works" (L14). These ask the running server for real
// addresses and read the status line it answers with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { build } from '../src/build/index.js';
import { createSiteServer } from '../src/server/server.js';

const built = build({ baseUrl: 'http://localhost:4100', today: '2026-12-12' });
assert.deepEqual(built.errors, []);

const server = createSiteServer();
server.listen(0);
await once(server, 'listening');
const base = `http://localhost:${server.address().port}`;

const get = (url) => fetch(base + url, { redirect: 'manual' });

test.after(() => server.close());

test('the homepage is served as HTML', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /<h1>/);
});

const first = (type) => built.index.find((i) => i.type === type)?.url;

test('every page type answers 200', async () => {
  for (const url of ['/news/', '/projects/', '/solutions/',
    first('news'), first('projects'), first('solutions'), first('page'),
    '/sitemap.xml', '/robots.txt', '/feed.xml', '/favicon-32.png', '/favicon-180.png'].filter(Boolean)) {
    const res = await get(url);
    assert.equal(res.status, 200, `${url} answered ${res.status}`);
  }
});

test('an unknown address answers 404 with the 404 page, not 200', async () => {
  const res = await get('/nothing-here/');
  assert.equal(res.status, 404);
  assert.match(await res.text(), /That page is not here/);
});

test('every legacy address in the table redirects once, to something that exists', async () => {
  for (const r of built.redirects) {
    const res = await get(r.from);
    assert.equal(res.status, 301, `${r.from} answered ${res.status}`);
    assert.equal(res.headers.get('location'), r.to);
    const target = await get(r.to);
    assert.equal(target.status, 200, `${r.from} redirects to ${r.to}, which answered ${target.status}`);
  }
});

test('a missing trailing slash is one redirect, not a 404', async () => {
  const res = await get('/news');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/news/');
});

test('sign-in sends GitHub back to PUBLIC_URL, not to the container it runs in', async () => {
  // Behind a proxy the Host header is localhost:8080, and a callback there is a
  // dead end no visitor can follow.
  const saved = { ...process.env };
  Object.assign(process.env, {
    PUBLIC_URL: 'https://panel.example.com',
    GITHUB_CLIENT_ID: 'Iv1test',
    ALLOWED_GITHUB_IDS: '1'
  });
  try {
    const res = await get('/auth/login');
    assert.equal(res.status, 302);
    const to = new URL(res.headers.get('location'));
    assert.equal(to.searchParams.get('redirect_uri'), 'https://panel.example.com/auth/callback');
    assert.match(res.headers.get('set-cookie'), /Path=\//, 'the state cookie must reach the callback wherever it is');

    // An App registered against the old /api/callback keeps working, and a path
    // nobody registered can never be sent to GitHub.
    process.env.OAUTH_CALLBACK_PATH = '/api/callback';
    const legacy = new URL((await get('/auth/login')).headers.get('location'));
    assert.equal(legacy.searchParams.get('redirect_uri'), 'https://panel.example.com/api/callback');

    process.env.OAUTH_CALLBACK_PATH = '/evil';
    const refused = new URL((await get('/auth/login')).headers.get('location'));
    assert.equal(refused.searchParams.get('redirect_uri'), 'https://panel.example.com/auth/callback');
  } finally {
    process.env = saved;
  }
});

test('both callback paths are answered, so changing the App setting locks nobody out', async () => {
  for (const path of ['/auth/callback', '/api/callback']) {
    const res = await get(`${path}?state=nope`);
    // No matching state cookie, so it is refused - but as a callback, not as a
    // 401 from the API or a 404.
    assert.equal(res.status, 400, `${path} answered ${res.status}`);
    assert.match(await res.text(), /state did not match/);
  }
});

test('a path cannot climb out of dist', async () => {
  const res = await fetch(`${base}/../package.json`, { redirect: 'manual' });
  assert.notEqual(res.status, 200);
});

test('hashed assets are cached hard, HTML is not cached at all', async () => {
  const css = built.files.find((f) => f.endsWith('.css'));
  const asset = await get(`/${css}`);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  const html = await get('/');
  assert.match(html.headers.get('cache-control'), /max-age=0/);
});

test('only a form address accepts a POST, and other methods are refused outright', async () => {
  // POST is how the three forms work (R2); everywhere else it is not an address
  // that takes one.
  const toAPage = await fetch(`${base}/`, { method: 'POST' });
  assert.equal(toAPage.status, 404);
  assert.match(await toAPage.text(), /Unknown form/);

  const toAForm = await fetch(`${base}/newsletter/`, { method: 'POST', body: 'name=&email=' });
  assert.ok([422, 429, 502].includes(toAForm.status), `a form answered ${toAForm.status}`);

  for (const method of ['PUT', 'DELETE', 'PATCH']) {
    const res = await fetch(`${base}/`, { method });
    assert.equal(res.status, 405, `${method} answered ${res.status}`);
  }
});
