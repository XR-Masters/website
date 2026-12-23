// The panel over HTTP: what it refuses without a session, what it serves with one,
// and the rules its own code has to keep (R15, Part 16).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { repoPath, ROOT } from '../src/build/collect.js';
import { createSiteServer } from '../src/server/server.js';
import { createSession, cookieHeader } from '../src/server/sessions.js';

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret-that-is-long-enough-123456';
process.env.ALLOWED_GITHUB_IDS = '4242';

const server = createSiteServer({ redirects: new Map() });
server.listen(0);
await once(server, 'listening');
const base = `http://localhost:${server.address().port}`;
test.after(() => server.close());

const signedIn = () => ({ cookie: cookieHeader(createSession({ id: 4242, login: 'ege' }), { secure: false }).split(';')[0] });
const strangerCookie = () => ({ cookie: cookieHeader(createSession({ id: 9999, login: 'stranger' }), { secure: false }).split(';')[0] });

test('every API route is closed without a session', async () => {
  for (const [method, url] of [
    ['GET', '/api/items'], ['GET', '/api/config'], ['GET', '/api/me'],
    ['GET', '/api/items/news/anything'], ['POST', '/api/items'],
    ['POST', '/api/preview'], ['POST', '/api/media'], ['DELETE', '/api/items/news/anything']
  ]) {
    const res = await fetch(base + url, { method });
    assert.equal(res.status, 401, `${method} ${url} answered ${res.status}`);
  }
});

test('a session for an id that is not on the allowlist is no session at all', async () => {
  const res = await fetch(`${base}/api/items`, { headers: strangerCookie() });
  assert.equal(res.status, 401);
});

test('/admin shows the sign-in page to a stranger and never the editor', async () => {
  const res = await fetch(`${base}/admin/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Sign in with GitHub/);
  assert.ok(!html.includes('panel.js'), 'the editor must not be served to someone signed out');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  // Framed by another site, the panel could be clicked through (clickjacking).
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('a public page cannot be framed by another site and asks for https', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(res.headers.get('strict-transport-security'), /max-age=\d+/);
});

test('the sign-in page can load its own stylesheet', async () => {
  // Without this the gate answered every /admin/* request with the sign-in HTML,
  // including its own stylesheet, and the panel appeared unstyled.
  const css = await fetch(`${base}/admin/panel.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const text = await css.text();
  assert.match(text, /\.btn|\.dialog/, 'that is not the stylesheet');
  assert.doesNotMatch(text, /<!doctype html>/i, 'the stylesheet request was answered with HTML');

  const tokens = await fetch(`${base}/admin/tokens.css`);
  assert.equal(tokens.status, 200);
  assert.match(tokens.headers.get('content-type'), /text\/css/);

  // The editor itself is still shut to someone signed out.
  for (const guarded of ['/admin/panel.js', '/admin/views.js', '/admin/lib/richtext.js']) {
    const res = await fetch(base + guarded);
    assert.match(res.headers.get('content-type'), /text\/html/, `${guarded} is served to a stranger`);
  }
});

test('a signed-in editor gets the panel, its assets and the shared sanitizer', async () => {
  const headers = signedIn();
  const page = await fetch(`${base}/admin/`, { headers });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /panel\.js/);

  for (const asset of ['/admin/panel.css', '/admin/panel.js', '/admin/views.js', '/admin/lib/richtext.js', '/admin/lib/sanitize.js']) {
    const res = await fetch(base + asset, { headers });
    assert.equal(res.status, 200, `${asset} answered ${res.status}`);
  }
  const shared = await (await fetch(`${base}/admin/lib/richtext.js`, { headers })).text();
  assert.equal(shared, readFileSync(repoPath('src/lib/richtext.js'), 'utf8'),
    'the panel must run the very same allowlist file as the build');
});

test('the panel cannot be used to read the rest of the repository', async () => {
  const headers = signedIn();
  for (const attempt of ['/admin/../package.json', '/admin/lib/../../package.json', '/admin/lib/types.js']) {
    const res = await fetch(base + attempt, { headers, redirect: 'manual' });
    const body = await res.text();
    assert.ok(!body.includes('"dependencies"'), `${attempt} leaked package.json`);
    assert.ok(!body.includes('export const TYPES'), `${attempt} leaked a module it should not serve`);
  }
});

test('a signed-in editor can list, preview and be told no by the validator', async () => {
  const headers = { ...signedIn(), 'content-type': 'application/json' };
  const list = await fetch(`${base}/api/items?type=news`, { headers });
  assert.equal(list.status, 200);
  assert.ok(Array.isArray((await list.json()).items));

  const preview = await fetch(`${base}/api/preview`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      type: 'news', slug: 'panel-test-preview',
      data: { title: 'From the panel', date: '2026-12-05', teaser: 'x'.repeat(60) },
      body: '{"blocks":[{"id":"b1","type":"text","props":{"html":"Hello from the preview"}}]}'
    })
  });
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /Hello from the preview/);

  const bad = await fetch(`${base}/api/items`, {
    method: 'POST', headers,
    body: JSON.stringify({ type: 'news', slug: 'panel-test-invalid', data: { title: '' }, body: '{"blocks":[]}' })
  });
  assert.equal(bad.status, 422);
  assert.match(JSON.stringify(await bad.json()), /\[title\]/);
});

test('an upload that is not an image is refused over HTTP too', async () => {
  const res = await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { ...signedIn(), 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'evil.png', data: Buffer.from('<?php echo 1; ?>').toString('base64') })
  });
  assert.equal(res.status, 415);
});

test('an unknown API route answers 404, not 500', async () => {
  const res = await fetch(`${base}/api/nope`, { headers: signedIn() });
  assert.equal(res.status, 404);
});

test('the panel code uses no browser popups and no inline handlers (R15, R1)', () => {
  const dir = repoPath('panel');
  const files = readdirSync(dir).filter((f) => /\.(js|html)$/.test(f));
  assert.ok(files.length >= 3);
  for (const name of files) {
    const text = readFileSync(path.join(dir, name), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(text, /(^|[^.\w])(window\.)?(alert|confirm|prompt)\s*\(/, `panel/${name} uses a browser popup`);
    if (name.endsWith('.html')) {
      assert.doesNotMatch(text, /\son[a-z]+\s*=\s*"/, `panel/${name} has an inline handler`);
    }
  }
  void ROOT;
});

test('the panel markup keeps the accessibility basics', () => {
  const html = readFileSync(repoPath('panel/index.html'), 'utf8');
  assert.match(html, /<html lang="en">/);
  assert.equal((html.match(/<h1\b/g) || []).length, 0, 'the h1 belongs to the screen, not the shell');
  assert.match(html, /class="skip-link"/);
  assert.match(html, /aria-live="polite"/);
  for (const landmark of ['header', 'main']) {
    assert.equal((html.match(new RegExp(`<${landmark}\\b`, 'g')) || []).length, 1);
  }
  for (const nav of html.match(/<nav\b[^>]*>/g) || []) assert.match(nav, /aria-label=/);
});

test('the panel modules parse, so the editor cannot ship as a blank screen', () => {
  // A syntax error in a browser module fails silently: the page loads and nothing
  // works. This is the cheapest check that catches it.
  for (const name of readdirSync(repoPath('panel')).filter((f) => f.endsWith('.js'))) {
    const result = spawnSync(process.execPath, ['--check', repoPath(`panel/${name}`)], { encoding: 'utf8' });
    assert.equal(result.status, 0, `panel/${name} does not parse:\n${result.stderr}`);
  }
});

test('the panel imports only modules it is allowed to reach', () => {
  const allowed = /^\/admin\/(panel|views)\.js$|^\/admin\/lib\/(sanitize|richtext)\.js$/;
  for (const name of readdirSync(repoPath('panel')).filter((f) => f.endsWith('.js'))) {
    const text = readFileSync(repoPath(`panel/${name}`), 'utf8');
    for (const m of text.matchAll(/from\s+'([^']+)'|import\('([^']+)'\)/g)) {
      const spec = m[1] || m[2];
      assert.match(spec, allowed, `panel/${name} imports ${spec}, which the server does not serve`);
    }
  }
});

test('every panel file the shell asks for exists', () => {
  const html = readFileSync(repoPath('panel/index.html'), 'utf8');
  // Three things under /admin/ are served from outside panel/: the shared
  // sanitizer, the token file and the brand mark.
  const elsewhere = {
    'tokens.css': 'templates/tokens.css',
    'lib/sanitize.js': 'src/lib/sanitize.js',
    'lib/richtext.js': 'src/lib/richtext.js',
    'brand/xr-masters-mark.webp': 'public/brand/xr-masters-mark.webp'
  };
  for (const m of html.matchAll(/(?:href|src)="\/admin\/([^"]+)"/g)) {
    const where = elsewhere[m[1]] || `panel/${m[1]}`;
    assert.ok(existsSync(repoPath(where)), `${where} is referenced but missing`);
  }
});

test('the sign-in page is branded and can load what it needs', async () => {
  const page = await (await fetch(`${base}/admin/`)).text();
  assert.match(page, /signin-mark/, 'the sign-in page carries no logo');
  assert.match(page, /favicon-32\.png/, 'the sign-in page has no icon');

  const mark = await fetch(`${base}/admin/brand/xr-masters-mark.webp`);
  assert.equal(mark.status, 200, 'the logo is not served to someone signed out');
  assert.match(mark.headers.get('content-type'), /image\/webp/);
});

test('every page asks for an icon that exists (the browser bar)', () => {
  const html = readFileSync(repoPath('dist/index.html'), 'utf8');
  const icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(icons.length >= 2, 'no icons declared');
  for (const icon of icons) {
    assert.ok(existsSync(repoPath(`dist${icon}`)), `${icon} is declared but missing`);
  }
  assert.ok(!html.includes('favicon.svg'), 'the hand-drawn placeholder icon is back');
});
