// One Node process: serves dist/ with the redirect table (5.4). The panel and the
// content API arrive in Stage 3; nothing here pretends to be them.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { build, DIST } from '../build/index.js';
import { handlePanel } from './panel-routes.js';
import { handleFormPost } from './forms.js';

const PORT = Number(process.env.PORT || 4000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

function loadRedirects() {
  const file = path.join(DIST, 'redirects.json');
  if (!existsSync(file)) return new Map();
  const { redirects } = JSON.parse(readFileSync(file, 'utf8'));
  return new Map(redirects.map((r) => [r.from, r]));
}

function cacheHeader(ext, pathname) {
  // Hashed asset names get a long cache; HTML never does (15.2).
  if (ext === '.html') return 'public, max-age=0, must-revalidate';
  if (/\.[0-9a-f]{8}\.(css|js)$/.test(pathname)) return 'public, max-age=31536000, immutable';
  return 'public, max-age=86400';
}

function serveFile(res, file, pathname, status = 200) {
  const ext = path.extname(file);
  res.writeHead(status, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'content-length': statSync(file).size,
    'cache-control': cacheHeader(ext, pathname),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    // No other site may frame these pages; browsers ignore HSTS over plain http.
    'x-frame-options': 'SAMEORIGIN',
    'strict-transport-security': 'max-age=31536000'
  });
  createReadStream(file).pipe(res);
}

function resolveInDist(pathname) {
  const rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  const full = path.resolve(DIST, rel);
  // No user string is ever concatenated into a path unchecked (Part 16).
  if (!full.startsWith(path.resolve(DIST))) return null;
  if (existsSync(full) && statSync(full).isDirectory()) {
    const index = path.join(full, 'index.html');
    return existsSync(index) ? index : null;
  }
  return existsSync(full) && statSync(full).isFile() ? full : null;
}

export function createSiteServer({ redirects = loadRedirects() } = {}) {
  return createServer((req, res) => {
    // Behind Railway's proxy the Host header is the container, so a URL built
    // from it sends OAuth back to localhost. PUBLIC_URL is the address the
    // browser actually used, and the only one GitHub will redirect to.
    const url = new URL(req.url, process.env.PUBLIC_URL || `http://localhost:${PORT}`);
    const pathname = url.pathname;

    // The panel and its API live behind GitHub OAuth; everything else is the
    // public static site.
    if (pathname === '/admin' || pathname.startsWith('/admin/') ||
        pathname.startsWith('/api/') || pathname.startsWith('/auth/')) {
      handlePanel(req, res, url).catch((err) => {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      });
      return;
    }

    // A form posts to its own address and is answered there (R2).
    if (req.method === 'POST') {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > 64 * 1024) { req.destroy(); return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        handleFormPost(pathname, Buffer.concat(chunks).toString('utf8'), {
          ip: req.socket.remoteAddress || 'unknown'
        }).then(({ status, headers, body }) => {
          res.writeHead(status, { 'cache-control': 'no-store', ...headers });
          res.end(body);
        }).catch(() => {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('Something went wrong on our side. Please email info@xr-masters.com.');
        });
      });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD, POST' });
      res.end('Method not allowed');
      return;
    }

    const redirect = redirects.get(pathname.toLowerCase()) ||
      redirects.get(`${pathname.toLowerCase()}/`);
    if (redirect) {
      res.writeHead(301, { location: redirect.to + url.search });
      res.end();
      return;
    }

    // One canonical shape per address: a directory URL always has a trailing slash.
    if (!pathname.endsWith('/') && !path.extname(pathname)) {
      res.writeHead(301, { location: `${pathname}/${url.search}` });
      res.end();
      return;
    }

    const file = resolveInDist(pathname);
    if (file) {
      serveFile(res, file, pathname);
      return;
    }

    const notFound = path.join(DIST, '404.html');
    if (existsSync(notFound)) {
      serveFile(res, notFound, '/404.html', 404); // 404, never 200 (9.9)
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith(path.join('src', 'server', 'server.js'));
if (invokedDirectly) {
  // The build runs on start, so what is served is always what the sources say (20.2).
  const result = build();
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  if (result.errors.length) {
    for (const e of result.errors) console.error(`error: ${e}`);
    console.error('Build failed; not serving a stale dist.');
    process.exit(1);
  }
  createSiteServer().listen(PORT, async () => {
    console.log(`xr-masters dev server on http://localhost:${PORT} (${result.files.length} files, ${result.redirects.length} redirects)`);
    // L6: anything on this disk that GitHub has never seen is one redeploy away
    // from gone, so it is said out loud at startup rather than discovered later.
    const { unsyncedItems } = await import('./persist.js');
    const { collect } = await import('../build/collect.js');
    const { index, drafts } = collect();
    const missing = await unsyncedItems([...index, ...drafts].map((i) => i.file));
    if (missing.length) {
      console.warn(`
${missing.length} item(s) exist here but not on GitHub:`);
      for (const file of missing.slice(0, 20)) console.warn(`  ${file}`);
      console.warn('Resolve them before deploying (R16).');
    }
  });
}
