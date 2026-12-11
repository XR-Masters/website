// Visual page builder (block-builder) - client logic. No framework.
//
// Security: HTML is produced by /lib/blocks.js (shared, allowlist renderer).
// Only the EDITING shell lives here: selection, drag-and-drop, inline text
// editing, settings panel, undo/redo. Block data is a JSON tree; written to
// disk as JSON; publishing generates SAFE HTML using the same renderer (F4
// is preserved).

import {
  TYPES, CATEGORIES, STYLE_FIELDS, ADVANCED_FIELDS, defaultProps,
  renderBlock, pageCss,
} from "/lib/blocks.js";
import { slugify, isSafeSlug } from "/lib/slug.js";
import { solutionImage, solutionLayout } from "/lib/solution-hero.js";
import { sanitizeRich, richToText, FONT_CHOICES, SIZE_CHOICES } from "/lib/richtext.js";

const $ = (id) => document.getElementById(id);
const SAME = { credentials: "same-origin" };

// Types that accept block-level rich text (p/list tags). Others only accept
// inline markup (b/i/span) -> lists only make sense in these block types.
const isBlockLevel = (type) => type === "text" || type === "callout" || type === "list";

// Make block rendering on the canvas look identical to the published page: inject shared styles.
const styleEl = document.createElement("style");
styleEl.id = "xb-page-style";
styleEl.textContent = pageCss({ editor: true });   // editorde blok cerceveleri gorunur
document.head.appendChild(styleEl);

// ---------- state ----------
let page = { slug: "", title: "", blocks: [] };
let selId = null;
let past = [];
let future = [];
let editSnap = null;         // one-shot snapshot taken before a settings edit
let dirty = false;
let idSeq = 1;
let renderTimer;
let insertAt = null;         // insertion position selected with "+"
let animId = null;           // newly added/moved block: plays gravity animation once on render
let postsData = null;        // for blog/news list preview (fetched once)
let pendingTemplate = null;  // blocks coming from "New page" template selection
let currentDraftId = null;   // device-side auto-archive key (like an Outlook draft)
let openedSlug = null;
let openedCategory = null;   // category the post was opened from; sent as originalCategory
                             // so the server cannot mistake a same-slug post in
                             // another category for this one and move/delete it.
let openedRev = null;      // conflict guard: revision captured when the post was opened
                             // slug of the EXISTING post open in the editor (null for new posts).
                             // Sent as originalSlug on save: even if the slug/category changes,
                             // the server finds the old record and moves it (no duplicate).

const ARCH = "xb-arch:";
// Don't lose your work on a page refresh: the last open editor state
// (which post / which draft) is stored and the panel returns there on load.
const LAST = "xb-last";
function saveLast(v) { try { localStorage.setItem(LAST, JSON.stringify(v)); } catch { /* ignore */ } }
function clearLast() { try { localStorage.removeItem(LAST); } catch { /* ignore */ } }
function readLast() {
  try { return JSON.parse(localStorage.getItem(LAST) || "null"); } catch { return null; }
}
// Full snapshot of the form at this moment (suitable for archive/restore).
function snapshotDraft() {
  return {
    id: currentDraftId,
    category: $("bld-cat").value,
    title: $("bld-title").value,
    slug: $("bld-slug").value,
    teaser: $("bld-teaser").value,
    description: $("bld-desc").value,
    date: $("bld-date").value,
    cover: $("bld-cover").value,
    ...solutionHeroData(),
    logo: $("bld-logo").value,
    sections: [...document.querySelectorAll('input[name="bld-section"]:checked')].map((c) => c.value),
    blocks: page.blocks,
    updated: Date.now(),
  };
}
// Apply an archived draft to the form + canvas.
function applyDraft(d) {
  $("bld-cat").value = d.category || $("bld-cat").value;
  $("bld-title").value = d.title || "";
  $("bld-slug").value = d.slug || "";
  $("bld-teaser").value = d.teaser || "";
  $("bld-desc").value = d.description || "";
  $("bld-date").value = d.date || new Date().toISOString().slice(0, 10);
  $("bld-cover").value = d.cover || "";
  if (d.cover) { $("bld-cover-thumb").src = thumbUrl(d.cover); $("bld-cover-thumb").hidden = false; }
  $("bld-logo").value = d.logo || "";
  if (d.logo) { $("bld-logo-thumb").src = thumbUrl(d.logo); $("bld-logo-thumb").hidden = false; }
  const secs = new Set(d.sections || []);
  for (const c of document.querySelectorAll('input[name="bld-section"]')) c.checked = c.disabled || secs.has(c.value);
  page = { slug: d.slug || "", title: d.title || "", blocks: Array.isArray(d.blocks) ? d.blocks : [] };
  loadSolutionHero(d);
}
function removeDraft(id) { try { localStorage.removeItem(ARCH + id); } catch { /* ignore */ } }

// context passed to renderBlock (postlist uses this)
const bctx = () => (postsData ? { posts: postsData } : null);

const uid = () => "b" + Date.now().toString(36) + idSeq++;

function toast(msg, kind) { window.XPanel?.toast?.(msg, kind); }

// ---------- tree helpers (single-level nesting: page -> columns -> children) ----------
function eachArray(cb) {
  cb(page.blocks);
  for (const b of page.blocks) {
    if (b.type === "columns" && Array.isArray(b.props.children)) {
      for (const col of b.props.children) cb(col);
    }
  }
}
// find the array + index that contains the given id
function locate(id) {
  let hit = null;
  eachArray((arr) => { const i = arr.findIndex((b) => b.id === id); if (i >= 0) hit = { arr, idx: i, block: arr[i] }; });
  return hit;
}
const getSel = () => locate(selId)?.block || null;
// refresh all ids after a deep copy (including column children)
function reId(block) {
  block.id = uid();
  if (block.type === "columns" && Array.isArray(block.props.children)) {
    for (const col of block.props.children) for (const c of col) reId(c);
  }
  return block;
}
// adapt child arrays when the column count changes (without data loss)
function normalizeColumns(block) {
  const n = Number(block.props.cols) || 2;
  const ch = block.props.children || (block.props.children = []);
  while (ch.length < n) ch.push([]);
  while (ch.length > n) { const extra = ch.pop(); ch[ch.length - 1].push(...extra); }
}

// ---------- history (undo/redo) ----------
function pushHistory() {
  past.push(JSON.stringify(page));
  if (past.length > 60) past.shift();
  future = [];
}
function commitEdit() {
  if (editSnap != null) {
    past.push(editSnap);
    if (past.length > 60) past.shift();
    future = [];
    editSnap = null;
  }
  updateUndo();
}
function undo() {
  if (!past.length) return;
  future.push(JSON.stringify(page));
  page = JSON.parse(past.pop());
  $("bld-solution-template").value = solutionLayout(page.solutionLayout);
  selId = null; afterChange();
}
function redo() {
  if (!future.length) return;
  past.push(JSON.stringify(page));
  page = JSON.parse(future.pop());
  $("bld-solution-template").value = solutionLayout(page.solutionLayout);
  selId = null; afterChange();
}
function updateUndo() {
  $("bld-undo").disabled = !past.length;
  $("bld-redo").disabled = !future.length;
}

// ---------- block operations (tree-aware) ----------
function addBlock(type, arr, index) {
  // columns only at top level (no nested columns)
  if (type === "columns" && arr !== page.blocks) { arr = page.blocks; index = null; }
  pushHistory();
  const block = { id: uid(), type, props: defaultProps(type) };
  const i = (index == null) ? arr.length : Math.max(0, Math.min(index, arr.length));
  arr.splice(i, 0, block);
  selId = block.id;
  animId = block.id;
  afterChange();
}
function removeBlock(id) {
  const loc = locate(id);
  if (!loc) return;
  pushHistory();
  loc.arr.splice(loc.idx, 1);
  if (selId === id) selId = null;
  afterChange();
}
function duplicateBlock(id) {
  const loc = locate(id);
  if (!loc) return;
  pushHistory();
  const copy = reId(JSON.parse(JSON.stringify(loc.block)));
  loc.arr.splice(loc.idx + 1, 0, copy);
  selId = copy.id;
  animId = copy.id;
  afterChange();
}
function moveBlock(id, dir) {
  const loc = locate(id);
  if (!loc) return;
  const j = loc.idx + dir;
  if (j < 0 || j >= loc.arr.length) return;
  pushHistory();
  const [b] = loc.arr.splice(loc.idx, 1);
  loc.arr.splice(j, 0, b);
  animId = b.id;
  afterChange();
}
// move to a different array (column or top level)
function reorderTo(fromId, targetArr, index) {
  const loc = locate(fromId);
  if (!loc) return;
  if (loc.block.type === "columns" && targetArr !== page.blocks) return; // don't put a columns block inside a column
  pushHistory();
  let i = index;
  if (loc.arr === targetArr && i > loc.idx) i--;
  loc.arr.splice(loc.idx, 1);
  targetArr.splice(Math.max(0, Math.min(i, targetArr.length)), 0, loc.block);
  selId = loc.block.id;
  animId = loc.block.id;
  afterChange();
}

function afterChange() {
  renderCanvas();
  renderSettings();
  markDirty();
  updateUndo();
  if (selId) showDocTab("el");   // a block is selected/added -> switch to Element tab
  updateRtbar();
}

// ---------- drag ghost: a label that follows the cursor with a pendulum swing ----------
// The native ghost is hidden (transparent image); a floating label is appended to body
// instead. The RAF loop springs the label toward the cursor (lag); the distance the
// label lags behind the cursor = speed -> it tilts accordingly and swings back upright
// when the cursor stops (pendulum).
let ghost = null, ghostRAF = 0, ghTX = 0, ghTY = 0, ghX = 0, ghY = 0;
const GHOST_REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
const GHOST_EMPTY = new Image();
GHOST_EMPTY.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function startDragGhost(e, label) {
  try { e.dataTransfer.setDragImage(GHOST_EMPTY, 0, 0); } catch { /* some browsers do not support this */ }
  ghost = document.createElement("div");
  ghost.className = "bld-drag-ghost";
  ghost.textContent = label || "Element";
  document.body.appendChild(ghost);
  ghTX = ghX = e.clientX; ghTY = ghY = e.clientY;
  document.addEventListener("dragover", ghostTrack, true);
  if (!ghostRAF) ghostRAF = requestAnimationFrame(ghostLoop);
}
function ghostTrack(e) {
  if (e.clientX === 0 && e.clientY === 0) return;   // ignore the 0,0 that arrives at drop time
  ghTX = e.clientX; ghTY = e.clientY;
}
function ghostLoop() {
  if (!ghost) { ghostRAF = 0; return; }
  ghX += (ghTX - ghX) * 0.2;                         // spring toward cursor (lag -> swing)
  ghY += (ghTY - ghY) * 0.2;
  const swing = GHOST_REDUCE ? 0 : Math.max(-26, Math.min(26, (ghTX - ghX) * 0.8));
  ghost.style.transform = `translate(${ghX}px, ${ghY}px) translate(-50%, 2px) rotate(${swing}deg)`;
  ghostRAF = requestAnimationFrame(ghostLoop);
}
function endDragGhost() {
  document.removeEventListener("dragover", ghostTrack, true);
  if (ghostRAF) { cancelAnimationFrame(ghostRAF); ghostRAF = 0; }
  ghost?.remove(); ghost = null;
}

// ---------- palette ----------
function renderPalette(filter = "") {
  const box = $("bld-elements");
  box.textContent = "";
  const q = filter.trim().toLowerCase();
  for (const cat of CATEGORIES) {
    const types = Object.entries(TYPES).filter(([k, t]) =>
      !t.hidden && t.cat === cat.key && (!q || t.label.toLowerCase().includes(q) || k.includes(q)));
    if (!types.length) continue;
    const h = document.createElement("div");
    h.className = "bld-cat";
    h.textContent = cat.label;
    box.append(h);
    const grid = document.createElement("div");
    grid.className = "bld-cat-grid";
    for (const [k, t] of types) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "bld-el";
      b.draggable = true;
      b.title = t.label;
      const ic = document.createElement("span");
      ic.className = "bld-el-ic";
      ic.textContent = t.icon;
      const lb = document.createElement("span");
      lb.className = "bld-el-lb";
      lb.textContent = t.label;
      b.append(ic, lb);
      b.onclick = () => {
        let arr = page.blocks, idx = null;
        if (insertAt) { arr = insertAt.arr; idx = insertAt.index; }
        else if (selId) { const l = locate(selId); if (l) { arr = l.arr; idx = l.idx + 1; } }
        insertAt = null;
        addBlock(k, arr, idx);
      };
      b.ondragstart = (e) => {
        e.dataTransfer.setData("text/xb", "new:" + k);
        e.dataTransfer.effectAllowed = "copy";
        document.body.classList.add("bld-dragging");
        startDragGhost(e, t.label);
      };
      b.ondragend = () => { document.body.classList.remove("bld-dragging"); endDragGhost(); };
      grid.append(b);
    }
    box.append(grid);
  }
}

// ---------- canvas ----------
// --- SOLUTIONS: banner + 3 templates ------------------------------------
// Solutions pages do NOT stack blocks top-to-bottom like a blog; blocks stay
// where they were dragged on the canvas (n8n-style). Position is stored as
// props.pos = {x,y,w,h} in px relative to a 1200px design width; the
// published page converts this to percentages and stacks on narrow screens.
// Elements are THE SAME (no new block types added), only the layout is free.
const isSolution = () => $("bld-cat").value === "solutions";

// The blue banner (hero) at the VERY TOP of a published solutions page is
// also shown faintly on the canvas so the author can see how the page starts.
// This is NOT A BLOCK — it comes from the template, is not clickable or
// draggable; it is preview only.
const HERO_H = 230;

function heroPreview() {
  const el = document.createElement("div");
  el.className = "bld-hero-prev";
  el.dataset.layout = solutionLayout(page.solutionLayout);
  el.style.height = HERO_H + "px";
  const t = document.createElement("div");
  t.className = "bld-hero-title";
  t.contentEditable = "true";
  t.setAttribute("role", "textbox");
  t.setAttribute("aria-label", "Solution banner title");
  t.title = "Click to edit title";
  t.textContent = $("bld-title").value || "Page title";
  t.addEventListener("focus", () => {
    if (!$("bld-title").value.trim() && t.textContent === "Page title") t.textContent = "";
  });
  t.addEventListener("input", () => {
    $("bld-title").value = t.textContent;
    $("bld-title").dispatchEvent(new Event("input", { bubbles: true }));
  });
  t.addEventListener("blur", () => {
    if (!$("bld-title").value.trim()) t.textContent = "Page title";
  });
  t.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); t.blur(); }
  });

  // Title on top, summary directly below — same layout as the published banner.
  const text = document.createElement("div");
  text.className = "bld-hero-text";
  const sum = document.createElement("div");
  sum.className = "bld-hero-teaser";
  sum.textContent = heroTeaserText();
  text.append(t, sum);

  el.append(text, heroPhotoControl(), ...(el.dataset.layout === "showcase" ? [heroPhotoControl(true)] : []));
  syncHeroPhotos(el);
  return el;
}

// Summary in the banner: first the Teaser BLOCK, then the Teaser field on the
// right — same order as the published page (see render.js). If both are empty,
// a guiding placeholder is shown.
function heroTeaserText() {
  const t = page.blocks.find((b) => b && b.type === "teaser");
  const fromBlock = t && richToText(t.props.html != null ? t.props.html : (t.props.text || ""));
  return (fromBlock || $("bld-teaser").value || "").trim()
    || "Short summary — shown in the banner and on cards.";
}

function heroPhotoControl(secondary = false) {
  const img = document.createElement("div");
  img.className = "bld-hero-img";
  img.dataset.photo = secondary ? "secondary" : "primary";
  const placeholder = document.createElement("span");
  placeholder.className = "bld-hero-placeholder";
  placeholder.textContent = secondary ? "Second droplet" : "Banner photo";
  const photo = document.createElement("img");
  photo.alt = "";
  photo.hidden = true;
  const upload = document.createElement("button");
  upload.type = "button";
  upload.className = "bld-hero-upload";
  upload.onclick = (e) => {
    e.stopPropagation();
    $(secondary ? "bld-hero-secondary-file" : "bld-hero-file").click();
  };
  img.append(placeholder, photo, upload);
  return img;
}

function solutionHeroData() {
  return {
    solutionLayout: solutionLayout(page.solutionLayout),
    heroImage: solutionImage($("bld-hero-image").value),
    heroImageSecondary: solutionImage($("bld-hero-secondary").value),
  };
}

function loadSolutionHero(data) {
  page.solutionLayout = solutionLayout(data.solutionLayout);
  $("bld-hero-image").value = solutionImage(data.heroImage);
  $("bld-hero-secondary").value = solutionImage(data.heroImageSecondary);
}

function syncHeroPhotos(root = document) {
  const { heroImage, heroImageSecondary } = solutionHeroData();
  const primary = heroImage || solutionImage($("bld-cover").value);
  for (const box of root.querySelectorAll(".bld-hero-img")) {
    const secondary = box.dataset.photo === "secondary";
    const src = secondary ? heroImageSecondary : primary;
    const photo = box.querySelector("img");
    photo.hidden = !src;
    if (src) photo.src = thumbUrl(src);
    else photo.removeAttribute("src");
    box.querySelector(".bld-hero-placeholder").hidden = Boolean(src);
    box.querySelector("button").textContent = secondary ? "Second photo" : "Banner photo";
  }
  for (const [id, src] of [["bld-hero-image-thumb", heroImage], ["bld-hero-secondary-thumb", heroImageSecondary]]) {
    const thumb = $(id);
    thumb.hidden = !src;
    if (src) thumb.src = thumbUrl(src);
    else thumb.removeAttribute("src");
  }
}

$("bld-title").addEventListener("input", () => {
  const el = document.querySelector(".bld-hero-title");
  if (el && el !== document.activeElement) el.textContent = $("bld-title").value || "Page title";
});
for (const id of ["bld-cover", "bld-hero-image", "bld-hero-secondary"]) {
  $(id).addEventListener("input", () => {
    syncHeroPhotos();
    markDirty();
  });
}

function renderCanvas() {
  const c = $("bld-canvas");
  c.textContent = "";
  $("bld-hero-secondary-box").hidden = solutionLayout(page.solutionLayout) !== "showcase";
  // In Solutions, the blue banner at the TOP of the page stays as a preview
  // (title and cover photos are edited there). Blocks stack top-to-bottom LIKE A BLOG.
  if (isSolution()) c.append(heroPreview());
  if (!page.blocks.length) {
    const e = document.createElement("div");
    e.className = "bld-drop-hint";
    e.textContent = "Add elements by clicking or dragging them from the left.";
    c.append(e);
  }
  renderInto(page.blocks, c);
}

// render a block array into a DOM container with drop zones + shells (recursive: columns)
function renderInto(arr, el) {
  arr.forEach((block, i) => {
    el.append(dropZone(arr, i));
    el.append(blockShell(block, arr));
  });
  el.append(dropZone(arr, arr.length));
}

function dropZone(arr, index) {
  const active = insertAt && insertAt.arr === arr && insertAt.index === index;
  const d = document.createElement("div");
  d.className = "bld-drop" + (active ? " active" : "");
  const plus = document.createElement("button");
  plus.type = "button";
  plus.className = "bld-drop-plus";
  plus.textContent = "+";
  plus.title = "Add element here";
  plus.onclick = (e) => {
    e.stopPropagation();
    insertAt = active ? null : { arr, index };
    renderCanvas();
    if (insertAt) { $("bld-search").focus(); toast("Select an element from the left to add it"); }
  };
  d.append(plus);
  d.ondragover = (e) => { e.preventDefault(); e.stopPropagation(); d.classList.add("over"); };
  d.ondragleave = () => d.classList.remove("over");
  d.ondrop = (e) => { e.preventDefault(); d.classList.remove("over"); handleDrop(e, arr, index); };
  return d;
}

function handleDrop(e, arr, index) {
  e.stopPropagation();
  const data = e.dataTransfer.getData("text/xb");
  if (!data) return;
  if (data.startsWith("new:")) { insertAt = null; addBlock(data.slice(4), arr, index); }
  else if (data.startsWith("move:")) reorderTo(data.slice(5), arr, index);
}


function blockShell(block, arr) {
  const w = document.createElement("div");
  w.className = "bld-block" + (block.id === selId ? " sel" : "")
    + (block.id === animId ? " bld-gravity" : "");
  if (block.id === animId) animId = null;      // animation should fire only once per render
  w.dataset.id = block.id;
  w.draggable = true;
  // explicit dimensions are also applied to the wrapper (so handles stay on the edge)
  if (block.props.style && block.props.style.width) w.style.width = block.props.style.width + "px";
  if (block.props.style && block.props.style.height) w.style.height = block.props.style.height + "px";

  const inner = document.createElement("div");
  inner.className = "bld-block-inner";
  if (block.type === "columns") {
    // render columns as editable (each column is its own drop target)
    normalizeColumns(block);
    const cols = document.createElement("div");
    cols.className = "bld-cols bld-cols-" + block.props.children.length;
    for (const colArr of block.props.children) {
      const col = document.createElement("div");
      col.className = "bld-col";
      renderInto(colArr, col);
      if (!colArr.length) {
        const hint = document.createElement("div");
        hint.className = "bld-col-hint";
        hint.textContent = "Add element here";
        col.append(hint);
      }
      cols.append(col);
    }
    inner.append(cols);
  } else {
    inner.innerHTML = renderBlock(block, bctx());
  }
  w.append(inner);

  const lb = document.createElement("span");
  lb.className = "bld-block-lb";
  lb.textContent = TYPES[block.type]?.label || block.type;
  w.append(lb);

  const tb = document.createElement("div");
  tb.className = "bld-block-tb";
  tb.append(
    tbBtn("↑", "Move up", () => moveBlock(block.id, -1)),
    tbBtn("↓", "Move down", () => moveBlock(block.id, 1)),
    tbBtn("⇡", "Larger gap below", () => bumpGap(block, 8)),
    tbBtn("⇣", "Smaller gap below", () => bumpGap(block, -8)),
    tbBtn("⧉", "Duplicate", () => duplicateBlock(block.id)),
    tbBtn("🗑", "Delete", () => removeBlock(block.id)),
  );
  w.append(tb);

  // resize handles: enlarge/shrink from the edge/corner like a window
  if (block.type !== "columns") addResizeHandles(w, inner, block);

  w.onclick = (e) => { e.stopPropagation(); select(block.id); };

  // inline editing: blocks that carry text are edited directly on the canvas
  const t = TYPES[block.type];
  if (t && t.inlineEdit) {
    const el = inner.firstElementChild;
    if (el) {
      el.setAttribute("contenteditable", "true");
      el.classList.add("bld-editable");
      el.onkeydown = (e) => e.stopPropagation();   // prevent shortcuts from leaking to the canvas
      // Text SELECTION fix: disable block dragging while mouse-pressing inside
      // an editable, otherwise selecting text drags the whole block instead.
      // Re-enable dragging on mouse-up (handle/edge dragging still works).
      el.addEventListener("mousedown", () => {
        w.draggable = false;
        const restore = () => {
          w.draggable = true;
          document.removeEventListener("mouseup", restore);
        };
        document.addEventListener("mouseup", restore);
      });
      // Word-style formatting: pass innerHTML through a STRICT allowlist and
      // store as props.html. text/callout blocks can also accept block tags (p/list).
      const inlineOnly = !isBlockLevel(block.type);
      el.onfocus = () => {
        showRtbar(true);
        // Clicking a block that has not yet been edited (still has default text)
        // selects ALL the text; typing then replaces it directly without deleting
        // first. Apply after the click's cursor placement finishes (setTimeout 0).
        if (!block.props.html) setTimeout(() => {
          if (document.activeElement === el && !block.props.html && el.textContent) {
            const r = document.createRange();
            r.selectNodeContents(el);
            const s = window.getSelection();
            s.removeAllRanges(); s.addRange(r);
          }
        }, 0);
      };
      el.onblur = () => {
        const html = sanitizeRich(el.innerHTML, { inlineOnly });
        if (html !== (block.props.html || "")) {
          pushHistory();
          block.props.html = html;
          delete block.props.text;
          markDirty();
        }
      };
    }
  }

  w.ondragstart = (e) => {
    e.stopPropagation();
    e.dataTransfer.setData("text/xb", "move:" + block.id);
    e.dataTransfer.effectAllowed = "move";
    document.body.classList.add("bld-dragging");   // all drop targets become visible
    w.classList.add("bld-drag-src");                // dragged block fades out
    startDragGhost(e, TYPES[block.type]?.label || block.type);
  };
  w.ondragend = () => {
    document.body.classList.remove("bld-dragging");
    w.classList.remove("bld-drag-src");
    endDragGhost();
  };
  return w;
}

// Incrementally adjust the gap below a block (the space until the next block).
// gap = style.marginBottom; the CSS default on the published page is 10px
// (pageCss .xb-page>*), so the first click starts from that value. px() on
// the render side clamps to 0-400; 0 = blocks flush against each other.
function bumpGap(block, delta) {
  pushHistory();
  const cur = block.props.style.marginBottom ?? 10;
  block.props.style.marginBottom = Math.max(0, Math.min(400, cur + delta));
  markDirty();
  renderCanvas();
  renderSettings();
}

function tbBtn(txt, title, fn) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = txt;
  b.title = title;
  b.onclick = (e) => { e.stopPropagation(); fn(); };
  return b;
}

// Resize the selected block by dragging the right edge (width), bottom edge
// (height), or corner (both). Writes to props.style.width/height (styleString renders them).
function addResizeHandles(w, inner, block) {
  // Like a window: width and height are applied to the WRAPPER (w); handles are
  // on the edge of w, so they move with the sliding edge. This makes right
  // (width), bottom (height), and corner (both) work visually as expected.
  for (const dir of ["e", "s", "se"]) {
    const h = document.createElement("div");
    h.className = "bld-resize bld-resize-" + dir;
    h.draggable = false;
    h.title = "Drag to resize";
    h.onmousedown = (e) => {
      e.preventDefault(); e.stopPropagation();
      const rect = w.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY, sw = rect.width, sh = rect.height;
      const maxW = ($("bld-canvas").clientWidth || 1000) - 8;
      let pushed = false;
      const move = (ev) => {
        if (!pushed) { pushHistory(); pushed = true; }
        if (dir.includes("e")) {
          const nw = Math.max(40, Math.min(maxW, Math.round(sw + (ev.clientX - sx))));
          block.props.style.width = nw;
          w.style.width = nw + "px";
        }
        if (dir.includes("s")) {
          const nh = Math.max(24, Math.round(sh + (ev.clientY - sy)));
          block.props.style.height = nh;
          w.style.height = nh + "px";
        }
      };
      const up = () => {
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
        if (pushed) { markDirty(); renderCanvas(); renderSettings(); }
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    };
    w.append(h);
  }
}

function select(id) {
  selId = id;
  insertAt = null;
  // Do NOT do a full re-render: if the contenteditable you clicked is destroyed,
  // the cursor/focus is lost and you can no longer type. Only update the selection highlight.
  for (const el of document.querySelectorAll(".bld-block")) {
    el.classList.toggle("sel", el.dataset.id === id);
  }
  renderSettings();
  showDocTab("el");
  updateRtbar();
}

// ---------- settings panel (schema-driven) ----------
function renderSettings() {
  const body = $("bld-settings-body");
  body.textContent = "";
  const block = getSel();
  if (!block) {
    const p = document.createElement("p");
    p.className = "muted bld-settings-empty";
    p.textContent = "Select an element on the canvas to edit it.";
    body.append(p);
    return;
  }
  const t = TYPES[block.type];
  const head = document.createElement("div");
  head.className = "bld-set-head";
  head.textContent = t.label;
  body.append(head);

  const tabs = document.createElement("div");
  tabs.className = "bld-tabs";
  const panes = {
    content: fieldSet(t.fields, block.props),
    style: fieldSet(STYLE_FIELDS, block.props.style),
    adv: fieldSet(ADVANCED_FIELDS, block.props.style),
  };
  for (const [key, label] of [["content", "Content"], ["style", "Style"], ["adv", "Advanced"]]) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "bld-tab" + (key === "content" ? " active" : "");
    tab.textContent = label;
    tab.onclick = () => {
      for (const x of tabs.children) x.classList.toggle("active", x === tab);
      for (const k in panes) panes[k].hidden = k !== key;
    };
    tabs.append(tab);
  }
  body.append(tabs);
  panes.style.hidden = true;
  panes.adv.hidden = true;
  body.append(panes.content, panes.style, panes.adv);
}

function fieldSet(fields, target) {
  const pane = document.createElement("div");
  pane.className = "bld-pane";
  if (!fields.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No settings for this element.";
    pane.append(p);
    return pane;
  }
  for (const f of fields) pane.append(fieldRow(f, target));
  return pane;
}

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderCanvas, 180);
}

function fieldRow(f, target) {
  const wrap = document.createElement("label");
  wrap.className = "bld-field";
  const cur = target[f.k];

  if (f.type === "bool") {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !!cur;
    cb.onchange = () => { editSnap ??= JSON.stringify(page); target[f.k] = cb.checked; commitEdit(); scheduleRender(); markDirty(); };
    wrap.classList.add("bld-field-row");
    wrap.append(cb, textSpan(f.label));
    return wrap;
  }

  wrap.append(textSpan(f.label));
  let input;
  if (f.type === "textarea") {
    input = document.createElement("textarea");
    input.rows = 4;
    input.value = cur ?? "";
  } else if (f.type === "select") {
    input = document.createElement("select");
    for (const o of f.opts) {
      const opt = document.createElement("option");
      opt.value = o; opt.textContent = o;
      input.append(opt);
    }
    input.value = cur ?? f.def ?? f.opts[0];
  } else if (f.type === "color") {
    return colorRow(f, target);
  } else if (f.type === "media") {
    return mediaRow(f, target);
  } else if (f.type === "imagelist") {
    return imageListRow(f, target);
  } else {
    input = document.createElement("input");
    input.type = f.type === "number" ? "number" : "text";
    input.value = cur ?? "";
  }
  input.className = "input";
  const apply = () => {
    const v = f.type === "number"
      ? (input.value === "" ? undefined : Number(input.value))
      : input.value;
    if (v === undefined) delete target[f.k]; else target[f.k] = v;
  };
  input.addEventListener("focus", () => { editSnap ??= JSON.stringify(page); });
  input.addEventListener("input", () => { apply(); scheduleRender(); markDirty(); });
  input.addEventListener("change", () => { apply(); commitEdit(); scheduleRender(); markDirty(); });
  wrap.append(input);
  return wrap;
}

function textSpan(t) { const s = document.createElement("span"); s.textContent = t; return s; }

function colorRow(f, target) {
  const wrap = document.createElement("label");
  wrap.className = "bld-field bld-field-row";
  wrap.append(textSpan(f.label));
  const input = document.createElement("input");
  input.type = "color";
  input.value = /^#[0-9a-fA-F]{6}$/.test(target[f.k] || "") ? target[f.k] : "#000000";
  input.onchange = () => { editSnap ??= JSON.stringify(page); target[f.k] = input.value; commitEdit(); scheduleRender(); markDirty(); };
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "btn btn-ghost bld-clear";
  clear.textContent = "✕";
  clear.title = "Clear";
  clear.onclick = () => { editSnap ??= JSON.stringify(page); delete target[f.k]; commitEdit(); scheduleRender(); markDirty(); renderSettings(); };
  wrap.append(input, clear);
  return wrap;
}

function mediaRow(f, target) {
  const wrap = document.createElement("label");
  wrap.className = "bld-field";
  wrap.append(textSpan(f.label));
  const row = document.createElement("div");
  row.className = "row tight";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "input mono";
  input.placeholder = "assets/blog/...";
  input.value = target[f.k] ?? "";
  input.addEventListener("focus", () => { editSnap ??= JSON.stringify(page); });
  input.addEventListener("input", () => { target[f.k] = input.value; scheduleRender(); markDirty(); });
  input.addEventListener("change", () => { target[f.k] = input.value; commitEdit(); scheduleRender(); markDirty(); });
  const file = document.createElement("input");
  file.type = "file";
  file.accept = "image/*";
  file.hidden = true;
  const pick = document.createElement("button");
  pick.type = "button";
  pick.className = "btn";
  pick.textContent = "Upload";
  pick.onclick = () => file.click();
  file.onchange = async () => {
    if (!file.files[0]) return;
    pick.disabled = true; pick.textContent = "...";
    try {
      editSnap ??= JSON.stringify(page);
      const path = await uploadImage(file.files[0]);
      target[f.k] = path;
      input.value = path;
      commitEdit(); renderCanvas(); markDirty();
      toast("Image uploaded", "ok");
    } catch (e) { toast(e.message, "err"); }
    pick.disabled = false; pick.textContent = "Upload";
    file.value = "";
  };
  row.append(input, pick, file);
  wrap.append(row);
  return wrap;
}

// Multi-image field for gallery/slider: add, alt text, reorder, delete.
function thumbUrl(src) {
  if (!src) return "";
  if (/^https?:\/\//i.test(src)) return src;
  return "/site/" + String(src).replace(/^\/+/, "");
}
function miniBtn(txt, fn) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "btn btn-ghost bld-mini"; b.textContent = txt;
  b.onclick = fn; return b;
}
function imageListItem(f, target, item, i) {
  const list = target[f.k];
  const row = document.createElement("div");
  row.className = "bld-imgitem";
  const thumb = document.createElement("img");
  thumb.className = "bld-imgthumb"; thumb.src = thumbUrl(item.src); thumb.alt = "";
  const mid = document.createElement("div");
  mid.className = "bld-imgmid";
  const alt = document.createElement("input");
  alt.className = "input"; alt.placeholder = "Alt text"; alt.value = item.alt || "";
  alt.addEventListener("focus", () => { editSnap ??= JSON.stringify(page); });
  alt.addEventListener("input", () => { item.alt = alt.value; markDirty(); });
  alt.addEventListener("change", () => { item.alt = alt.value; commitEdit(); scheduleRender(); markDirty(); });
  mid.append(alt);
  const ops = document.createElement("div");
  ops.className = "bld-imgops";
  const mv = (dir) => {
    const j = i + dir; if (j < 0 || j >= list.length) return;
    editSnap ??= JSON.stringify(page);
    const [x] = list.splice(i, 1); list.splice(j, 0, x);
    commitEdit(); renderCanvas(); renderSettings(); markDirty();
  };
  ops.append(
    miniBtn("↑", () => mv(-1)),
    miniBtn("↓", () => mv(1)),
    miniBtn("✕", () => { editSnap ??= JSON.stringify(page); list.splice(i, 1); commitEdit(); renderCanvas(); renderSettings(); markDirty(); }),
  );
  row.append(thumb, mid, ops);
  return row;
}
function imageListRow(f, target) {
  if (!Array.isArray(target[f.k])) target[f.k] = [];
  const list = target[f.k];
  const wrap = document.createElement("label");
  wrap.className = "bld-field";
  wrap.append(textSpan(f.label));
  const box = document.createElement("div");
  box.className = "bld-imglist";
  list.forEach((item, i) => box.append(imageListItem(f, target, item, i)));
  wrap.append(box);
  const file = document.createElement("input");
  file.type = "file"; file.accept = "image/*"; file.multiple = true; file.hidden = true;
  const add = document.createElement("button");
  add.type = "button"; add.className = "btn"; add.textContent = "Add image";
  add.onclick = () => file.click();
  file.onchange = async () => {
    const files = [...file.files];
    if (!files.length) return;
    add.disabled = true; add.textContent = "...";
    editSnap ??= JSON.stringify(page);
    for (const fl of files) {
      try { const p = await uploadImage(fl); list.push({ src: p, alt: "", caption: "" }); }
      catch (e) { toast(e.message, "err"); }
    }
    commitEdit(); renderCanvas(); renderSettings(); markDirty();
    add.disabled = false; add.textContent = "Add image";
    file.value = "";
  };
  wrap.append(add, file);
  return wrap;
}

// ---------- image upload (same 1920px/WebP pipeline as the cover) ----------
async function uploadImage(file) {
  const dataUrl = await shrinkToWebp(file, 1920);
  const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
  const r = await postJSON("/api/media", { filename: name, dataUrl });
  return r.path;
}
function shrinkToWebp(file, maxSide) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) { reject(new Error("This is not an image.")); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width: w, height: h } = img;
      if (Math.max(w, h) > maxSide) { const k = maxSide / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/webp", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read image.")); };
    img.src = url;
  });
}

// ---------- server ----------
async function postJSON(path, body) {
  const r = await fetch(path, {
    ...SAME, method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ error: "Could not read response" }));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
async function getJSON(path) {
  const r = await fetch(path, SAME);
  const d = await r.json().catch(() => ({ error: "Could not read response" }));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
async function delJSON(path) {
  const r = await fetch(path, { ...SAME, method: "DELETE" });
  const d = await r.json().catch(() => ({ error: "Could not read response" }));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}

// ---------- post: category + document fields ----------
let postCats = null;   // /api/config categories (type: news/projects), fetched once

async function fillCats() {
  if (postCats) return;
  try { postCats = (await getJSON("/api/config")).categories || []; }
  catch { postCats = [{ key: "news", label: "Blog" }]; }
  const sel = $("bld-cat");
  sel.textContent = "";
  for (const c of postCats) {
    const o = document.createElement("option");
    o.value = c.key; o.textContent = c.label;
    sel.append(o);
  }
}

// Projects do NOT use Blog categories (Featured/Media/Customer Success...):
// a project only appears on the Projects page. Therefore in project mode the
// category and logo fields are hidden and sections is sent empty on publish.
// Projects and Solutions do NOT use Blog categories (Featured/Media/CS).
function isProject() { return $("bld-cat").value !== "news"; }
function syncCatMode() {
  const proj = isProject();
  $("bld-sections-box").hidden = proj;
  $("bld-logo-box").hidden = proj;
  $("bld-solution-templates").hidden = !isSolution();
}
$("bld-cat").addEventListener("change", () => {
  syncCatMode();
  renderCanvas();          // Solutions -> free canvas, others -> flow layout
});

function postSlug() {
  return $("bld-slug").value.trim() || slugify($("bld-title").value || "");
}
function updateSlugPrev() {
  const s = postSlug();
  $("bld-slug-prev").textContent = s ? (isSafeSlug(s) ? s : "Invalid slug") : "";
}

// Form -> post object (body = blocks JSON, editor: blocks).
// If the title field is empty, derive it from the first title block (or first text block).
function firstBlockText() {
  const pick = page.blocks.find((b) => (b.type === "title" || b.type === "heading")
      && (b.props.html || b.props.text))
    || page.blocks.find((b) => b.props && (b.props.html || b.props.text));
  if (!pick) return "";
  return (pick.props.html ? richToText(pick.props.html) : String(pick.props.text || "")).trim();
}

function collectPost(draft) {
  let title = $("bld-title").value.trim();
  if (!title) {
    title = firstBlockText().slice(0, 120).trim();
    if (title) $("bld-title").value = title;   // reflect the derived title back into the form
  }
  const slug = postSlug();
  if (!title) throw new Error("Title is empty — type in the title field or add a Heading block");
  if (!isSafeSlug(slug)) throw new Error("Invalid slug (a-z, 0-9, hyphens)");
  if (!page.blocks.length && !isSolution()) throw new Error("Content is empty — add at least one block");
  // Project: category/logo not used (a project only appears on the Projects page).
  const proj = isProject();
  const sections = proj ? []
    : [...document.querySelectorAll('input[name="bld-section"]:checked')].map((c) => c.value);
  const cover = $("bld-cover").value.trim() || null;
  const logo = proj ? null : ($("bld-logo").value.trim() || null);
  if (sections.includes("customer-success") && !logo) {
    throw new Error("You must upload a logo for Customer Success");
  }
  return {
    category: $("bld-cat").value,
    title, slug,
    teaser: $("bld-teaser").value.trim(),
    description: $("bld-desc").value.trim(),
    date: $("bld-date").value,
    cover, sections: sections.join(", "), logo,
    ...(isSolution() && solutionHeroData()),
    editor: "blocks",
    body: JSON.stringify(page.blocks),
    originalSlug: openedSlug,          // old slug when editing an existing post (null for new)
    originalCategory: openedCategory,  // and the category it came from (see findContent)
    baseRev: openedRev,                // acildigindaki surum -> sunucu cakismayi reddeder
    draft,
  };
}

async function save(draft) {
  let post;
  try { post = collectPost(draft); } catch (e) { toast(e.message, "err"); return; }
  try {
    const r = await postJSON("/api/posts", post);
    if (!r.ok) { toast("Build error:\n" + (r.log || "").slice(-300), "err"); return; }
    dirty = false;
    page.slug = post.slug;
    openedSlug = post.slug;            // from now on we are editing the same post (prevents double-move)
    openedCategory = post.category;    // a category change is now committed too
    if (draft) {
      toast("Draft saved", "ok");
    } else {
      removeDraft(currentDraftId);   // published -> remove the device-side archive draft
      toast("Published", "ok");
      if (r.url) window.open(r.url, "_blank", "noopener");
    }
  } catch (e) { toast(e.message, "err"); }
}

async function previewPost() {
  let post;
  try { post = collectPost(true); } catch (e) { toast(e.message, "err"); return; }
  try {
    const r = await postJSON("/api/preview", post);
    if (r.href) window.open(r.href, "_blank", "noopener");
  } catch (e) { toast(e.message, "err"); }
}

// Cover + logo upload (same pipeline as cover).
function wireUpload(fileId, pathId, thumbId) {
  $(fileId).onchange = async () => {
    const f = $(fileId).files[0];
    if (!f) return;
    try {
      const p = await uploadImage(f);
      $(pathId).value = p;
      $(thumbId).src = "/site/" + p;
      $(thumbId).hidden = false;
      $(pathId).dispatchEvent(new Event("input", { bubbles: true }));
      markDirty();
      toast("Image uploaded", "ok");
    } catch (e) { toast(e.message, "err"); }
    $(fileId).value = "";
  };
}
wireUpload("bld-cover-file", "bld-cover", "bld-cover-thumb");
wireUpload("bld-logo-file", "bld-logo", "bld-logo-thumb");
wireUpload("bld-hero-file", "bld-hero-image", "bld-hero-image-thumb");
wireUpload("bld-hero-secondary-file", "bld-hero-secondary", "bld-hero-secondary-thumb");

// Right panel tabs: Post (document) / Element (selected block).
function showDocTab(which) {
  const doc = which === "doc";
  $("bld-doc").hidden = !doc;
  $("bld-settings-body").hidden = doc;
  $("bld-tab-doc").classList.toggle("active", doc);
  $("bld-tab-el").classList.toggle("active", !doc);
}
$("bld-tab-doc").onclick = () => showDocTab("doc");
$("bld-tab-el").onclick = () => showDocTab("el");

// ---------- dirty state + auto-draft ----------
function markDirty() {
  dirty = true;
  clearTimeout(markDirty._t);
  markDirty._t = setTimeout(() => {
    // No AUTO-SAVE to device when editing an EXISTING post: if you leave
    // without publishing, changes are lost and the post reverts (this is
    // intentional). Auto-archive is only for NEW, not-yet-published content.
    if (openedSlug) return;
    if (!currentDraftId) return;
    if (!$("bld-title").value.trim() && !page.blocks.length) return;
    try { localStorage.setItem(ARCH + currentDraftId, JSON.stringify(snapshotDraft())); }
    catch { /* storage quota may be full: ignore */ }
  }, 800);
}

window.addEventListener("beforeunload", (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ""; }
});

// ---------- device preview ----------
for (const b of document.querySelectorAll(".bld-dev")) {
  b.onclick = () => {
    for (const x of document.querySelectorAll(".bld-dev")) x.classList.toggle("active", x === b);
    $("bld-canvas").dataset.dev = b.dataset.dev;
  };
}

// ---------- topbar + keyboard shortcuts ----------
$("bld-back").onclick = () => window.XPanel?.showList();
$("bld-publish").onclick = () => save(false);
$("bld-preview").onclick = previewPost;
$("bld-undo").onclick = undo;
$("bld-redo").onclick = redo;
$("bld-title").oninput = () => { updateSlugPrev(); markDirty(); };
$("bld-slug").oninput = () => { updateSlugPrev(); markDirty(); };
$("bld-search").oninput = () => renderPalette($("bld-search").value);
$("bld-canvas").onclick = () => {
  selId = null;
  for (const el of document.querySelectorAll(".bld-block.sel")) el.classList.remove("sel");
  renderSettings(); showDocTab("doc"); updateRtbar();
};

// ---------- Word-style rich text toolbar ----------
// populate font/size lists
{
  const fsel = $("bld-rt-font"), ssel = $("bld-rt-size");
  fsel.append(new Option("Font", ""));
  for (const f of FONT_CHOICES) fsel.append(new Option(f, f));
  ssel.append(new Option("Size", ""));
  for (const s of SIZE_CHOICES) ssel.append(new Option(s + " px", String(s)));
}

// Save the current selection (while inside .bld-editable) so it isn't lost when controls take focus.
let savedRange = null;
document.addEventListener("selectionchange", () => {
  const sel = window.getSelection();
  // Do NOT save a collapsed (empty) selection: clicking the font/size menu
  // collapses the selection; we must keep the last REAL (non-empty) selection
  // so that the style can be applied to it.
  if (!sel || !sel.rangeCount || sel.isCollapsed) return;
  let n = sel.getRangeAt(0).commonAncestorContainer;
  n = n.nodeType === 1 ? n : n.parentElement;
  if (n && n.closest && n.closest(".bld-editable")) savedRange = sel.getRangeAt(0).cloneRange();
});
function restoreRange() {
  if (!savedRange) return false;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);
  return true;
}
// Wrap selection with <span style> (color/font/size). Works on multi-node selections too.
function wrapStyle(css) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  const span = document.createElement("span");
  for (const k in css) span.style[k] = css[k];
  try { range.surroundContents(span); }
  catch { span.appendChild(range.extractContents()); range.insertNode(span); }
  // Clear the SAME property on any existing spans inside the selection;
  // otherwise the inner (older) value overrides the outer span -> shrinking
  // in particular would not work (nesting problem).
  for (const child of span.querySelectorAll("*")) {
    for (const k in css) if (child.style[k]) child.style[k] = "";
  }
  sel.removeAllRanges();
  commitRich();
}
// Sanitize the active editable's innerHTML and write it to the block.
function commitRich() {
  const el = document.querySelector(".bld-block.sel .bld-editable") || document.querySelector(".bld-editable:focus");
  const b = getSel();
  if (!el || !b) return;
  const inlineOnly = !isBlockLevel(b.type);
  pushHistory();
  b.props.html = sanitizeRich(el.innerHTML, { inlineOnly });
  delete b.props.text;
  markDirty();
}
// Incrementally increase/decrease the font size of the selected text (A+ / A-).
function bumpSize(delta) {
  restoreRange();
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  let node = sel.getRangeAt(0).startContainer;
  node = node.nodeType === 1 ? node : node.parentElement;
  const cur = parseInt(getComputedStyle(node).fontSize, 10) || 16;
  const next = Math.max(10, Math.min(120, cur + delta));
  wrapStyle({ fontSize: next + "px" });   // wrapStyle commitRich cagirir
}
function updateRtbar() {
  const b = getSel();
  $("bld-rtbar").hidden = !(b && TYPES[b.type] && TYPES[b.type].inlineEdit);
  // List buttons only make sense in block-level blocks (text/callout/list).
  const blockLevel = !!(b && isBlockLevel(b.type));
  for (const el of document.querySelectorAll(".bld-rt-list")) el.hidden = !blockLevel;
}
function showRtbar(on) { if (on) $("bld-rtbar").hidden = false; }

// B/I/U/S/size/link/clear: mousedown preventDefault -> editable focus/selection is preserved
for (const btn of document.querySelectorAll("#bld-rtbar [data-rt]")) {
  btn.onmousedown = (e) => e.preventDefault();
  btn.onclick = () => {
    const cmd = btn.dataset.rt;
    restoreRange();
    if (cmd === "sizeup") return bumpSize(2);
    if (cmd === "sizedown") return bumpSize(-2);
    if (cmd === "link") {
      const u = $("bld-rt-link").value.trim();
      if (u) document.execCommand("createLink", false, u);
      $("bld-rt-link").value = "";
    } else if (cmd === "unlink") {
      document.execCommand("unlink");
    } else {
      document.execCommand(cmd);
    }
    commitRich();
  };
}
// Enter in the link field = clicking the link button (paste URL and press Enter to add).
$("bld-rt-link").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  restoreRange();
  const u = $("bld-rt-link").value.trim();
  if (u) document.execCommand("createLink", false, u);
  $("bld-rt-link").value = "";
  commitRich();
});

// color/font/size form controls: they take focus, apply to saved selection
$("bld-rt-color").oninput = () => { restoreRange(); wrapStyle({ color: $("bld-rt-color").value }); };
$("bld-rt-font").onchange = () => {
  if ($("bld-rt-font").value) { restoreRange(); wrapStyle({ fontFamily: $("bld-rt-font").value }); }
  $("bld-rt-font").value = "";
};
$("bld-rt-size").onchange = () => {
  if ($("bld-rt-size").value) { restoreRange(); wrapStyle({ fontSize: $("bld-rt-size").value + "px" }); }
  $("bld-rt-size").value = "";
};

document.addEventListener("keydown", (e) => {
  if ($("view-builder").hidden) return;
  if (!(e.ctrlKey || e.metaKey)) return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || e.target.isContentEditable) return;
  const k = e.key.toLowerCase();
  if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
  else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
});

// ---------- startup (post editor) ----------
function resetEditor() { selId = null; past = []; future = []; dirty = false; insertAt = null; openedSlug = null; openedCategory = null; openedRev = null; }
function clearDoc() {
  for (const id of ["bld-title", "bld-slug", "bld-teaser", "bld-desc", "bld-cover", "bld-logo", "bld-hero-image", "bld-hero-secondary"]) $(id).value = "";
  $("bld-cover-thumb").hidden = true;
  $("bld-logo-thumb").hidden = true;
  // For a new post "Post" is checked by default (main News list); others are unchecked.
  for (const c of document.querySelectorAll('input[name="bld-section"]')) c.checked = c.value === "post";
  $("bld-date").value = new Date().toISOString().slice(0, 10);
}

async function ensurePosts() {
  if (postsData !== null) return;
  try {
    const d = await getJSON("/api/posts");
    postsData = (d.posts || []).map((x) => ({
      category: x.category, title: x.title, slug: x.slug, url: x.url,
      cover: x.cover ? thumbUrl(x.cover) : null,
    }));
  } catch { /* no session: postlist shows a placeholder */ }
}
function finishOpen() {
  updateSlugPrev();
  syncCatMode();            // keep Blog categories/logo hidden in project mode
  $("bld-solution-template").value = solutionLayout(page.solutionLayout);
  showDocTab("doc");
  renderPalette();
  renderCanvas();
  renderSettings();
  updateUndo();
}

// ---------- archive list (unfinished drafts on this device) ----------
function renderArchive() {
  const box = $("arch-list");
  box.textContent = "";
  const items = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(ARCH)) {
      try { const d = JSON.parse(localStorage.getItem(k)); if (d) items.push(d); } catch { /* ignore */ }
    }
  }
  items.sort((a, b) => (b.updated || 0) - (a.updated || 0));
  $("arch-count").textContent = `(${items.length})`;
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Archive is empty. Content is saved here automatically as you start writing.";
    box.append(p);
    return;
  }
  for (const d of items) box.append(archRow(d));
}
function archRow(d) {
  const row = document.createElement("div");
  row.className = "item";
  const thumb = document.createElement("div");
  thumb.className = "item-thumb";
  if (d.cover) thumb.style.backgroundImage = `url("${thumbUrl(d.cover).replace(/"/g, "")}")`;
  const mid = document.createElement("div");
  const h = document.createElement("h3");
  h.textContent = d.title || "(untitled draft)";
  const meta = document.createElement("div");
  meta.className = "meta";
  const cat = document.createElement("span"); cat.className = "tag tag-cat"; cat.textContent = d.category || "news";
  const when = document.createElement("span");
  when.textContent = d.updated ? new Date(d.updated).toLocaleString("en-US") : "";
  const nb = document.createElement("span");
  nb.textContent = (Array.isArray(d.blocks) ? d.blocks.length : 0) + " blocks";
  meta.append(cat, when, nb);
  mid.append(h, meta);
  const actions = document.createElement("div");
  actions.className = "actions row";
  const open = document.createElement("button");
  open.className = "btn"; open.textContent = "Open";
  open.onclick = () => window.XPanel.showBuilderArchive(d.id);
  const del = document.createElement("button");
  del.className = "btn btn-ghost"; del.textContent = "Delete";
  let armed = false;
  del.onclick = () => {
    if (!armed) { armed = true; del.textContent = "Confirm?"; del.classList.add("btn-danger"); return; }
    removeDraft(d.id); renderArchive();
  };
  actions.append(open, del);
  row.append(thumb, mid, actions);
  return row;
}
$("btn-arch-new").onclick = () => window.XPanel.showBuilder();

// "New Blog Post" starter template: a ready-made skeleton appears for the author
// to just fill in. Fully EDITABLE — blocks can be deleted, added, reordered;
// this is not a lock, just a starting point that prevents building from scratch
// every time.
const NEW_POST_TEMPLATE = ["title", "teaser", "text", "youtube", "text"];
// On a solution page, title and image come from the BANNER (Title field + Thumbnail),
// so the body starts with a subheading + teaser + text.
// Three templates = block ORDER (no positions; blocks stack top-to-bottom).
const SOLUTION_TEMPLATES = {
  standard: ["heading", "teaser", "text"],
  showcase: ["heading", "teaser", "image", "text", "gallery"],
  demo: ["heading", "teaser", "youtube", "quote", "text"],
};

function solutionTemplateBlocks(name) {
  return SOLUTION_TEMPLATES[name].map((type) => ({
    id: uid(), type, props: defaultProps(type),
  }));
}

$("bld-apply-solution-template").addEventListener("click", () => {
  if (!isSolution()) return;
  if (page.blocks.length && !window.confirm("Replace the blocks with this template? You can undo this change.")) return;
  commitEdit();
  pushHistory();
  page.solutionLayout = solutionLayout($("bld-solution-template").value);
  page.blocks = solutionTemplateBlocks(page.solutionLayout);
  selId = null;
  insertAt = null;
  animId = null;
  afterChange();
});

$("bld-apply-solution-banner").addEventListener("click", () => {
  const layout = solutionLayout($("bld-solution-template").value);
  if (!isSolution() || layout === solutionLayout(page.solutionLayout)) return;
  commitEdit();
  pushHistory();
  page.solutionLayout = layout;
  afterChange();
  showDocTab("doc");
});

function templateBlocks() {
  // Blocks come as if added manually from the palette: filled with example text
  // (defaultProps). Blocks left empty (e.g. a video without a link) are skipped
  // when published.
  return isSolution() ? solutionTemplateBlocks("standard")
    : NEW_POST_TEMPLATE.map((type) => ({ id: uid(), type, props: defaultProps(type) }));
}

window.XBuilder = {
  renderArchive, clearLast, readLast,
  async open(slug, category) {
    await fillCats();
    await ensurePosts();
    resetEditor();
    clearDoc();
    $("bld-solution-template").value = "standard";
    if (!slug && category) $("bld-cat").value = category;   // New Project: Projects is fixed
    // New post: opens with the ready-made template. When editing an EXISTING post, we NEVER apply the template.
    page = { slug: "", title: "", blocks: slug ? [] : templateBlocks() };
    currentDraftId = slug ? "post-" + slug : "new-" + Date.now().toString(36);
    if (slug) {
      openedSlug = slug;                 // we are editing an existing post
      openedCategory = category || null;  // refined below from the server response
      try {
        const d = await getJSON("/api/posts/" + slug);
        openedRev = d.rev || null;
        const data = d.data || {};
        if (d.category) { $("bld-cat").value = d.category; openedCategory = d.category; }
        $("bld-title").value = data.title || "";
        $("bld-slug").value = slug;
        $("bld-teaser").value = data.teaser || "";
        $("bld-desc").value = data.description || "";
        if (data.date) $("bld-date").value = String(data.date).slice(0, 10);
        $("bld-cover").value = data.cover || "";
        if (data.cover) { $("bld-cover-thumb").src = thumbUrl(data.cover); $("bld-cover-thumb").hidden = false; }
        $("bld-logo").value = data.logo || "";
        if (data.logo) { $("bld-logo-thumb").src = thumbUrl(data.logo); $("bld-logo-thumb").hidden = false; }
        const secs = new Set(String(data.sections || "").split(",").map((s) => s.trim()));
        for (const c of document.querySelectorAll('input[name="bld-section"]')) c.checked = c.disabled || secs.has(c.value);
        if (data.editor === "blocks") {
          try { page = { slug, title: data.title || "", blocks: JSON.parse(d.body) }; }
          catch { page = { slug, title: data.title || "", blocks: [] }; }
        } else {
          page = { slug, title: data.title || "", blocks: [{ id: uid(), type: "text", props: { ...defaultProps("text"), text: d.body || "" } }] };
          toast("Markdown post opened as blocks", "err");
        }
        loadSolutionHero(data);
      } catch (e) { toast(e.message, "err"); }
    }
    finishOpen();
    saveLast({ slug: slug || null, cat: $("bld-cat").value });
  },
  async openArchive(id) {
    await fillCats();
    await ensurePosts();
    resetEditor();
    clearDoc();
    $("bld-solution-template").value = "standard";
    let d = null;
    try { d = JSON.parse(localStorage.getItem(ARCH + id)); } catch { /* corrupted */ }
    if (d) { applyDraft(d); currentDraftId = id; }
    else {
      page = { slug: "", title: "", blocks: [] };
      currentDraftId = "new-" + Date.now().toString(36);
      toast("Draft not found", "err");
    }
    finishOpen();
    saveLast({ draftId: id });
  },
};

// pre-build the palette when the panel loads (even if not yet visible)
renderPalette();
