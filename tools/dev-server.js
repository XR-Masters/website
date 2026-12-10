// Lokal gelistirme sunucusu: panel <-> content/ <-> build.js
//
// GitHub API'sinin yerine gecer: gercek markdown yazilir, gercek build calisir.
//
// Giris SADECE GitHub OAuth ile. Kimin girebilecegi tools/lib/github-auth.js
// icindeki ALLOWED listesinde (numeric user ID'ye gore). client_secret
// sunucuda kalir, tarayiciya hic gitmez.
//
// Oturum httpOnly cookie'de: JavaScript okuyamaz, yani XSS ile calinamaz.
// SameSite=Strict oldugu icin CSRF'e de kapali.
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
import { TYPES, getType, loadTypeAssets, underType } from "./lib/content-types.js";
import { fileCandidates, canonicalRedirect } from "./lib/paths.js";
// Eski WP projelerini panelde duzenlenebilir yapmak icin icerik aktarimi.
import { importLegacyPost } from "./lib/import-legacy.js";
import {
  ALLOWED, isAllowed, randomToken, authorizeUrl, exchangeCode, fetchGitHubUser,
  createSession, readSession, destroySession, dumpSessions, loadSessions,
} from "./lib/github-auth.js";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
// Railway (ve diger host'lar) portu PORT env ile verir; lokalde 4000.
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
// Public adres: Railway'de PUBLIC_URL env'i ver (ör. https://xxx.railway.app);
// lokalde ayarlanmazsa 127.0.0.1. OAuth callback + cookie Secure bunu kullanir.
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://127.0.0.1:${PORT}`).replace(/\/+$/, "");
const IS_HTTPS = PUBLIC_URL.startsWith("https://");
const BASE = PUBLIC_URL;
const REDIRECT_URI = `${BASE}/api/callback`;
const SESSION_COOKIE = "xrm_session";
const STATE_COOKIE = "xrm_oauth_state";

// OAuth bilgileri: once ortam degiskeni, sonra gitignore'daki lokal dosya.
// Ikisi de yoksa giris tamamen kapali (fail-closed) - uydurma bir anahtarla
// yarim calisan bir giris, calismayan bir girisden kotudur.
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

// Kalicilik: yayin/silme sonrasi postun KAYNAK markdown'ini GitHub'a yaz/sil
// (Contents API, bkz. lib/github-content.js). Dockerfile build'i content/ ->
// site/ yeniden urettigi icin yalniz markdown'in kalici olmasi yeter.
// GITHUB_TOKEN yoksa (lokal) tamamen kapali; commit'i elle atarsin.
function detectBranch() {
  try {
    const b = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ROOT })
      .toString().trim();
    return b && b !== "HEAD" ? b : null;      // detached HEAD -> env/varsayilan
  } catch { return null; }
}
const GIT = {
  token: process.env.GITHUB_TOKEN || "",
  repo: process.env.GIT_REPO || "XR-Masters/website",
  branch: process.env.GIT_BRANCH || detectBranch() || "main",
};
// Mutlak dosya yolu -> repo-goreli ("content/news/2026-...-slug.md", ileri slash).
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

// Oturumlari diske sakla ki sunucu yeniden baslayinca kullanici cikmasin.
// sessions.local.json .gitignore'dadir (icinde oturum token'lari var).
const SESSIONS_FILE = path.join(ROOT, "tools", "lib", "sessions.local.json");
try {
  if (fs.existsSync(SESSIONS_FILE)) loadSessions(JSON.parse(fs.readFileSync(SESSIONS_FILE, "utf8")));
} catch { /* bozuk dosya: yoksay */ }
function saveSessions() {
  try { fs.writeFileSync(SESSIONS_FILE, JSON.stringify(dumpSessions()), "utf8"); }
  catch { /* yazilamadi: yoksay */ }
}

// Icerik dosyasinin SURUMU: ayni anda iki kisi duzenlerse biri otekini
// sessizce ezmesin diye kullanilir (iyimser kilit). Panel postu acarken bu
// degeri alir, kaydederken geri yollar; dosya o arada degistiyse 409 doner.
// Panel dosyalari her deploy'da TEKIL adresle servis edilir (?v=BUILD).
// Sunucu zaten no-store gonderiyor ama tarayici/ara katman eski app.js,
// builder.js veya style.css'i tutabiliyordu -> panelde degisiklikler
// gorunmuyordu. Adres degisince eski kopya kullanilamaz.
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

// Secure bayragi yalnizca https'te (PUBLIC_URL https ise, orn. Railway). Lokal
// http'de Secure konursa cookie hic gonderilmez; o yuzden kosullu.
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
        reject(new Error(`Govde cok buyuk (limit ${Math.round(limit / 1048576)} MB)`));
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

function mdFileFor(typeKey, slug) {
  const dir = path.join(ROOT, getType(typeKey).contentDir);
  if (!fs.existsSync(dir)) return null;
  const hit = fs.readdirSync(dir)
    .find((f) => f.endsWith(`-${slug}.md`) && /^\d{4}-\d{2}-\d{2}-/.test(f));
  return hit ? path.join(dir, hit) : null;
}

// slug hangi kategoride? (duzenleme/silme icin)
function findContent(slug) {
  for (const t of Object.values(TYPES)) {
    const f = mdFileFor(t.key, slug);
    if (f) return { type: t, file: f };
  }
  return null;
}

// Bir postun URETILMIS ciktisini kaldirir: site sayfasi (xrm-schema'li, yani
// bizim urettigimiz) + /news/ grid karti. Hem silmede hem tasima/yeniden
// adlandirmada eski ciktinin ortada kalmamasi (orphan sayfa/kart) icin.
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

// Eski (WordPress export) postu sil: markdown kaynagi YOK, sadece statik sayfa.
// Guvenlik: yalnizca GERCEK blog/proje postunu sil. news'te body class
// 'single-post' sart -> about-us gibi normal sayfalar korunur. projects zaten
// xperiences/ altinda (baska sey yok). xrm-schema'li sayfa buraya gelmez
// (onu findContent markdown'dan bulur).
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
  // Kalici yayin damgasi: "en yeni ustte" stack sirasi tam zamana gore olsun
  // (date yalniz gun). Handler yeni postta simdiyi koyar, duzenlemede eskiyi korur.
  if (post.published) lines.push(`published: ${post.published}`);
  if (post.teaser) lines.push(`teaser: ${q(post.teaser)}`);
  if (post.description) lines.push(`description: ${q(post.description)}`);
  // Govde bicimi: "blocks" ise govde bloklar JSON'u; yoksa markdown.
  if (post.editor) lines.push(`editor: ${post.editor}`);
  if (post.cover) lines.push(`cover: ${post.cover}`);
  if (post.category === "solutions") {
    lines.push(`solutionLayout: ${solutionLayout(post.solutionLayout)}`);
    for (const field of ["heroImage", "heroImageSecondary"]) {
      const src = solutionImage(post[field]);
      if (src) lines.push(`${field}: ${q(src)}`);
    }
  }
  // Olculer og:image ve /news/ kartindaki img width/height icin
  if (post.cover && post.coverWidth) lines.push(`coverWidth: ${post.coverWidth}`);
  if (post.cover && post.coverHeight) lines.push(`coverHeight: ${post.coverHeight}`);
  if (post.video) lines.push(`video: ${post.video}`);
  if (post.author) lines.push(`author: ${q(post.author)}`);
  // Coklu deger = virgullu tek string (F16). sections/gallery panelden zaten
  // virgulle birlestirilmis gelir; logo tek yoldur (cover gibi, tirnaksiz).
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

  // --- acik uclar ---
  if (req.method === "GET" && seg[0] === "config") {
    return json(res, 200, {
      mode: "local",
      authReady: AUTH_READY,
      categories: Object.values(TYPES).map((t) => ({
        key: t.key, label: t.label, sitePath: t.sitePath,
      })),
    });
  }

  // GET /api/login -> GitHub'a yonlendir
  if (req.method === "GET" && seg[0] === "login") {
    if (!AUTH_READY) {
      return json(res, 503, {
        error: "GitHub OAuth is not configured. Copy tools/lib/oauth.local.example.js "
          + "to oauth.local.js and fill it in.",
      });
    }
    const state = randomToken(16);
    // state cookie'si GitHub'dan DONERKEN okunacak, yani cross-site bir
    // yonlendirmeden sonra: Strict olursa gonderilmez, Lax olmali.
    return redirect(res,
      authorizeUrl({ clientId: OAUTH.clientId, redirectUri: REDIRECT_URI, state }),
      [cookie(STATE_COOKIE, state, { maxAge: 600, sameSite: "Lax" })]);
  }

  // GET /api/callback -> code'u takas et, allowlist'i kontrol et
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
    if (!code) return fail("GitHub 'code' dondurmedi");
    // state kontrolu: bu akisi gercekten biz baslattik mi?
    if (!state || !cookies[STATE_COOKIE] || state !== cookies[STATE_COOKIE]) {
      return fail("Gecersiz state - giris yeniden denenmeli");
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
      console.warn(`[auth] REDDEDILDI: ${user.login} (id ${user.id})`);
      return fail(`Bu GitHub hesabi (${user.login}) yetkili degil.`);
    }

    const s = createSession(user);
    saveSessions();
    console.log(`[auth] giris: ${user.login} (id ${user.id})`);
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

  // --- buradan sonrasi oturum gerektirir ---
  if (!session) {
    return json(res, 401, { error: "Session invalid or expired" });
  }

  if (req.method === "GET" && seg[0] === "user") {
    return json(res, 200, {
      login: session.login, name: session.name, avatar: session.avatar,
      mode: "local",
    });
  }

  // GET /api/posts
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
            // sections: Customer Success gibi yerlesim gorunumleri taslaklari da
            // listeleyebilsin (virgullu string -> dizi, indeksteki bicimle ayni).
            sections: data.sections
              ? String(data.sections).split(",").map((s) => s.trim()).filter(Boolean)
              : [],
            source: "draft", draft: true,
          });
        }
      }
    }
    // Eski WordPress PROJELERI de duzenlenebilir: markdown kaynagi yoksa
    // sayfanin icerigi acilista bloklara cevrilir (bkz. import-legacy.js).
    // Yalniz projects icin; news/solutions eskisi gibi kalir.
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
      // Eski WordPress PROJESI: sayfayi okuyup icerigini bloklara cevir ->
      // panelde duzenlenebilir olur, metin/gorsel/video kaybolmaz.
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
          rev: null,                  // kaynak dosya yok: cakisma kontrolu yok
          imported: true,             // panel bilgilendirsin
        });
      }
      return json(res, 404, {
        error: "This content comes from WordPress and has no markdown source. "
          + "To edit it, recreate it from the panel.",
      });
    }
    const raw = fs.readFileSync(hit.file, "utf8");
    const { data, body } = parseFrontmatter(raw);
    return json(res, 200, {
      slug: seg[1], category: hit.type.key, data, body,
      file: path.basename(hit.file),
      rev: revOf(raw),                 // iyimser kilit: kaydederken geri gelir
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
    // Duzenlenen postu bul: panel editore acarken originalSlug yollar; boylece
    // slug VEYA kategori degisse bile ESKI kaydi buluruz ve tasiriz (yoksa yeni
    // kayit acilir, eskisi oldugu yerde kalir = duplikat).
    const origSlug = post.originalSlug && isSafeSlug(String(post.originalSlug))
      ? String(post.originalSlug) : slug;
    const existing = findContent(origSlug);
    // Hedef slug'i BASKA bir post kullaniyorsa reddet (gercek cakisma).
    const clash = findContent(slug);
    if (clash && (!existing || clash.file !== existing.file)) {
      return json(res, 409, {
        error: `Slug "${slug}" is already used by another post (${clash.type.label}).`,
      });
    }
    // CAKISMA KORUMASI: post acildiktan sonra baskasi kaydettiyse uzerine
    // YAZMA. Panel acilista aldigi rev'i geri yollar; dosya degistiyse 409.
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
    // Stabil stack sirasi: yeni postta yayin damgasi = simdi; var olan post
    // duzenlenince ESKI damga korunur (duzenleme postu one almaz, sira kaymaz).
    post.published = new Date().toISOString();
    if (existing) {
      try {
        const old = parseFrontmatter(fs.readFileSync(existing.file, "utf8")).data;
        if (old.published) post.published = String(old.published);
      } catch { /* okunamazsa yeni damga kalir */ }
    }
    const md = frontmatterOf(post);
    // Tasima/yeniden adlandirma: eski kaynak + URETILMIS ciktiyi (sayfa + kart) kaldir.
    const moved = existing && existing.file !== target;
    if (moved) {
      fs.rmSync(existing.file);
      removeGenerated(existing.type, origSlug);
    }
    fs.writeFileSync(target, md, "utf8");
    const build = await runBuild();
    // Kalicilik: eski kaynak tasindiysa GitHub'dan sil, yeniyi yaz.
    if (moved) await persistRemove(existing.file, `panel: tasi/yeniden-adlandir ${origSlug}`);
    const synced = await persistPut(target, md, `panel: ${post.draft ? "taslak" : "yayin"} ${slug}`);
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
      // Panelden uretilmis (markdown kaynakli) post.
      fs.rmSync(hit.file);
      removeGenerated(hit.type, seg[1]);        // site sayfasi + /news/ grid karti
      const build = await runBuild();
      const synced = await persistRemove(hit.file, `panel: sil ${seg[1]}`);
      return json(res, 200, { ok: build.ok, log: build.log, synced });
    }
    // Markdown kaynagi yok -> eski (WordPress) post: statik sayfayi kaldir.
    const legacy = deleteLegacy(seg[1]);
    if (!legacy) return json(res, 404, { error: "Post not found" });
    const build = await runBuild();
    const synced = await persistRemove(legacy.pageFile, `panel: sil (legacy) ${seg[1]}`);
    return json(res, 200, { ok: build.ok, log: build.log, synced });
  }

  // POST /api/preview
  if (req.method === "POST" && seg[0] === "preview") {
    const post = await jsonBody(req, 5 * 1024 * 1024);
    const type = getType(post.category);
    const slug = isSafeSlug(String(post.slug || "")) ? post.slug : "onizleme";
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
    const safe = path.basename(String(filename || "gorsel"))
      .toLowerCase().replace(/[^a-z0-9.\-_]/g, "-").replace(/-+/g, "-")
      .replace(/^[.\-]+/, "").slice(0, 80) || "gorsel.webp";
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
    // Kalicilik: gorseli de GitHub'a yaz (yoksa redeploy'da kaybolur, post'ta
    // kirik gorsel kalir). Binary -> putFile Buffer'i base64'ler.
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

  // onizleme: gercek derinlikte servis edilir, goreli yollar cozulsun
  for (const t of Object.values(TYPES)) {
    const p = `/site/${underType(t, "__onizleme__")}/`;
    if (url.pathname === p || url.pathname === p + "index.html") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
      });
      res.end(previews.get(t.key) ?? "<h1>Henuz onizleme yok</h1>");
      return;
    }
  }

  // Panel yonetim arayuzu /admin altinda (site kok'u kaplamasin diye).
  if (url.pathname === "/admin") return redirect(res, "/admin/");
  if (url.pathname.startsWith("/admin/")) {
    let rel = url.pathname.slice("/admin".length);   // "/", "/app.js", ...
    if (rel === "/") rel = "/index.html";
    const f = safeJoin(PANEL, rel);
    if (!f) { res.writeHead(403); res.end("403"); return; }
    if (rel === "/index.html") {
      // Varlik adreslerine yapi kimligi ekle -> eski cache'li kopya kullanilmaz.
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
      // Modul importlari da sürumlenir: builder.js yenilense bile icindeki
      // "/lib/blocks.js" eski cache'ten gelebiliyordu.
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

  // Panel'in paylasilan lib modulleri
  if (url.pathname.startsWith("/lib/")) {
    const f = safeJoin(path.join(ROOT, "tools", "lib"), url.pathname.slice("/lib".length));
    if (!f) { res.writeHead(403); res.end("403"); return; }
    return serveFile(res, f);
  }

  // /site/ de calismaya devam eder: panel'in urettigi baglantilar (onizleme,
  // yayinlanan post, kapak/logo thumbnail'leri) bu onek'i kullanir.
  if (url.pathname.startsWith("/site/")) {
    const rel = url.pathname.slice("/site".length);
    if (path.extname(rel)) {
      const f = safeJoin(SITE, rel);
      if (!f) { res.writeHead(403); res.end("403"); return; }
      return serveFile(res, f);
    }
    // Panel baglantilari ADRES bicimindedir (/site/<slug>/); dosya artik
    // kategori klasorunde durdugu icin cevrimi paths.js yapar.
    for (const cand of fileCandidates(rel)) {
      const f = safeJoin(SITE, cand);
      if (f && fs.existsSync(f)) return serveFile(res, f);
    }
    return serveFile(res, safeJoin(SITE, path.join(rel, "index.html")) || SITE);
  }

  // DIGER HER SEY = canli site. ADRES DEGISMEZ: dosyalar site/news,
  // site/projects, site/solutions, site/forms altinda toplu dursa da istek
  // kanonik URL'den gelir ve paths.js onu dogru dosyaya cevirir.
  // Varliklarda (uzantili istekler) eski davranis aynen gecerli.
  if (path.extname(url.pathname)) {
    const f = safeJoin(SITE, url.pathname);
    if (!f) { res.writeHead(403); res.end("403"); return; }
    return serveFile(res, f);
  }
  // Klasor adiyla gelen ikinci adres (/news/<slug>/) kanonige yonlenir.
  // 301 (kalici): arama motoru tek adres gorsun, deger kanonikte toplansin.
  const canon = canonicalRedirect(url.pathname);
  if (canon) { res.writeHead(301, { Location: canon }); return res.end(); }
  for (const cand of fileCandidates(url.pathname)) {
    const f = safeJoin(SITE, cand);
    if (f && fs.existsSync(f)) return serveFile(res, f);
  }
  serveFile(res, safeJoin(SITE, path.join(url.pathname, "index.html")) || SITE);
});

// Host: Railway/host'ta (PUBLIC_URL verilince) tum arabirimlere (0.0.0.0) bagla,
// yoksa lokalde yalniz 127.0.0.1 (LAN'a acilmasin).
const HOST = process.env.PUBLIC_URL ? "0.0.0.0" : "127.0.0.1";
server.listen(PORT, HOST, () => {
  console.log(`\n  Panel : ${BASE}/admin/`);
  console.log(`  Site  : ${BASE}/`);
  console.log(`  Giris : GitHub OAuth`);
  if (AUTH_READY) {
    console.log(`  Yetki : ${ALLOWED.map((u) => u.login).join(", ")}`);
  } else {
    console.log(`\n  !! GitHub OAuth yapilandirilmamis - giris KAPALI.`);
    console.log(`     tools/lib/oauth.local.example.js -> oauth.local.js kopyala,`);
    console.log(`     callback URL: ${REDIRECT_URI}`);
  }
  console.log("");
});
