// Panel logic. No framework.
//
// The back-end is swappable: local mode uses tools/dev-server.js, production
// uses the GitHub API. All calls go through api.*, so that is the only place
// that needs to change.

import { slugify, isSafeSlug } from "/lib/slug.js";

const $ = (id) => document.getElementById(id);

// Session is stored in an httpOnly cookie: JavaScript cannot access it, so it
// cannot be stolen via XSS. No token management here — the browser sends the
// cookie automatically.
const SAME_ORIGIN = { credentials: "same-origin" };

const api = {
  async get(p) { return handle(await fetch(p, { ...SAME_ORIGIN })); },
  async post(p, b) {
    return handle(await fetch(p, {
      ...SAME_ORIGIN,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
    }));
  },
  async del(p) {
    return handle(await fetch(p, { ...SAME_ORIGIN, method: "DELETE" }));
  },
};

async function handle(res) {
  const data = await res.json().catch(() => ({ error: "Could not read response" }));
  if (res.status === 401) {
    showLogin("Session expired, please sign in again.");
    throw new Error(data.error || "Session invalid");
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

let posts = [];
let editable = new Set();
let current = null;          // slug being edited; null for new content
let categories = [];

// ---------- notification ----------
let toastTimer;
function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg;
  t.className = `toast ${kind}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}

// ---------- login ----------
function showLogin(message) {
  $("app").hidden = true;
  $("login").hidden = false;
  const err = $("login-error");
  if (message) { err.textContent = message; err.hidden = false; }
  else { err.hidden = true; }
}

async function boot() {
  // If /api/callback fails it redirects back to the login screen with ?error=...
  const err = new URLSearchParams(location.search).get("error");
  if (err) {
    $("login-error").textContent = err;
    $("login-error").hidden = false;
    history.replaceState(null, "", location.pathname);   // clean up the address bar
  }

  let cfg;
  try {
    cfg = await fetch("/api/config", SAME_ORIGIN).then((r) => r.json());
    categories = cfg.categories;
  } catch {
    $("login-hint").textContent =
      "Could not reach the server. In the terminal: node tools/dev-server.js";
    $("btn-login").removeAttribute("href");
    return;
  }

  if (!cfg.authReady) {
    $("login-hint").textContent =
      "GitHub OAuth is not configured: copy tools/lib/oauth.local.example.js "
      + "to oauth.local.js and fill it in.";
    $("btn-login").removeAttribute("href");
    return;
  }
  $("login-hint").textContent =
    "Local mode: writes to content/ and runs the build.";

  // Skip login if the cookie is still valid.
  //
  // Intentionally using plain fetch, NOT api.get: api.get's 401 handler shows
  // a "session expired" warning. This is a probe — on the first visit there is
  // no session yet, and that should not look like an error to the user.
  try {
    const r = await fetch("/api/user", SAME_ORIGIN);
    if (r.ok) return enterApp(await r.json());
  } catch { /* could not reach server: stay on login screen */ }
}

function fillCategorySelects() {
  const f = $("f-cat");
  f.textContent = "";
  for (const c of categories) {
    const o = document.createElement("option");
    o.value = c.key;
    o.textContent = c.label;
    f.append(o);
  }
  const filter = $("filter-cat");
  filter.textContent = "";
  const all = document.createElement("option");
  all.value = "";
  all.textContent = "All categories";
  filter.append(all);
  for (const c of categories) {
    const o = document.createElement("option");
    o.value = c.key;
    o.textContent = c.label;
    filter.append(o);
  }
}

function enterApp(user) {
  $("login").hidden = true;
  $("app").hidden = false;
  const label = user.name || user.login || "?";
  $("username").textContent = label;
  $("avatar").textContent = label.charAt(0).toUpperCase();
  fillCategorySelects();
  syncNewButton();
  updateCatHint();
  loadList();
  // Resume where you left off after a page refresh: return to the last open editor state if any.
  const last = window.XBuilder?.readLast?.();
  if (last && last.draftId) window.XPanel.showBuilderArchive(last.draftId);
  else if (last && (last.slug || last.cat)) window.XPanel.showBuilder(last.slug, last.cat);
}

$("btn-logout").onclick = async () => {
  try { await api.post("/api/logout", {}); } catch { /* ignore */ }
  location.href = "/admin/";    // cookie sunucuda silindi
};

function updateCatHint() {
  const key = $("f-cat").value;
  $("cat-hint").textContent = key === "projects"
    ? "Projects use the Elementor template (Xperiences pages)."
    : "Blog posts use the blog template.";
}
$("f-cat").onchange = updateCatHint;
$("filter-cat").onchange = () => { syncNewButton(); renderList(); };

// ---------- list ----------
async function loadList() {
  try {
    const data = await api.get("/api/posts");
    posts = data.posts;
    editable = new Set(data.editable);
    renderList();
  } catch (e) {
    toast(`Could not load list: ${e.message}`, "err");
  }
}

// News sitePath is EMPTY (at the site root: /<slug>/), projects use
// 'xperiences'. Joining without dropping the empty part would produce '//slug/'.
const sitePathOf = (key) => categories.find((c) => c.key === key)?.sitePath ?? "";
const underCat = (key, ...rest) => [sitePathOf(key), ...rest].filter(Boolean).join("/");
const labelOf = (key) => categories.find((c) => c.key === key)?.label ?? key;

// Cover path can arrive in three forms: a full URL (old WordPress content
// reads og:image as an absolute URL), a root-absolute path ('/wp-content/...'),
// or a legacy export relative path ('../../wp-content/...'). Convert all of
// them to the path served under /site/.
function mediaUrl(cover) {
  if (!cover) return null;
  if (/^https?:\/\//i.test(cover)) return cover;
  return `/site/${String(cover).replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "")}`;
}

// Section label view (e.g. "customer-success"): filters by the sections tag on
// the post, not by category -> Blog and Projects CS entries appear together.
let sectionFilter = "";

function renderList() {
  const q = $("search").value.trim().toLowerCase();
  const cat = $("filter-cat").value;
  const shown = posts.filter((p) =>
    (!q || (p.title || "").toLowerCase().includes(q))
    && (!cat || p.category === cat)
    && (!sectionFilter || (Array.isArray(p.sections) && p.sections.includes(sectionFilter))));
  const filtered = q || cat || sectionFilter;
  $("count").textContent = `(${shown.length}${filtered ? ` / ${posts.length}` : ""})`;

  const list = $("list");
  list.textContent = "";
  for (const p of shown.slice(0, 300)) {
    const canEdit = p.draft || editable.has(p.slug);
    const row = document.createElement("div");
    row.className = "item";

    const thumb = document.createElement("div");
    thumb.className = "item-thumb";
    const curl = mediaUrl(p.cover);
    if (curl) thumb.style.backgroundImage = `url("${curl.replace(/"/g, "")}")`;

    const mid = document.createElement("div");
    const h = document.createElement("h3");
    h.textContent = p.title || p.slug;
    const meta = document.createElement("div");
    meta.className = "meta";
    const tag = document.createElement("span");
    tag.className = `tag ${p.draft ? "tag-draft" : p.source === "new" ? "tag-new" : "tag-legacy"}`;
    tag.textContent = p.draft ? "draft" : p.source === "new" ? "panel" : "wordpress";
    const catTag = document.createElement("span");
    catTag.className = "tag tag-cat";
    catTag.textContent = labelOf(p.category);
    const date = document.createElement("span");
    date.textContent = (p.date || "").slice(0, 10);
    const slug = document.createElement("span");
    slug.textContent = p.slug;
    meta.append(tag, catTag, date, slug);
    mid.append(h, meta);
    const teaser = (p.teaser || p.description || "").trim();
    if (teaser) {
      const tz = document.createElement("p");
      tz.className = "item-teaser muted";
      tz.textContent = teaser.length > 140 ? teaser.slice(0, 140) + "…" : teaser;
      mid.append(tz);
    }

    const actions = document.createElement("div");
    actions.className = "actions row";
    const view = document.createElement("a");
    view.className = "btn btn-ghost";
    view.textContent = "View";
    view.target = "_blank";
    view.rel = "noopener";
    view.href = p.draft ? "#" : `/site/${underCat(p.category, p.slug)}/`;
    if (p.draft) view.setAttribute("aria-disabled", "true");
    actions.append(view);

    if (canEdit) {
      const edit = document.createElement("button");
      edit.className = "btn";
      edit.textContent = "Edit";
      edit.onclick = () => window.XPanel.showBuilder(p.slug);
      const del = document.createElement("button");
      del.className = "btn btn-ghost";
      del.textContent = "Delete";
      del.onclick = () => askDelete(p);
      actions.append(edit, del);
    } else {
      // Old (WordPress) posts cannot be edited but CAN be deleted.
      const note = document.createElement("span");
      note.className = "muted";
      note.style.fontSize = "12px";
      note.textContent = "not editable";
      note.title = "Post from WordPress; no markdown source.";
      const del = document.createElement("button");
      del.className = "btn btn-ghost";
      del.textContent = "Delete";
      del.onclick = () => askDelete(p);
      actions.append(note, del);
    }

    row.append(thumb, mid, actions);
    list.append(row);
  }

  if (!shown.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No results.";
    list.append(empty);
  }
}

$("search").oninput = renderList;
// New content opens in whichever category the list is currently showing
// ("New Project" in the Projects list, "New Solution" in Solutions);
// previously everything opened as a Blog post.
function newLabelFor(key) {
  if (key === "projects") return "+ New Project";
  if (key === "solutions") return "+ New Solution";
  return "+ New Blog Post";
}
function syncNewButton() {
  const key = $("filter-cat").value;              // "" = all categories
  $("btn-new").textContent = newLabelFor(key);
  $("btn-new").dataset.cat = key || "news";
}
$("btn-new").onclick = () => {
  const cat = $("btn-new").dataset.cat || "news";
  window.XPanel.showBuilder(null, cat);
};
$("btn-back").onclick = () => showView("list");

// ---------- left menu (WordPress-style) ----------
// Only working targets exist here (F22): news/projects filter the list,
// "new" opens the editor. Dashboard/Media will be added in their own blocks.
function setActiveNav(nav) {
  for (const b of document.querySelectorAll(".wp-nav-item")) {
    b.classList.toggle("active", b.dataset.nav === nav);
  }
}
for (const b of document.querySelectorAll(".wp-nav-item")) {
  b.onclick = () => {
    const nav = b.dataset.nav;
    document.body.classList.remove("nav-open");    // close the menu on narrow screens
    if (nav === "new") { setActiveNav("new"); window.XPanel.showBuilder(); return; }
    // Project creation: same builder, category fixed to Projects (no Blog categories).
    if (nav === "new-project") {
      setActiveNav("new-project");
      window.XPanel.showBuilder(null, "projects");
      return;
    }
    if (nav === "new-solution") {
      setActiveNav("new-solution");
      window.XPanel.showBuilder(null, "solutions");
      return;
    }
    if (nav === "archive") { window.XPanel.showArchive(); return; }
    if (nav === "customer-success") {
      // Section view: category does not matter (Blog+Projects), filter by sections.
      sectionFilter = "customer-success";
      $("filter-cat").value = "";
      syncNewButton();
      setActiveNav(nav);
      showView("list");
      renderList();
      return;
    }
    sectionFilter = "";                            // normal category view
    $("filter-cat").value = nav;
    syncNewButton();
    setActiveNav(nav);
    showView("list");
    renderList();
  };
}

// builder.js manages panel views through this small bridge.
window.XPanel = {
  showList() {
    sectionFilter = "";
    setActiveNav("");
    window.XBuilder?.clearLast?.();        // "resume where you left off" ends on return to list
    showView("list");
  },
  showBuilder(slug, category) {
    if (!slug) {
      setActiveNav(category === "projects" ? "new-project"
        : category === "solutions" ? "new-solution" : "new");
    }
    showView("builder");
    window.XBuilder?.open(slug, category);
  },
  showBuilderArchive(id) { setActiveNav("new"); showView("builder"); window.XBuilder?.openArchive(id); },
  showArchive() { setActiveNav("archive"); showView("archive"); window.XBuilder?.renderArchive(); },
  toast,
};

// hamburger: open/close the left menu on narrow screens
$("nav-toggle").onclick = () => {
  const open = document.body.classList.toggle("nav-open");
  $("nav-toggle").setAttribute("aria-expanded", String(open));
};

function showView(which) {
  $("view-list").hidden = which !== "list";
  $("view-editor").hidden = which !== "editor";
  $("view-builder").hidden = which !== "builder";
  $("view-archive").hidden = which !== "archive";
  if (which === "list") loadList();
}

// ---------- editor (markdown) ----------
function setCoverType(type) {
  $("cover-image").hidden = type !== "image";
  $("cover-video").hidden = type !== "video";
  if (type === "none") { $("f-cover").value = ""; $("f-video").value = ""; }
  if (type === "image") $("f-video").value = "";
  if (type === "video") $("f-cover").value = "";
}
for (const r of document.querySelectorAll('input[name="covertype"]')) {
  r.onchange = () => setCoverType(r.value);
}

async function openEditor(slug) {
  current = slug;
  $("editor-heading").textContent = slug ? "Edit post" : "New post";
  $("progress").hidden = true;
  $("cover-thumb").hidden = true;
  $("cover-status").textContent = "";
  $("cover-status").className = "status";
  $("logo-thumb").hidden = true;
  $("logo-status").textContent = "";
  $("gallery-status").textContent = "";

  if (slug) {
    try {
      const { data, body, category } = await api.get(`/api/posts/${slug}`);
      if (category) $("f-cat").value = category;
      $("f-title").value = data.title ?? "";
      $("f-slug").value = slug;
      $("f-desc").value = data.description ?? "";
      $("f-date").value = String(data.date ?? "").slice(0, 10);
      $("f-cover").value = data.cover ?? "";
      if (data.coverWidth) $("f-cover").dataset.w = data.coverWidth;
      else delete $("f-cover").dataset.w;
      if (data.coverHeight) $("f-cover").dataset.h = data.coverHeight;
      else delete $("f-cover").dataset.h;
      $("f-video").value = data.video ?? "";
      $("f-body").value = body ?? "";
      const type = data.video ? "video" : data.cover ? "image" : "none";
      document.querySelector(`input[name="covertype"][value="${type}"]`).checked = true;
      setCoverType(type);
      const t = mediaUrl(data.cover);
      if (t) {
        $("cover-thumb").src = t;
        $("cover-thumb").hidden = false;
      }
      setSections(data.sections);
      $("f-logo").value = data.logo ?? "";
      const lt = mediaUrl(data.logo);
      if (lt) { $("logo-thumb").src = lt; $("logo-thumb").hidden = false; }
      galleryPaths = data.gallery
        ? String(data.gallery).split(",").map((s) => s.trim()).filter(Boolean) : [];
      drawGallery();
    } catch (e) {
      toast(e.message, "err");
      return;
    }
  } else {
    for (const id of ["f-title", "f-slug", "f-desc", "f-cover", "f-video", "f-body", "f-logo"]) {
      $(id).value = "";
    }
    delete $("f-cover").dataset.w;
    delete $("f-cover").dataset.h;
    setSections("");
    galleryPaths = [];
    drawGallery();
    $("f-date").value = new Date().toISOString().slice(0, 10);
    document.querySelector('input[name="covertype"][value="image"]').checked = true;
    setCoverType("image");
  }
  updateDesc();
  updateSlugPreview();
  updateBodyStats();
  showView("editor");
  $("f-title").focus();
}

// slug: auto-generated from title, manually editable
let slugTouched = false;
$("f-slug").oninput = () => { slugTouched = true; updateSlugPreview(); };
$("f-title").oninput = () => {
  if (!slugTouched && !current) $("f-slug").value = slugify($("f-title").value);
  updateSlugPreview();
};
$("btn-reslug").onclick = () => {
  $("f-slug").value = slugify($("f-title").value);
  slugTouched = false;
  updateSlugPreview();
};

function updateSlugPreview() {
  const s = $("f-slug").value;
  const ok = isSafeSlug(s);
  $("slug-preview").textContent = s
    ? (ok ? `xr-masters.com/${underCat($("f-cat").value, s)}/`
      : "Invalid slug: only a-z, 0-9 and hyphens")
    : "";
  $("slug-preview").className = ok || !s ? "muted" : "warn";
}

$("f-desc").oninput = updateDesc;
function updateDesc() {
  const n = $("f-desc").value.length;
  $("desc-count").textContent = n;
  $("desc-warn").textContent = n > 160 ? "— Google may truncate" : "";
}

// ---------- markdown toolbar ----------
const body = () => $("f-body");

// Wrap selection: **bold**. If already wrapped, remove it (toggle).
function wrap(mark) {
  const ta = body();
  const [s, e] = [ta.selectionStart, ta.selectionEnd];
  const sel = ta.value.slice(s, e);
  const n = mark.length;
  if (sel.startsWith(mark) && sel.endsWith(mark) && sel.length > 2 * n) {
    ta.setRangeText(sel.slice(n, -n), s, e, "select");
  } else {
    ta.setRangeText(mark + (sel || "text") + mark, s, e,
      sel ? "select" : "end");
  }
  ta.focus();
}

// Prefix goes at the START OF THE LINE, not at the cursor: inserting '## '
// mid-sentence does not create a markdown heading. Applied to all selected
// lines; if all already have the prefix it is removed (toggle).
function prefix(mark) {
  const ta = body();
  const v = ta.value;
  const from = v.lastIndexOf("\n", ta.selectionStart - 1) + 1;
  let to = v.indexOf("\n", ta.selectionEnd);
  if (to === -1) to = v.length;

  const lines = v.slice(from, to).split("\n");
  const all = lines.every((l) => l.startsWith(mark));
  const out = lines
    .map((l) => (all ? l.slice(mark.length) : mark + l.replace(/^[-*>#\d.]+\s*/, "")))
    .join("\n");

  ta.setRangeText(out, from, to, "select");
  ta.focus();
}

function insert(text, { select } = {}) {
  const ta = body();
  const [s, e] = [ta.selectionStart, ta.selectionEnd];
  ta.setRangeText(text, s, e, select ? "select" : "end");
  ta.focus();
}

function link() {
  const ta = body();
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
  insert(`[${sel || "link text"}](https://)`);
}

function image() {
  const ta = body();
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
  // If a cover has been uploaded, suggest its path; otherwise leave empty.
  const src = $("f-cover").value.trim();
  insert(`![${sel || "image description"}](${src ? "/" + src.replace(/^\/+/, "") : ""})`);
}

// WordPress "Add Media": upload an image and insert it as markdown at the cursor.
$("f-media-file").onchange = async () => {
  const file = $("f-media-file").files[0];
  if (!file) return;
  try {
    toast("Uploading image...");
    const { path } = await uploadShrunk(file);
    insert(`\n\n![image description](/${path})\n\n`);
    updateBodyStats();
    scheduleLive();
    toast("Image inserted", "ok");
  } catch (e) {
    toast(e.message, "err");
  }
  $("f-media-file").value = "";
};

// Fixed body skeleton (T0): intro, video, text, image, text.
// Gallery comes from a separate field, so it is not in the skeleton.
const BODY_SKELETON = `## Introduction

Introduction text here...

https://www.youtube.com/watch?v=VIDEO_ID

More text...

![image description](/assets/blog/...)

Closing text...
`;

for (const b of document.querySelectorAll(".md-tools button")) {
  b.onclick = (e) => {
    e.preventDefault();
    if (b.dataset.wrap) return wrap(b.dataset.wrap);
    if (b.dataset.prefix) return prefix(b.dataset.prefix);
    if (b.dataset.md === "link") return link();
    if (b.dataset.md === "image") return image();
    if (b.dataset.md === "hr") return insert("\n\n---\n\n");
    if (b.dataset.md === "media") return $("f-media-file").click();
    if (b.dataset.md === "video") {
      const url = prompt("YouTube or Vimeo link:");
      if (url && url.trim()) { insert(`\n\n${url.trim()}\n\n`); updateBodyStats(); scheduleLive(); }
      return;
    }
    if (b.dataset.md === "skeleton") {
      insert(BODY_SKELETON);
      updateBodyStats();
      scheduleLive();
    }
  };
}

// ---------- live preview (Visual) ----------
// Shows the real render.js output (full page template) in an iframe; sends to
// /api/preview while typing and refreshes. Debounced: fires on pause, not on
// every keystroke.
let liveOn = false;
let liveTimer;

$("btn-live").onclick = () => {
  liveOn = !liveOn;
  $("live-frame").hidden = !liveOn;
  $("btn-live").classList.toggle("btn-primary", liveOn);
  if (liveOn) refreshLive();
  else $("live-frame").src = "about:blank";
};

function scheduleLive() {
  if (!liveOn) return;
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refreshLive, 600);
}

async function refreshLive() {
  if (!liveOn) return;
  try {
    const r = await api.post("/api/preview", previewPayload());
    $("live-frame").src = `${r.href}?t=${Date.now()}`;
  } catch { /* content is incomplete / server is down: wait silently */ }
}

// Every change in the editor refreshes the live preview (when it is open).
$("view-editor").addEventListener("input", scheduleLive);
$("view-editor").addEventListener("change", scheduleLive);

// keyboard shortcuts
body().addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "b") { e.preventDefault(); wrap("**"); }
  else if (k === "i") { e.preventDefault(); wrap("*"); }
  else if (k === "k") { e.preventDefault(); link(); }
});

// word / character counter
function updateBodyStats() {
  const v = body().value;
  const words = v.trim() ? v.trim().split(/\s+/).length : 0;
  $("body-words").textContent = words.toLocaleString("en-US");
  $("body-chars").textContent = v.length.toLocaleString("en-US");
}
body().addEventListener("input", updateBodyStats);

// ---------- image: resize in the browser ----------
$("f-file").onchange = async () => {
  const file = $("f-file").files[0];
  if (!file) return;
  const st = $("cover-status");
  st.className = "status";
  st.textContent = "Resizing...";
  try {
    const { dataUrl, w, h, bytes } = await shrink(file, 1920);
    st.textContent = `Uploading... (${w}x${h}, ${(bytes / 1024).toFixed(0)} KB)`;
    const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
    const r = await api.post("/api/media", { filename: name, dataUrl });
    $("f-cover").value = r.path;
    // Store dimensions: needed for og:image dimensions and for img
    // width/height on the /news/ card (without them the page jumps on load).
    $("f-cover").dataset.w = w;
    $("f-cover").dataset.h = h;
    $("cover-thumb").src = `/site/${r.path}`;
    $("cover-thumb").hidden = false;
    st.className = "status ok";
    st.textContent = `Uploaded: ${r.path} (${(r.bytes / 1024).toFixed(0)} KB)`;
  } catch (e) {
    st.className = "status err";
    st.textContent = e.message;
  }
};

// ---------- logo + gallery: same shrink + /api/media path as cover ----------
async function uploadShrunk(file) {
  const { dataUrl, w, h, bytes } = await shrink(file, 1920);
  const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
  const r = await api.post("/api/media", { filename: name, dataUrl });
  return { path: r.path, w, h, bytes: r.bytes };
}

$("f-logo-file").onchange = async () => {
  const file = $("f-logo-file").files[0];
  if (!file) return;
  const st = $("logo-status");
  st.className = "status";
  st.textContent = "Uploading...";
  try {
    const { path, bytes } = await uploadShrunk(file);
    $("f-logo").value = path;
    $("logo-thumb").src = `/site/${path}`;
    $("logo-thumb").hidden = false;
    st.className = "status ok";
    st.textContent = `Uploaded: ${path} (${(bytes / 1024).toFixed(0)} KB)`;
  } catch (e) {
    st.className = "status err";
    st.textContent = e.message;
  }
};

// Gallery paths are kept in separate state; collect() joins them with commas (F16).
let galleryPaths = [];

function drawGallery() {
  const box = $("gallery-list");
  box.textContent = "";
  galleryPaths.forEach((p, i) => {
    const fig = document.createElement("div");
    fig.className = "gallery-item";
    const img = document.createElement("img");
    img.src = mediaUrl(p);
    fig.append(img);
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "gallery-remove";
    rm.textContent = "×";
    rm.title = "Remove";
    rm.onclick = () => { galleryPaths.splice(i, 1); drawGallery(); };
    fig.append(rm);
    box.append(fig);
  });
}

$("f-gallery-file").onchange = async () => {
  const files = [...$("f-gallery-file").files];
  if (!files.length) return;
  const st = $("gallery-status");
  st.className = "status";
  for (let i = 0; i < files.length; i++) {
    st.textContent = `Uploading... (${i + 1}/${files.length})`;
    try {
      galleryPaths.push((await uploadShrunk(files[i])).path);
      drawGallery();
    } catch (e) {
      st.className = "status err";
      st.textContent = e.message;
      return;
    }
  }
  st.className = "status ok";
  st.textContent = `${files.length} images inserted.`;
  $("f-gallery-file").value = "";
};

// Check section checkboxes from a comma-separated string.
function setSections(value) {
  const set = new Set(String(value || "").split(",").map((s) => s.trim()));
  for (const c of document.querySelectorAll('input[name="section"]')) {
    c.checked = set.has(c.value);
  }
}

// resize with canvas + convert to WebP
function shrink(file, maxSide) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("This is not an image. For video, use a YouTube/Vimeo link."));
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width: w, height: h } = img;
      if (Math.max(w, h) > maxSide) {
        const k = maxSide / Math.max(w, h);
        w = Math.round(w * k);
        h = Math.round(h * k);
      }
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      const dataUrl = c.toDataURL("image/webp", 0.85);
      const bytes = Math.round((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75);
      resolve({ dataUrl, w, h, bytes });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image."));
    };
    img.src = url;
  });
}

// ---------- form -> object ----------
// Raw read without validation. Live preview must work even on a half-filled
// form, so unlike collect() this does NOT throw (/api/preview fills in
// defaults for missing fields).
function previewPayload() {
  const type = document.querySelector('input[name="covertype"]:checked').value;
  const cover = type === "image" ? ($("f-cover").value.trim() || null) : null;
  const ds = $("f-cover").dataset;
  const sections = [...document.querySelectorAll('input[name="section"]:checked')]
    .map((c) => c.value).join(", ");
  return {
    category: $("f-cat").value,
    title: $("f-title").value.trim(),
    slug: $("f-slug").value.trim(),
    description: $("f-desc").value.trim(),
    date: $("f-date").value,
    cover,
    coverWidth: cover && ds.w ? Number(ds.w) : null,
    coverHeight: cover && ds.h ? Number(ds.h) : null,
    video: type === "video" ? ($("f-video").value.trim() || null) : null,
    sections,
    gallery: galleryPaths.join(", "),
    logo: $("f-logo").value.trim() || null,
    body: $("f-body").value,
  };
}

function collect(draft) {
  const p = previewPayload();
  const slug = p.slug || slugify($("f-title").value);
  if (!p.title) throw new Error("Title cannot be empty");
  if (!isSafeSlug(slug)) throw new Error("Invalid slug");
  if (!p.body.trim()) throw new Error("Content cannot be empty");
  if (!p.date) throw new Error("A date must be selected");
  return { ...p, slug, draft };
}

// ---------- preview ----------
$("btn-preview").onclick = async () => {
  try {
    const r = await api.post("/api/preview", collect(true));
    $("preview-frame").src = `${r.href}?t=${Date.now()}`;
    $("preview-open").href = r.href;
    $("preview").hidden = false;
  } catch (e) {
    toast(e.message, "err");
  }
};
$("preview-close").onclick = () => {
  $("preview").hidden = true;
  $("preview-frame").src = "about:blank";
};

// ---------- save / publish ----------
async function save(draft) {
  let post;
  try {
    post = collect(draft);
  } catch (e) {
    toast(e.message, "err");
    return;
  }
  const box = $("progress");
  const fill = $("bar-fill");
  const text = $("progress-text");
  $("result-link").hidden = true;
  box.hidden = false;
  fill.style.width = "25%";
  text.textContent = draft ? "Saving draft..." : "Writing file...";
  $("btn-publish").disabled = $("btn-draft").disabled = true;

  try {
    fill.style.width = "55%";
    text.textContent = "Building the site...";
    const r = await api.post("/api/posts", post);
    fill.style.width = "100%";
    if (!r.ok) throw new Error("Build error:\n" + (r.log || "").slice(-400));
    if (draft) {
      text.textContent = "Draft saved — not published to the site.";
      toast("Draft saved", "ok");
    } else {
      text.textContent = "Live!";
      const link = $("result-link");
      link.href = r.url;
      link.hidden = false;
      toast("Post published", "ok");
    }
    current = post.slug;
    setTimeout(() => { if (draft) box.hidden = true; }, 2500);
  } catch (e) {
    fill.style.width = "0";
    text.textContent = e.message;
    toast("Could not save", "err");
  } finally {
    $("btn-publish").disabled = $("btn-draft").disabled = false;
  }
}
$("btn-draft").onclick = () => save(true);
$("btn-publish").onclick = () => save(false);

// ---------- delete ----------
let pendingDelete = null;
function askDelete(p) {
  pendingDelete = p;
  $("confirm-title").textContent = "Delete this post?";
  $("confirm-text").textContent =
    `"${p.title || p.slug}" will be deleted. The markdown file and generated page are removed. `
    + "This cannot be undone.";
  $("confirm").hidden = false;
}
$("confirm-no").onclick = () => { $("confirm").hidden = true; pendingDelete = null; };
$("confirm-yes").onclick = async () => {
  if (!pendingDelete) return;
  $("confirm").hidden = true;
  try {
    await api.del(`/api/posts/${pendingDelete.slug}`);
    toast("Deleted", "ok");
    loadList();
  } catch (e) {
    toast(`Delete failed: ${e.message}`, "err");
  }
  pendingDelete = null;
};

boot();
