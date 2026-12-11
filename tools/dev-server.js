// Local development server: panel <-> content/ <-> build.js
//
// Replaces the GitHub API: real markdown is written, the real build runs.
//
// Login is ONLY via GitHub OAuth. Who may log in is controlled by the ALLOWED
// list in tools/lib/github-auth.js (keyed on numeric user ID). The client_secret
// stays on the server and never reaches the browser.
//
// Session stored in an httpOnly cookie: JavaScript cannot read it, so it cannot
// be stolen via XSS. SameSite=Strict also closes it off from CSRF.
//
//   node tools/dev-server.js   ->  http://127.0.0.1:4000

import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { putFile, removeFile } from "./lib/github-content.js";
import { parseFrontmatter, validatePost } from "./lib/frontmatter.js";
import { isSafeSlug, assertSafeSlug } from "./lib/slug.js";
import { renderPost } from "./lib/render.js";
import { solutionImage, solutionLayout } from "./lib/solution-hero.js";
import { removeCard } from "./lib/listing.js";
import {
  TYPES, getType, loadTypeAssets, underType,
  mdFileFor as findMdFile, findContent as findRecord,
} from "./lib/content-types.js";
import { fileCandidates, canonicalRedirect } from "./lib/paths.js";
// Content import to make legacy WP projects editable in the panel.
import { importLegacyPost } from "./lib/import-legacy.js";
import {
  ALLOWED, isAllowed, randomToken, authorizeUrl, exchangeCode, fetchGitHubUser,
  createSession, readSession, destroySession, dumpSessions, loadSessions,
} from "./lib/github-auth.js";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
// Railway (and other hosts) pass the port via PORT env; locally 4000.
const PORT = Number(process.env.PORT) || 4000;
const SITE = path.join(ROOT, "site");
const PANEL = path.join(ROOT, "panel");
const GEN = path.join(ROOT, "tools", "generated");
const MEDIA_REL = "assets/blog";
const MAX_UPLOAD = 50 * 1024 * 1024;        // 50 MB (GitHub tek dosya siniri 100)

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".eot": "application/vnd.ms-fontobject", ".otf": "font/otf",
  ".mp4": "video/mp4", ".xml": "application/xml", ".txt": "text/plain",
  ".map": "application/json", ".ico": "image/x-icon",
};

const previews = new Map();                 // type -> html
// Public address: set PUBLIC_URL env on Railway (e.g. https://xxx.railway.app);
// defaults to 127.0.0.1 locally. OAuth callback + Secure cookie use this value.
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://127.0.0.1:${PORT}`).replace(/\/+$/, "");
const IS_HTTPS = PUBLIC_URL.startsWith("https://");
const BASE = PUBLIC_URL;
const REDIRECT_URI = `${BASE}/api/callback`;
const SESSION_COOKIE = "xrm_session";
const STATE_COOKIE = "xrm_oauth_state";

// OAuth credentials: env variable first, then the gitignore'd local file.
// If neither is present, login is completely disabled (fail-closed) -- a
// half-working login with a fake key is worse than a login that simply does not work.
let OAUTH = {
  clientId: process.env.GITHUB_CLIENT_ID || null,
  clientSecret: process.env.GITHUB_CLIENT_SECRET || null,
};
if (!OAUTH.clientId || !OAUTH.clientSecret) {
  const f = path.join(ROOT, "tools", "lib", "oauth.local.js");
  if (fs.existsSync(f)) {
    const m = await import(`file://${f}`);
    OAUTH = {
      clientId: m.GITHUB_CLIENT_ID || null,
      clientSecret: m.GITHUB_CLIENT_SECRET || null,
    };
  }
}
const AUTH_READY = Boolean(OAUTH.clientId && OAUTH.clientSecret);

// Persistence: after publish/delete, write/delete the post's SOURCE markdown to GitHub
// (Contents API, see lib/github-content.js). The Dockerfile build regenerates
// content/ -> site/, so only the markdown needs to be persisted.
// If GITHUB_TOKEN is absent (local), persistence is completely disabled; commit manually.
function detectBranch() {
  try {
    const b = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ROOT })
      .toString().trim();
    return b && b !== "HEAD" ? b : null;      // detached HEAD -> fall back to env/default
  } catch { return null; }
}
const GIT = {
  token: process.env.GITHUB_TOKEN || "",
  repo: process.env.GIT_REPO || "XR-Masters/website",
  branch: process.env.GIT_BRANCH || detectBranch() || "main",
};
// Absolute file path -> repo-relative ("content/news/2026-...-slug.md", forward slashes).
const repoRel = (abs) => path.relative(ROOT, abs).split(path.sep).join("/");
async function persistPut(abs, content, message) {
  if (!GIT.token) return { skipped: true };
  try { return await putFile({ ...GIT, path: repoRel(abs), content, message }); }
  catch (e) { console.error("[persist]", e.message); return { ok: false, error: e.message }; }
}
async function persistRemove(abs, message) {
  if (!GIT.token) return { skipped: true };
  try { return await removeFile({ ...GIT, path: repoRel(abs), message }); }
  catch (e) { console.error("[persist]", e.message); return { ok: false, error: e.message }; }
}

// Persist sessions to disk so users are not logged out when the server restarts.
// sessions.local.json is gitignored (it contains session tokens).
const SESSIONS_FILE = path.join(ROOT, "tools", "lib", "sessions.local.json");
try {
  if (fs.existsSync(SESSIONS_FILE)) loadSessions(JSON.parse(fs.readFileSync(SESSIONS_FILE, "utf8")));
} catch { /* corrupt file: ignore */ }
function saveSessions() {
  try { fs.writeFileSync(SESSIONS_FILE, JSON.stringify(dumpSessions()), "utf8"); }
  catch { /* could not write: ignore */ }
}

// Content file VERSION: used so that two simultaneous editors do not silently
// overwrite each other (optimistic lock). The panel reads this value when opening
// a post and sends it back on save; if the file changed in the meantime, 409 is returned.
// Panel files are served with a unique address on every deploy (?v=BUILD).
// The server already sends no-store, but the browser/intermediary could still
// hold stale copies of app.js, builder.js, or style.css -> changes in the panel
// would not appear. Changing the URL prevents the old copy from being used.
const BUILD = crypto.createHash("sha1")
  .update(String(process.env.RAILWAY_GIT_COMMIT_SHA || "") + Date.now())
  .digest("hex").slice(0, 8);

function revOf(text) {
  return crypto.createHash("sha1").update(String(text)).digest("hex").slice(0, 12);
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Secure flag only under https (when PUBLIC_URL is https, e.g. Railway). On local
// http, setting Secure means the cookie is never sent; hence the conditional.
function cookie(name, value, { maxAge, sameSite = "Strict" } = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly",
    `SameSite=${sameSite}`];
  if (IS_HTTPS) bits.push("Secure");
  if (maxAge !== undefined) bits.push(`Max-Age=${maxAge}`);
  return bits.join("; ");
}

function redirect(res, location, cookies = []) {
  const headers = { Location: location };
  if (cookies.length) headers["Set-Cookie"] = cookies;
  res.writeHead(302, headers);
  res.end();
}

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, limit = MAX_UPLOAD) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error(`Request body too large (limit ${Math.round(limit / 1048576)} MB)`));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const jsonBody = async (req, limit) =>
  JSON.parse((await readBody(req, limit)).toString("utf8") || "{}");

function runBuild() {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join("tools", "build.js")], { cwd: ROOT },
      (err, stdout, stderr) => resolve({
        ok: !err, log: (stdout || "") + (stderr || ""),
      }));
  });
}

// mdFileFor / findContent live in lib/content-types.js so they can be tested;
// here they are always used against the repo ROOT.
const mdFileFor = (typeKey, slug) => findMdFile(typeKey, slug, ROOT);
const findContent = (slug, category) => findRecord(slug, category, ROOT);

// Removes a post's GENERATED output: the site page (marked xrm-schema, i.e.
// produced by us) + the /news/ grid card. Used both on delete and on move/rename
// to prevent orphaned pages/cards from lingering.
function removeGenerated(type, slug) {
  const dir = path.join(SITE, type.fileDir, slug);
  const pageFile = path.join(dir, "index.html");
  if (fs.existsSync(pageFile)
    && fs.readFileSync(pageFile, "utf8").includes('class="xrm-schema"')) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (type.key === "news") {
    const newsPage = path.join(SITE, "news", "index.html");
    if (fs.existsSync(newsPage)) {
      const before = fs.readFileSync(newsPage, "utf8");
      const after = removeCard(before, slug);
      if (after !== before) fs.writeFileSync(newsPage, after, "utf8");
    }
  }
}

// Delete a legacy (WordPress export) post: NO markdown source, only a static page.
// Safety: only delete REAL blog/project posts. For news, body class 'single-post'
// is required -> normal pages like about-us are protected. Projects are always
// under xperiences/ (nothing else lives there). Pages marked xrm-schema never reach
// here (findContent finds those via markdown).
function deleteLegacy(slug) {
  for (const t of Object.values(TYPES)) {
    const dir = path.join(SITE, t.fileDir, slug);
    const pageFile = path.join(dir, "index.html");
    if (!fs.existsSync(pageFile)) continue;
    const html = fs.readFileSync(pageFile, "utf8");
    if (html.includes('class="xrm-schema"')) continue;
    if (t.legacyMarker) {
      const bc = /<body class="([^"]*)"/.exec(html);
      if (!bc || !bc[1].split(/\s+/).includes(t.legacyMarker)) continue;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    if (t.key === "news") {
      const newsPage = path.join(SITE, "news", "index.html");
      if (fs.existsSync(newsPage)) {
        const before = fs.readFileSync(newsPage, "utf8");
        const after = removeCard(before, slug);
        if (after !== before) fs.writeFileSync(newsPage, after, "utf8");
      }
    }
    return { type: t, pageFile };
  }
  return null;
}

function frontmatterOf(post) {
  const q = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
  const lines = [`title: ${q(post.title)}`, `date: ${post.date}`];
  // Stable publish timestamp: "newest on top" stack order is based on exact time
  // (date alone is only day-precision). Handler sets now for new posts, preserves the
  // old value on edits (so editing does not bump a post to the top).
  if (post.published) lines.push(`published: ${post.published}`);
  if (post.teaser) lines.push(`teaser: ${q(post.teaser)}`);
  if (post.description) lines.push(`description: ${q(post.description)}`);
  // Body format: "blocks" means the body is a blocks JSON; otherwise markdown.
  if (post.editor) lines.push(`editor: ${post.editor}`);
  if (post.cover) lines.push(`cover: ${post.cover}`);
  if (post.category === "solutions") {
    lines.push(`solutionLayout: ${solutionLayout(post.solutionLayout)}`);
    for (const field of ["heroImage", "heroImageSecondary"]) {
      const src = solutionImage(post[field]);
      if (src) lines.push(`${field}: ${q(src)}`);
    }
  }
  // Dimensions used for og:image and the img width/height in /news/ cards
  if (post.cover && post.coverWidth) lines.push(`coverWidth: ${post.coverWidth}`);
  if (post.cover && post.coverHeight) lines.push(`coverHeight: ${post.coverHeight}`);
  if (post.video) lines.push(`video: ${post.video}`);
  if (post.author) lines.push(`author: ${q(post.author)}`);
  // Multi-value = single comma-delimited string (F16). sections/gallery already arrive
  // from the panel as comma-joined; logo is a single path (like cover, no quotes).
  if (post.sections) lines.push(`sections: ${q(post.sections)}`);
  if (post.gallery) lines.push(`gallery: ${q(post.gallery)}`);
  if (post.logo) lines.push(`logo: ${post.logo}`);
  lines.push(`draft: ${post.draft === true}`);
  return `---\n${lines.join("\n")}\n---\n\n${(post.body || "").trim()}\n`;
}

// --- API ---

async function api(req, res, url) {
  const seg = url.pathname.split("/").filter(Boolean).slice(1);
  const cookies = parseCookies(req);
  const session = readSession(cookies[SESSION_COOKIE]);

  // --- open endpoints ---
  if (req.method === "GET" && seg[0] === "config") {
    return json(res, 200, {
      mode: "local",
      authReady: AUTH_READY,
      categories: Object.values(TYPES).map((t) => ({
        key: t.key, label: t.label, sitePath: t.sitePath,
      })),
    });
  }

  // GET /api/login -> redirect to GitHub
  if (req.method === "GET" && seg[0] === "login") {
    if (!AUTH_READY) {
      return json(res, 503, {
        error: "GitHub OAuth is not configured. Copy tools/lib/oauth.local.example.js "
          + "to oauth.local.js and fill it in.",
      });
    }
    const state = randomToken(16);
    // The state cookie will be read on the RETURN from GitHub, i.e. after a
    // cross-site redirect: Strict would prevent it from being sent, so Lax is required.
    return redirect(res,
      authorizeUrl({ clientId: OAUTH.clientId, redirectUri: REDIRECT_URI, state }),
      [cookie(STATE_COOKIE, state, { maxAge: 600, sameSite: "Lax" })]);
  }

  // GET /api/callback -> exchange code, check allowlist
  if (req.method === "GET" && seg[0] === "callback") {
    const fail = (msg) =>
      redirect(res, `/admin/?error=${encodeURIComponent(msg)}`,
        [cookie(STATE_COOKIE, "", { maxAge: 0, sameSite: "Lax" })]);

    if (url.searchParams.get("error")) {
      return fail(url.searchParams.get("error_description")
        || url.searchParams.get("error"));
    }
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code) return fail("GitHub did not return a 'code'");
    // state check: did we actually initiate this flow?
    if (!state || !cookies[STATE_COOKIE] || state !== cookies[STATE_COOKIE]) {
      return fail("Invalid state - please try logging in again");
    }

    let user;
    try {
      const token = await exchangeCode({
        clientId: OAUTH.clientId, clientSecret: OAUTH.clientSecret,
        code, redirectUri: REDIRECT_URI,
      });
      user = await fetchGitHubUser(token);
    } catch (e) {
      return fail(e.message);
    }

    if (!isAllowed(user)) {
      console.warn(`[auth] DENIED: ${user.login} (id ${user.id})`);
      return fail(`This GitHub account (${user.login}) is not authorised.`);
    }

    const s = createSession(user);
    saveSessions();
    console.log(`[auth] login: ${user.login} (id ${user.id})`);
    return redirect(res, "/admin/", [
      cookie(SESSION_COOKIE, s.token, { maxAge: s.expiresIn }),
      cookie(STATE_COOKIE, "", { maxAge: 0, sameSite: "Lax" }),
    ]);
  }

  if (req.method === "POST" && seg[0] === "logout") {
    destroySession(cookies[SESSION_COOKIE]);
    saveSessions();
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": cookie(SESSION_COOKIE, "", { maxAge: 0 }),
    });
    return res.end(JSON.stringify({ ok: true }));
  }

  // --- from here on a session is required ---
  if (!session) {
    return json(res, 401, { error: "Session invalid or expired" });
  }

  if (req.method === "GET" && seg[0] === "user") {
    return json(res, 200, {
      login: session.login, name: session.name, avatar: session.avatar,
      mode: "local",
    });
  }

  // GET /api/posts  (list)
  if (req.method === "GET" && seg[0] === "posts" && seg.length === 1) {
    const idx = path.join(GEN, "posts-index.json");
    const index = fs.existsSync(idx) ? JSON.parse(fs.readFileSync(idx, "utf8")) : [];
    const drafts = [];
    const editable = [];
    for (const t of Object.values(TYPES)) {
      const dir = path.join(ROOT, t.contentDir);
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith(".md")) continue;
        const slug = f.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.md$/, "");
        editable.push(slug);
        const { data } = parseFrontmatter(fs.readFileSync(path.join(dir, f), "utf8"));
        if (data.draft === true) {
          drafts.push({
            slug, category: t.key, title: data.title, date: data.date,
            teaser: data.teaser ?? "",
            description: data.description ?? "", cover: data.cover ?? null,
            // sections: drafts of section views like Customer Success should also
            // appear in the list (comma-delimited string -> array, same shape as index).
            sections: data.sections
              ? String(data.sections).split(",").map((s) => s.trim()).filter(Boolean)
              : [],
            source: "draft", draft: true,
          });
        }
      }
    }
    // Legacy WordPress PROJECTS are also editable: if there is no markdown source,
    // the page content is converted to blocks on open (see import-legacy.js).
    // Projects only; legacy news/solutions remain as-is.
    for (const p of index) {
      if (p.category === "projects" && p.source === "legacy") editable.push(p.slug);
    }
    return json(res, 200, {
      posts: [...drafts, ...index.map((p) => ({ ...p, draft: false }))],
      editable: [...new Set(editable)],
    });
  }

  // GET /api/posts/:slug
  if (req.method === "GET" && seg[0] === "posts" && seg.length === 2) {
    if (!isSafeSlug(seg[1])) return json(res, 400, { error: "Invalid slug" });
    const hit = findContent(seg[1]);
    if (!hit) {
      // Legacy WordPress PROJECT: read the page and convert its content to blocks ->
      // becomes editable in the panel without losing text/images/video.
      const type = TYPES.projects;
      const page = path.join(SITE, type.fileDir, seg[1], "index.html");
      if (fs.existsSync(page)) {
        const html = fs.readFileSync(page, "utf8");
        const idxFile = path.join(GEN, "posts-index.json");
        const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, "utf8")) : [];
        const meta = idx.find((e) => e.slug === seg[1]) || {};
        const imported = importLegacyPost(html, {
          title: meta.title || seg[1],
          date: (meta.date || new Date().toISOString()).slice(0, 10),
          cover: meta.cover || null,
        });
        return json(res, 200, {
          slug: seg[1], category: "projects",
          data: { ...imported.data, teaser: meta.teaser || meta.description || "" },
          body: imported.body,
          file: null,
          rev: null,                  // no source file: no conflict check
          imported: true,             // let the panel show an info message
        });
      }
      return json(res, 404, {
        error: "This content comes from WordPress and has no markdown source. "
          + "To edit it, recreate it from the panel.",
      });  // message intentionally in English (API client facing)
    }
    const raw = fs.readFileSync(hit.file, "utf8");
    const { data, body } = parseFrontmatter(raw);
    return json(res, 200, {
      slug: seg[1], category: hit.type.key, data, body,
      file: path.basename(hit.file),
      rev: revOf(raw),                 // optimistic lock token: sent back on save
    });
  }

  // POST /api/posts
  if (req.method === "POST" && seg[0] === "posts" && seg.length === 1) {
    const post = await jsonBody(req, 5 * 1024 * 1024);
    const type = getType(post.category);
    const slug = assertSafeSlug(String(post.slug || ""));
    validatePost({
      title: post.title, date: post.date, description: post.description,
      cover: post.cover, video: post.video,
    }, { slug });
    if (!String(post.body || "").trim()) {
      return json(res, 400, { error: "Content cannot be empty" });
    }
    // Find the post being edited: the panel sends originalSlug when opening in the
    // editor; this way we find and move the OLD record even if the slug OR category
    // changes (without this a new record is created and the old one stays = duplicate).
    const origSlug = post.originalSlug && isSafeSlug(String(post.originalSlug))
      ? String(post.originalSlug) : slug;
    // The category the post was opened from; falls back to the one being saved.
    const origCategory = TYPES[post.originalCategory] ? post.originalCategory : post.category;
    const existing = findContent(origSlug, origCategory);
    // Reject if the target slug is already used by a DIFFERENT post. Scoped to the
    // TARGET category: each category has its own URL prefix, so the same slug in
    // news and in projects is two different addresses, not a conflict.
    const clashFile = mdFileFor(type.key, slug);
    if (clashFile && (!existing || clashFile !== existing.file)) {
      return json(res, 409, {
        error: `Slug "${slug}" is already used by another post (${type.label}).`,
      });
    }
    // CONFLICT PROTECTION: do NOT overwrite if someone else saved the post after
    // the current editor opened it. The panel sends the rev it read on open;
    // if the file changed in the meantime, return 409.
    if (existing && post.baseRev) {
      const now = revOf(fs.readFileSync(existing.file, "utf8"));
      if (now !== post.baseRev) {
        return json(res, 409, {
          error: "This post was changed by someone else while you were editing. "
            + "Reload the post (your text stays in the draft) and apply your changes again.",
          currentRev: now,
        });
      }
    }

    const dir = path.join(ROOT, type.contentDir);
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `${post.date}-${slug}.md`);
    // Stable stack order: a new post gets a publish timestamp of now; editing an
    // existing post PRESERVES the old timestamp (editing does not bump it to the top).
    post.published = new Date().toISOString();
    if (existing) {
      try {
        const old = parseFrontmatter(fs.readFileSync(existing.file, "utf8")).data;
        if (old.published) post.published = String(old.published);
      } catch { /* if unreadable, keep the new timestamp */ }
    }
    const md = frontmatterOf(post);
    // Move/rename: remove the old source + the GENERATED output (page + card).
    const moved = existing && existing.file !== target;
    if (moved) {
      fs.rmSync(existing.file);
      removeGenerated(existing.type, origSlug);
    }
    fs.writeFileSync(target, md, "utf8");
    const build = await runBuild();
    // Persistence: if the source was moved, delete the old path on GitHub and write the new one.
    if (moved) await persistRemove(existing.file, `panel: move/rename ${origSlug}`);
    const synced = await persistPut(target, md, `panel: ${post.draft ? "draft" : "publish"} ${slug}`);
    return json(res, 200, {
      ok: build.ok, file: path.basename(target), log: build.log, synced,
      url: post.draft ? null : `/site/${underType(type, slug)}/`,
    });
  }

  // DELETE /api/posts/:slug
  if (req.method === "DELETE" && seg[0] === "posts" && seg.length === 2) {
    if (!isSafeSlug(seg[1])) return json(res, 400, { error: "Invalid slug" });
    const hit = findContent(seg[1]);
    if (hit) {
      // Panel-generated (markdown-sourced) post.
      fs.rmSync(hit.file);
      removeGenerated(hit.type, seg[1]);        // site page + /news/ grid card
      const build = await runBuild();
      const synced = await persistRemove(hit.file, `panel: delete ${seg[1]}`);
      return json(res, 200, { ok: build.ok, log: build.log, synced });
    }
    // No markdown source -> legacy (WordPress) post: remove the static page.
    const legacy = deleteLegacy(seg[1]);
    if (!legacy) return json(res, 404, { error: "Post not found" });
    const build = await runBuild();
    const synced = await persistRemove(legacy.pageFile, `panel: delete (legacy) ${seg[1]}`);
    return json(res, 200, { ok: build.ok, log: build.log, synced });
  }

  // POST /api/preview
  if (req.method === "POST" && seg[0] === "preview") {
    const post = await jsonBody(req, 5 * 1024 * 1024);
    const type = getType(post.category);
    const slug = isSafeSlug(String(post.slug || "")) ? post.slug : "preview";
    try {
      const { html } = renderPost({
        slug,
        data: {
          title: post.title || "(no title)", date: post.date || "2026-01-01",
          description: post.description, teaser: post.teaser,
          cover: post.cover, video: post.video,
          author: post.author, sections: post.sections, gallery: post.gallery,
          logo: post.logo, editor: post.editor,
          solutionLayout: post.solutionLayout,
          heroImage: post.heroImage, heroImageSecondary: post.heroImageSecondary,
        },
        body: post.body || "(no body)",
      }, loadTypeAssets(type.key));
      previews.set(type.key, html);
      return json(res, 200, {
        ok: true, href: `/site/${underType(type, "__onizleme__")}/`,
      });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }

  // POST /api/media
  if (req.method === "POST" && seg[0] === "media") {
    const { filename, dataUrl } = await jsonBody(req);
    const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(dataUrl || "");
    if (!m) return json(res, 400, { error: "Invalid dataUrl" });
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > MAX_UPLOAD) {
      return json(res, 413, {
        error: `File is ${Math.round(buf.length / 1048576)} MB. Limit is 50 MB. `
          + `For video, use a YouTube/Vimeo link.`,
      });
    }
    const safe = path.basename(String(filename || "image"))
      .toLowerCase().replace(/[^a-z0-9.\-_]/g, "-").replace(/-+/g, "-")
      .replace(/^[.\-]+/, "").slice(0, 80) || "image.webp";
    const now = new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dir = path.join(SITE, MEDIA_REL, yyyy, mm);
    fs.mkdirSync(dir, { recursive: true });
    let name = safe, i = 1;
    while (fs.existsSync(path.join(dir, name))) {
      const ext = path.extname(safe);
      name = `${path.basename(safe, ext)}-${i++}${ext}`;
    }
    const abs = path.join(dir, name);
    fs.writeFileSync(abs, buf);
    // Persistence: also write the image to GitHub (without this it disappears on
    // redeploy, leaving a broken image in the post). Binary -> putFile base64-encodes the Buffer.
    const synced = await persistPut(abs, buf, `panel: media ${name}`);
    return json(res, 200, {
      ok: true, path: `${MEDIA_REL}/${yyyy}/${mm}/${name}`, bytes: buf.length, synced,
    });
  }

  return json(res, 404, { error: "Unknown API path" });
}

// --- statik ---
function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end("404"); return; }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()]
        ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  });
}

function safeJoin(base, urlPath) {
  const p = path.normalize(path.join(base, decodeURIComponent(urlPath)));
  return p.startsWith(base) ? p : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (url.pathname.startsWith("/api/")) {
    try { await api(req, res, url); } catch (e) { json(res, 400, { error: e.message }); }
    return;
  }

  // preview: served at the real depth so relative paths resolve correctly
  for (const t of Object.values(TYPES)) {
    const p = `/site/${underType(t, "__onizleme__")}/`;
    if (url.pathname === p || url.pathname === p + "index.html") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
      });
      res.end(previews.get(t.key) ?? "<h1>No preview yet</h1>");
      return;
    }
  }

  // Admin panel lives under /admin (so it does not shadow the site root).
  if (url.pathname === "/admin") return redirect(res, "/admin/");
  if (url.pathname.startsWith("/admin/")) {
    let rel = url.pathname.slice("/admin".length);   // "/", "/app.js", ...
    if (rel === "/") rel = "/index.html";
    const f = safeJoin(PANEL, rel);
    if (!f) { res.writeHead(403); res.end("403"); return; }
    if (rel === "/index.html") {
      // Append build ID to asset URLs -> stale cached copies cannot be used.
      const html = fs.readFileSync(f, "utf8")
        .replace(/(src|href)="((?:app|builder)\.js|style\.css)"/g, `$1="$2?v=${BUILD}"`);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      });
      return res.end(html);
    }
    if (rel.endsWith(".js")) {
      // Module imports are also versioned: even when builder.js was updated, its
      // "/lib/blocks.js" import could still come from the old cache.
      const js = fs.readFileSync(f, "utf8")
        .replace(/from "\/lib\/([\w.-]+\.js)"/g, `from "/lib/$1?v=${BUILD}"`);
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Pragma": "no-cache",
      });
      return res.end(js);
    }
    return serveFile(res, f);
  }

  // Shared lib modules used by the panel
  if (url.pathname.startsWith("/lib/")) {
    const f = safeJoin(path.join(ROOT, "tools", "lib"), url.pathname.slice("/lib".length));
    if (!f) { res.writeHead(403); res.end("403"); return; }
    return serveFile(res, f);
  }

  // /site/ also continues to work: links generated by the panel (preview,
  // published post, cover/logo thumbnails) all use this prefix.
  if (url.pathname.startsWith("/site/")) {
    const rel = url.pathname.slice("/site".length);
    if (path.extname(rel)) {
      const f = safeJoin(SITE, rel);
      if (!f) { res.writeHead(403); res.end("403"); return; }
      return serveFile(res, f);
    }
    // Panel links use the URL form (/site/<slug>/); the file is now in the
    // category folder, so paths.js handles the mapping.
    for (const cand of fileCandidates(rel)) {
      const f = safeJoin(SITE, cand);
      if (f && fs.existsSync(f)) return serveFile(res, f);
    }
    return serveFile(res, safeJoin(SITE, path.join(rel, "index.html")) || SITE);
  }

  // EVERYTHING ELSE = live site. ADDRESSES DO NOT CHANGE: even though files are
  // grouped under site/news, site/projects, site/solutions, site/forms, requests
  // arrive with the canonical URL and paths.js routes them to the correct file.
  // For assets (requests with an extension) the original behaviour is preserved.
  if (path.extname(url.pathname)) {
    const f = safeJoin(SITE, url.pathname);
    if (!f) { res.writeHead(403); res.end("403"); return; }
    return serveFile(res, f);
  }
  // The secondary address coming via the category folder (/news/<slug>/) redirects to canonical.
  // 301 (permanent): search engines see one address and consolidate ranking signals there.
  const canon = canonicalRedirect(url.pathname);
  if (canon) { res.writeHead(301, { Location: canon }); return res.end(); }
  for (const cand of fileCandidates(url.pathname)) {
    const f = safeJoin(SITE, cand);
    if (f && fs.existsSync(f)) return serveFile(res, f);
  }
  serveFile(res, safeJoin(SITE, path.join(url.pathname, "index.html")) || SITE);
});

// On Railway/host (when PUBLIC_URL is set) bind to all interfaces (0.0.0.0),
// otherwise locally bind only to 127.0.0.1 (do not expose to the LAN).
const HOST = process.env.PUBLIC_URL ? "0.0.0.0" : "127.0.0.1";
server.listen(PORT, HOST, () => {
  console.log(`\n  Panel : ${BASE}/admin/`);
  console.log(`  Site  : ${BASE}/`);
  console.log(`  Login : GitHub OAuth`);
  if (AUTH_READY) {
    console.log(`  Auth  : ${ALLOWED.map((u) => u.login).join(", ")}`);
  } else {
    console.log(`\n  !! GitHub OAuth not configured - login DISABLED.`);
    console.log(`     Copy tools/lib/oauth.local.example.js -> oauth.local.js,`);
    console.log(`     callback URL: ${REDIRECT_URI}`);
  }
  console.log("");
});
