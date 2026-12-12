// R7: authorisation is a numeric GitHub ID allowlist and fails closed. Every path
// below asserts a denial, because the default branch of every check is deny.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, readSession, readCookie, cookieHeader, TTL_SECONDS } from '../src/server/sessions.js';
import { isAllowed, allowedIds, currentUser, exchangeCode } from '../src/server/auth.js';
import { contentPath, revisionOf } from '../src/server/persist.js';

const SECRET = 'a'.repeat(40);
const env = (ids) => ({ ALLOWED_GITHUB_IDS: ids });

function withSecret(fn, secret = SECRET) {
  const before = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = secret;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = before;
  }
}

test('a session round-trips, and a tampered one does not', () => {
  withSecret(() => {
    const token = createSession({ id: 42, login: 'ege' });
    assert.deepEqual(readSession(token).id, 42);
    const [body, mac] = token.split('.');
    assert.equal(readSession(`${body}x.${mac}`), null, 'a changed payload must fail');
    assert.equal(readSession(`${body}.${mac.slice(0, -1)}a`), null, 'a changed signature must fail');
    assert.equal(readSession(body), null, 'an unsigned token must fail');
    assert.equal(readSession(''), null);
    assert.equal(readSession(null), null);
  });
});

test('a session signed with another secret is refused', () => {
  const token = withSecret(() => createSession({ id: 42, login: 'ege' }), SECRET);
  const verdict = withSecret(() => readSession(token), 'b'.repeat(40));
  assert.equal(verdict, null);
});

test('an expired session is refused', () => {
  withSecret(() => {
    const token = createSession({ id: 42, login: 'ege' }, Date.now());
    const later = Date.now() + (TTL_SECONDS + 60) * 1000;
    assert.equal(readSession(token, later), null);
  });
});

test('with no secret configured nothing verifies', () => {
  const before = process.env.SESSION_SECRET;
  const token = withSecret(() => createSession({ id: 1, login: 'x' }));
  delete process.env.SESSION_SECRET;
  try {
    assert.equal(readSession(token), null);
  } finally {
    if (before !== undefined) process.env.SESSION_SECRET = before;
  }
});

test('the allowlist is numeric ids, and an empty list allows nobody', () => {
  assert.deepEqual(allowedIds(env('42, 77')), [42, 77]);
  assert.ok(isAllowed(42, env('42,77')));
  assert.ok(isAllowed('77', env('42,77')));
  assert.equal(isAllowed(43, env('42,77')), false);
  assert.equal(isAllowed(42, env('')), false, 'an unconfigured allowlist must allow nobody');
  assert.equal(isAllowed(undefined, env('42')), false);
  assert.equal(isAllowed('ege', env('42')), false, 'a username is never an id');
});

test('a request without a session has no user', () => {
  withSecret(() => {
    assert.equal(currentUser({ headers: {} }, { env: env('42') }), null);
    assert.equal(currentUser({ headers: { cookie: 'xrm_session=nonsense' } }, { env: env('42') }), null);
  });
});

test('a valid session whose id left the allowlist is refused', () => {
  withSecret(() => {
    const token = createSession({ id: 42, login: 'ege' });
    const req = { headers: { cookie: cookieHeader(token).split(';')[0] } };
    assert.deepEqual(currentUser(req, { env: env('42') }), { id: 42, login: 'ege' });
    assert.equal(currentUser(req, { env: env('77') }), null, 'removing the id must lock the door');
  });
});

test('cookies are HttpOnly, SameSite=Lax and Secure', () => {
  withSecret(() => {
    const header = cookieHeader(createSession({ id: 1, login: 'x' }));
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Lax/);
    assert.match(header, /Secure/);
  });
});

test('a GitHub user who is not on the allowlist is refused, token or not', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('access_token')) {
      return { ok: true, json: async () => ({ access_token: 'x' }) };
    }
    return { ok: true, json: async () => ({ id: 999, login: 'stranger' }) };
  };
  const { user, error } = await exchangeCode('code', { env: env('42'), fetchImpl });
  assert.equal(user, undefined);
  assert.match(error, /not on the allowlist/);
});

test('cookie parsing picks the right cookie and nothing else', () => {
  assert.equal(readCookie('a=1; xrm_session=tok; b=2'), 'tok');
  assert.equal(readCookie('a=1; b=2'), null);
  assert.equal(readCookie(''), null);
  assert.equal(readCookie(undefined), null);
});

test('a content path is never built from an unvalidated slug (Part 16)', () => {
  assert.equal(contentPath('news', 'a-post', '2026-01-01'), 'content/news/2026-01-01-a-post.md');
  assert.equal(contentPath('page', 'about-us'), 'content/pages/about-us.md');
  for (const bad of ['../../etc/passwd', 'a/b', 'UPPER', '', 'a..b']) {
    assert.throws(() => contentPath('news', bad, '2026-01-01'), /refusing/);
  }
  assert.throws(() => contentPath('../news', 'x', '2026-01-01'), /refusing/);
});

test('a revision is a content hash, so an untouched file keeps its rev', () => {
  assert.equal(revisionOf('same'), revisionOf('same'));
  assert.notEqual(revisionOf('same'), revisionOf('different'));
});
