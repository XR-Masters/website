// /admin, /auth/* and /api/* . Fail closed: anything that is not explicitly
// allowed and authenticated is refused (R7).
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { repoPath } from '../build/collect.js';
import {
  currentUser, authorizeUrl, exchangeCode, createSession,
  cookieHeader, clearCookieHeader, newState, allowedIds
} from './auth.js';
import { readCookie } from './sessions.js';
import { listItems, getItem, saveItem, deleteItem, config, ApiError } from './api/items.js';
import { uploadMedia, listMedia, deleteMedia } from './api/media.js';
import { previewHtml } from './api/preview.js';
import { readData, saveData, readRedirects, EDITABLE } from './api/data.js';
import { status as siteStatus } from './api/status.js';

const PANEL_DIR = repoPath('panel');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };

// The panel is the only page allowed to run its own script, and only its own.
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'";

function send(res, status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  res.writeHead(status, {
    'content-type': typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'SAMEORIGIN',
    ...headers
  });
  res.end(text);
}

async function readJsonBody(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ApiError(413, 'that request body is too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'the request body is not valid JSON');
  }
}

function secureCookies(req) {
  return (req.headers['x-forwarded-proto'] || '').includes('https');
}

/** A very small in-memory limiter for the login route (Part 16). */
const attempts = new Map();
function rateLimited(key, { max = 10, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const hits = (attempts.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  attempts.set(key, hits);
  return hits.length > max;
}

/**
 * Where GitHub sends the visitor back. It has to be the exact string registered
 * on the GitHub App, so it is configurable: an app registered against the old
 * /api/callback keeps working by setting OAUTH_CALLBACK_PATH. Both paths are
 * answered, so changing the App's setting never locks anyone out mid-flight.
 */
const CALLBACK_PATHS = ['/auth/callback', '/api/callback'];
function callbackPath() {
  const configured = (process.env.OAUTH_CALLBACK_PATH || '').trim();
  return CALLBACK_PATHS.includes(configured) ? configured : '/auth/callback';
}

export async function handlePanel(req, res, url) {
  const pathname = url.pathname;
  const secure = secureCookies(req);

  if (pathname === '/auth/login') {
    if (rateLimited(req.socket.remoteAddress || 'unknown')) return send(res, 429, { error: 'too many attempts, wait a minute' });
    if (!allowedIds().length) return send(res, 503, { error: 'ALLOWED_GITHUB_IDS is not configured, so nobody can sign in' });
    const state = newState();
    try {
      const to = authorizeUrl({ state, redirectUri: `${url.origin}${callbackPath()}` });
      return send(res, 302, '', {
        location: to,
        // Path=/ because the callback is wherever the GitHub App says it is; a
        // cookie scoped to /auth is not sent back to /api/callback.
        'set-cookie': `xrm_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${secure ? '; Secure' : ''}`
      });
    } catch (err) {
      return send(res, 503, { error: err.message });
    }
  }

  if (CALLBACK_PATHS.includes(pathname)) {
    const state = url.searchParams.get('state');
    const expected = readCookie(req.headers.cookie, 'xrm_state');
    if (!state || !expected || state !== expected) return send(res, 400, { error: 'the sign-in state did not match' });
    const { user, error } = await exchangeCode(url.searchParams.get('code'));
    if (error) return send(res, 403, { error });
    return send(res, 302, '', {
      location: '/admin/',
      'set-cookie': [cookieHeader(createSession(user), { secure }), `xrm_state=; Path=/; Max-Age=0`]
    });
  }

  if (pathname === '/auth/logout') {
    return send(res, 302, '', { location: '/', 'set-cookie': clearCookieHeader({ secure }) });
  }

  const user = currentUser(req);

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    // The sign-in page needs its own stylesheet, and the stylesheet carries no
    // data. Everything else behind /admin stays shut until there is a session —
    // without this the sign-in page asked for panel.css and was handed itself.
    const styling = pathname === '/admin/panel.css' || pathname === '/admin/tokens.css' ||
      pathname === '/admin/brand/xr-masters-mark.webp';
    if (!user && !styling) return send(res, 200, signInPage(), { 'content-security-policy': CSP });

    // The panel runs the same sanitizer as the build, served straight from
    // src/lib so there is one allowlist in the system, not two (R12). Only these
    // two pure modules are reachable.
    const shared = /^\/admin\/lib\/(sanitize|richtext)\.js$/.exec(pathname);
    if (shared) {
      return send(res, 200, readFileSync(repoPath(`src/lib/${shared[1]}.js`), 'utf8'), {
        'content-type': MIME['.js'],
        'content-security-policy': CSP
      });
    }
    if (pathname === '/admin/tokens.css') {
      return send(res, 200, readFileSync(repoPath('templates/tokens.css'), 'utf8'), {
        'content-type': MIME['.css'],
        'content-security-policy': CSP
      });
    }
    // The mark, so the sign-in page is recognisably ours before anyone is in.
    if (pathname === '/admin/brand/xr-masters-mark.webp') {
      res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'public, max-age=86400' });
      res.end(readFileSync(repoPath('public/brand/xr-masters-mark.webp')));
      return;
    }

    const rel = pathname.replace(/^\/admin\/?/, '') || 'index.html';
    const file = path.resolve(PANEL_DIR, rel);
    if (!file.startsWith(PANEL_DIR)) return send(res, 400, { error: 'bad path' });
    if (!existsSync(file) || !statSync(file).isFile()) {
      const index = path.join(PANEL_DIR, 'index.html');
      if (!existsSync(index)) return send(res, 503, { error: 'the panel is not built yet' });
      return send(res, 200, readFileSync(index, 'utf8'), { 'content-security-policy': CSP });
    }
    const ext = path.extname(file);
    return send(res, 200, readFileSync(file, 'utf8'), {
      'content-type': MIME[ext] || 'text/plain; charset=utf-8',
      'content-security-policy': CSP
    });
  }

  // Everything below is the API, and none of it answers without a session (R7).
  if (!user) return send(res, 401, { error: 'sign in at /admin' });

  try {
    const parts = pathname.split('/').filter(Boolean); // api, items, type, slug
    if (parts[1] === 'config' && req.method === 'GET') return send(res, 200, config());
    if (parts[1] === 'me' && req.method === 'GET') return send(res, 200, { user });
    if (parts[1] === 'status' && req.method === 'GET') {
      return send(res, 200, await siteStatus({ checkRemote: url.searchParams.get('remote') !== 'false' }));
    }

    if (parts[1] === 'items') {
      if (parts.length === 2 && req.method === 'GET') {
        return send(res, 200, {
          items: listItems({
            type: url.searchParams.get('type') || '',
            q: url.searchParams.get('q') || '',
            status: url.searchParams.get('status') || ''
          })
        });
      }
      if (parts.length === 2 && req.method === 'POST') {
        const body = await readJsonBody(req);
        return send(res, 200, await saveItem(body));
      }
      if (parts.length === 4 && req.method === 'GET') return send(res, 200, getItem(parts[2], parts[3]));
      if (parts.length === 4 && req.method === 'DELETE') return send(res, 200, await deleteItem(parts[2], parts[3]));
    }

    if (parts[1] === 'data') {
      if (parts.length === 2 && req.method === 'GET') return send(res, 200, { editable: EDITABLE });
      if (parts.length === 3 && req.method === 'GET') return send(res, 200, readData(parts[2]));
      if (parts.length === 3 && req.method === 'POST') return send(res, 200, await saveData(parts[2], await readJsonBody(req)));
    }

    if (parts[1] === 'redirects' && req.method === 'GET') return send(res, 200, readRedirects());

    if (parts[1] === 'preview' && req.method === 'POST') {
      const { html, warnings } = previewHtml(await readJsonBody(req));
      return send(res, 200, html, { 'content-type': 'text/html; charset=utf-8', 'x-preview-warnings': String(warnings.length) });
    }

    if (parts[1] === 'media') {
      if (req.method === 'POST') return send(res, 200, await uploadMedia(await readJsonBody(req, 14 * 1024 * 1024)));
      if (req.method === 'GET') {
        return send(res, 200, {
          items: listMedia({
            q: url.searchParams.get('q') || '',
            unused: url.searchParams.get('unused') === 'true'
          })
        });
      }
      if (req.method === 'DELETE') {
        const target = decodeURIComponent(pathname.replace('/api/media', ''));
        return send(res, 200, await deleteMedia(target));
      }
    }
    return send(res, 404, { error: `no route for ${req.method} ${pathname}` });
  } catch (err) {
    if (err instanceof ApiError) return send(res, err.status, { error: err.message, ...err.extra });
    return send(res, 500, { error: err.message });
  }
}

function signInPage() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sign in · XR Masters panel</title>
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png" />
<link rel="stylesheet" href="/admin/panel.css" />
</head>
<body class="signin">
<main>
  <img class="signin-mark" src="/admin/brand/xr-masters-mark.webp" alt="" width="220" height="215" />
  <h1>XR Masters panel</h1>
  <p>Sign in with the GitHub account on the allowlist.</p>
  <p><a class="btn" href="/auth/login">Sign in with GitHub</a></p>
</main>
</body></html>
`;
}
