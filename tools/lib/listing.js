// Regenerates the card grid on the /news/ page from the content index.
//
// The grid was FROZEN HTML from the WordPress export: a post added via the panel
// would get its own page but never appeared in the listing. This module closes
// that gap.
//
// Card markup is IDENTICAL to the existing cards (Essential Addons post-grid,
// style-two). Visual appearance must not change: 3 columns (eael-col-3), newest to oldest.

import { escapeHtml } from "./sanitize.js";

// How many cards to show per step. 9 = 3 columns x 3 rows (grid fills exactly).
export const GRID_SIZE = 9;

const GRID_OPEN = /<div class="eael-post-grid eael-post-appender[^"]*"[^>]*>/;

// "October 11, 2026" - format used in existing cards.
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

export function humanDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${value}`);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

// Cover path -> src to use on the page. The index holds a full URL for old WordPress
// content and a root-absolute path for panel-added content.
function coverSrc(cover) {
  if (!cover) return null;
  const s = String(cover);
  if (/^https?:\/\//i.test(s)) return s;
  return "/" + s.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// Skeleton of the existing cards. Whitespace/indentation was copied so the
// generated HTML is indistinguishable from the hand-written cards.
export function renderCard(post) {
  const url = post.url || `/${post.slug}/`;
  const title = escapeHtml(post.title || post.slug);
  const date = humanDate(post.modified || post.date);
  const src = coverSrc(post.cover);
  const excerpt = escapeHtml(post.description || "");
  const id = post.id ?? 0;

  const media = src
    ? `<div class="eael-entry-media"><div class="eael-entry-overlay fade-in">`
      + `<i class="fas fa-long-arrow-alt-right" aria-hidden="true"></i>`
      + `<a href="${escapeHtml(url)}"></a></div><div class="eael-entry-thumbnail ">
                            <img loading="lazy" decoding="async"${post.coverWidth ? ` width="${post.coverWidth}"` : ""}`
      + `${post.coverHeight ? ` height="${post.coverHeight}"` : ""}`
      + ` src="${escapeHtml(src)}" class="attachment-medium size-medium" alt="">
                            </div>
                    </div>`
    : "";

  return `<article class="eael-grid-post  eael-post-grid-column eael-pg-post-${id} category-blog" data-id="${id}">
    <div class="eael-grid-post-holder">
        <div class="eael-grid-post-holder-inner">${media}<div class="eael-entry-wrapper">`
    + `<header class="eael-entry-header"><h2 class="eael-entry-title">`
    + `<a class="eael-grid-post-link" href="${escapeHtml(url)}" title="${title}">${title}</a>`
    + `</h2></header><div class="eael-entry-content">
                                <div class="eael-grid-post-excerpt"><p>${excerpt}</p>`
    + `<a href="${escapeHtml(url)}" class="eael-post-elements-readmore-btn">Read More</a></div>
                            </div><div class="eael-entry-header-after style-two">`
    + `<div class="eael-entry-meta"><span class="eael-meta-posted-on">`
    + `<i class="far fa-clock"></i><time datetime="${date}">${date}</time>`
    + `</span></div></div></div></div>
    </div>
</article>`;
}

const ARTICLE = /<article class="eael-grid-post[\s\S]*?<\/article>/g;

// Index immediately after the grid container's OPENING <div ...> -> index of the
// matching </div>. Counts nested divs. This lets us find the END of the grid; even
// if there are other <article> elements on the page (elementor-post widgets in the
// footer) after the grid, we do not touch them. (lastIndexOf("</article>") searching
// the whole document swallowed everything between the grid and the footer and broke the page.)
function matchingDivEnd(html, openEnd) {
  const re = /<\/?div\b[^>]*>/g;
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    depth += m[0][1] === "/" ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return -1;
}

// Prepends cards for panel-added posts to the FRONT of the grid.
//
// We DO NOT TOUCH existing cards. The cards from the export have <picture> with
// WebP sources and srcset; regenerating them with our plain markup would be
// forcing a 2000 px image into a 300 px slot. Old cards stay as-is; only new
// ones are added and the total is trimmed from the end.
export function prependCards(html, posts, { limit = GRID_SIZE } = {}) {
  const open = GRID_OPEN.exec(html);
  if (!open) throw new Error("eael-post-grid container not found");
  const start = open.index + open[0].length;

  // Search ONLY inside the grid container: </article> tags after the grid
  // (footer widgets) must not interfere.
  const gridEnd = matchingDivEnd(html, start);
  if (gridEnd === -1) throw new Error("grid container close not found");

  const END = "</article>";
  const lastEnd = html.lastIndexOf(END, gridEnd);
  if (lastEnd < start) throw new Error("no <article> found in grid");

  const inner = html.slice(start, lastEnd + END.length);
  const existing = inner.match(ARTICLE) ?? [];

  // Remove already-added ones: build must be re-runnable indefinitely.
  const slugs = new Set(posts.map((p) => p.slug));
  const kept = existing.filter((a) => {
    const href = /class="eael-grid-post-link" href="\/([^"]*?)\/"/.exec(a);
    return !href || !slugs.has(href[1].split("/").pop());
  });

  const fresh = posts.map(renderCard);
  const cards = [...fresh, ...kept].slice(0, limit).join("");
  return html.slice(0, start) + cards + html.slice(lastEnd + END.length);
}

export function countCards(html) {
  return (html.match(/<article class="eael-grid-post/g) || []).length;
}

// Removes the card for the given slug from the grid (for a deleted post). Does NOT
// touch other cards (including the WordPress export). Same parsing logic as prependCards.
export function removeCard(html, slug) {
  const open = GRID_OPEN.exec(html);
  if (!open) return html;
  const start = open.index + open[0].length;
  const gridEnd = matchingDivEnd(html, start);
  if (gridEnd === -1) return html;
  const END = "</article>";
  const lastEnd = html.lastIndexOf(END, gridEnd);
  if (lastEnd < start) return html;
  const inner = html.slice(start, lastEnd + END.length);
  const kept = (inner.match(ARTICLE) || []).filter((a) => {
    const href = /class="eael-grid-post-link" href="\/([^"]*?)\/"/.exec(a);
    return !href || href[1].split("/").pop() !== slug;
  });
  return html.slice(0, start) + kept.join("") + html.slice(lastEnd + END.length);
}

// --- Rebuilds the /news/ grid with ALL posts + client-side "Load More" ---
//
// The site is static: the WordPress "Load More" button sends a request to
// admin-ajax.php, which returns nothing -> the button spins forever ("not working").
// Solution: we write all news cards (sorted by date) into the grid; the first
// `pageSize` are visible, the rest are hidden with .xrm-lm-hidden. Our own button
// (no backend) opens the next `pageSize` cards on each click and hides itself when
// all are open. EAEL's AJAX button is removed (it no longer serves any purpose).
const LM_MARK = "<!--xrm-lm-->";

// Markup for our own client-side "Load More" button (both news and projects).
//
// CAUTION (found through real browser testing): the WP Rocket "Delay JavaScript"
// script on the page both wraps EventTarget.addEventListener (queuing click
// listeners) AND strips INLINE onclick, replacing it with onclick="return false"
// + data-rocket-onclick. In the static export Rocket's loader returns 404 so
// neither is restored -> the button was dead. Solution: do NOT put a handler on
// the button in HTML; at runtime the onclick PROPERTY is assigned (Rocket does not
// touch that).
// "Load More" DOES NOT USE JAVASCRIPT -- pure CSS (hidden checkbox + label).
//
// Why: on these pages two separate plugins intercept clicks. WP Rocket's "delay JS"
// layer queues addEventListener, inline onclick, and the onclick property (the queue
// never drains in a static export); EAEL's load-more JS also attaches via delegation
// to its own classes and fires a dead admin-ajax.php request. Every JS-based path
// was racing against both of these. Neither can touch a checkbox: the browser opens
// the cards via :checked, no code involved.
//
// INCREMENTAL loading: cards are split into GRID_SIZE-sized batches (xrm-b1, xrm-b2...).
// Each batch has one checkbox at the top of the body and one label in the button slot;
// CSS shows only the NEXT label at any time. Click -> that batch's checkbox flips ->
// only those 9 cards open and the next label appears.
const LM_TOGGLE_ID = (k) => `xrm-lm-${k}`;
const lmToggles = (n) => Array.from({ length: n }, (_, i) =>
  `<input type="checkbox" id="${LM_TOGGLE_ID(i + 1)}" class="xrm-lm-t" aria-label="Load more">`).join("");
const lmButton = (n) => `<div class="xrm-lm-wrap">`
  + Array.from({ length: n }, (_, i) =>
    `<label for="${LM_TOGGLE_ID(i + 1)}" class="xrm-load-more xrm-l${i + 1}">Load More</label>`).join("")
  + `</div>`;

// CSS + JS injected once (marker -> idempotent). `itemSelector` says which cards
// get incremental opening: .eael-grid-post for news, .xrm-proj for projects.
const LM_END = "<!--/xrm-lm-->";

// ALWAYS deletes the previous build's block first, then inserts the current one:
// this way pages carrying an old (broken addEventListener) block self-heal, and
// a repeated build produces a byte-identical result. All whitespace is INSIDE the marker region.
function stripLm(html) {
  const a = html.indexOf(LM_MARK);
  if (a === -1) return html;
  const b = html.indexOf(LM_END, a);
  if (b === -1) return html;
  return html.slice(0, a) + html.slice(b + LM_END.length);
}

function injectLoadMoreAssets(html, batches) {
  html = stripLm(html);
  // Clean up button/wrapper and toggle remnants from previous builds.
  // When removing the old button slot, leave a MARKER in its place: on the second
  // build the button is placed back in the same position (without this it would never be added again).
  html = html.replace(/<div class="(?:eael-load-more-button-wrap )?xrm-lm-wrap">[\s\S]*?<\/div>/g,
    GRID_CLOSE_MARK);
  html = html.replace(/<input type="checkbox" id="xrm-lm-\d+"[^>]*>/g, "");
  if (batches < 1) return html;                 // no batch to open -> no button either

  // Toggles at the START of body: the CSS sibling (~) selector can reach all cards.
  html = html.replace(/<body[^>]*>/, (m) => m + lmToggles(batches));
  // Button slot placed AFTER the grid (in place of the old EAEL button).
  html = html.replace(GRID_CLOSE_MARK, lmButton(batches));

  let steps = "";
  for (let k = 1; k <= batches; k++) {
    // batch k is visible only when checkbox k is checked.
    steps += `#xrm-lm-${k}:not(:checked) ~ * .xrm-b${k}{display:none!important}`;
    // The used label is hidden; the next label appears only after the previous one.
    steps += `#xrm-lm-${k}:checked ~ * .xrm-l${k}{display:none!important}`;
    if (k > 1) steps += `#xrm-lm-${k - 1}:not(:checked) ~ * .xrm-l${k}{display:none!important}`;
  }
  // When the last batch is also opened, the button slot is hidden entirely.
  steps += `#xrm-lm-${batches}:checked ~ * .xrm-lm-wrap{display:none!important}`;

  const block = `${LM_MARK}<style>`
    // THIS WAS THE ROOT CAUSE: EAEL's masonry layout positions cards with
    // position:absolute and calculates the container height with JS. In the static
    // export that JS (eael-post-grid.min.js) is MISSING -> the container stays at
    // a fixed height and newly opened cards were overlapping the sections below.
    // Real CSS grid: grows with content, no JS needed, no overflow.
    + `.eael-post-grid{display:grid!important;grid-template-columns:repeat(3,1fr);`
    + `gap:24px;height:auto!important;position:static!important;}`
    + `.eael-post-grid>.eael-grid-post{position:static!important;width:auto!important;`
    + `left:auto!important;top:auto!important;transform:none!important;margin:0!important;}`
    + `@media(max-width:1024px){.eael-post-grid{grid-template-columns:repeat(2,1fr);}}`
    + `@media(max-width:600px){.eael-post-grid{grid-template-columns:1fr;}}`
    // Checkbox is invisible but REMAINS FOCUSABLE (can be toggled with the keyboard Space key).
    //
    // position:FIXED, not absolute. Clicking a <label> focuses the control it
    // belongs to, and the browser scrolls that control into view. The checkboxes
    // sit at the very top of <body> (the ~ selector has to reach the cards from
    // there), so with position:absolute every "Load More" click threw the reader
    // back to the top of the page. A fixed element is always inside the viewport,
    // so there is nothing to scroll to.
    + `.xrm-lm-t{position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;`
    + `margin:0;padding:0;border:0;pointer-events:none}`
    + `.xrm-lm-wrap{text-align:center;margin:28px 0}`
    + `.xrm-load-more{display:inline-block;background:#004165;color:#fff;border:0;`
    + `border-radius:6px;padding:12px 30px;font-size:15px;font-weight:600;cursor:pointer}`
    + `.xrm-load-more:hover{opacity:.9}`
    + `.xrm-lm-t:focus-visible ~ * .xrm-load-more{outline:3px solid #6EC1E4;outline-offset:2px}`
    + steps
    + `</style>${LM_END}`;
  return html.includes("</body>") ? html.replace("</body>", block + "</body>") : html + block;
}

// Removes EAEL's dead AJAX button slot and leaves our own marker in its place;
// injectLoadMoreAssets places the button there.
const GRID_CLOSE_MARK = "<!--xrm-lm-btn-->";
function replaceEaelButton(html) {
  const wrapRe = /<div class="eael-load-more-button-wrap">[\s\S]*?<\/div>/;
  return wrapRe.test(html) ? html.replace(wrapRe, GRID_CLOSE_MARK) : html;
}

export function rebuildNewsGrid(html, news, { pageSize = GRID_SIZE } = {}) {
  const open = GRID_OPEN.exec(html);
  if (!open) return html;                        // no grid: leave untouched
  const start = open.index + open[0].length;
  const gridEnd = matchingDivEnd(html, start);
  if (gridEnd === -1) return html;
  // The first pageSize cards are always visible; the rest are split into BATCHES
  // of pageSize (xrm-b1, xrm-b2...). Each "Load More" click opens only the next batch.
  const cards = news.map((p, i) => {
    const c = renderCard(p);
    if (i < pageSize) return c;
    const batch = Math.floor((i - pageSize) / pageSize) + 1;
    return c.replace('class="eael-grid-post ', `class="eael-grid-post xrm-b${batch} `);
  });
  const batches = Math.max(0, Math.ceil((news.length - pageSize) / pageSize));
  html = html.slice(0, start) + "\n" + cards.join("") + "\n" + html.slice(gridEnd);
  html = replaceEaelButton(html);
  return injectLoadMoreAssets(html, batches);
}

// --- /projects/ grid: ALL projects, one card type, 2 SIDE BY SIDE ---
//
// The page used an Elementor "loop grid" widget: 24 projects were frozen as
// loop-items (elementor-grid-1 = SINGLE column on desktop) and a panel-added
// project never appeared in the list. Here the loop container's contents are
// regenerated from the index: old /xperiences/ projects and new ones both use
// the SAME card.
//
// Column count: widget class elementor-grid-1 -> elementor-grid-2. The theme CSS
// already has `.elementor-grid-2 .elementor-grid{grid-template-columns:repeat(2,1fr)}`
// -> no extra CSS needed (tablet 2, mobile 1 stays as-is).
const LOOP_OPEN = /<div class="elementor-loop-container elementor-grid"[^>]*>/;
const PROJ_CSS_MARK = "<!--xrm-proj-css-->";

// A post without a cover was leaving an EMPTY box in the card (projects published
// from the panel without uploading a cover). The site's own default image is used.
const DEFAULT_COVER = "/wp-content/uploads/2020/12/cropped-XRM-Default-Blog-Featured-Image-1.jpg";

export function renderProjectCard(post) {
  const url = escapeHtml(post.url || `/xperiences/${post.slug}/`);
  const title = escapeHtml(post.title || post.slug);
  const excerpt = escapeHtml(post.teaser || post.description || "");
  const src = coverSrc(post.cover) || DEFAULT_COVER;
  const media = src
    ? `<a class="xrm-proj-media" href="${url}" tabindex="-1">`
      + `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async"></a>`
    : "";
  return `<div class="xrm-proj e-loop-item" role="listitem">${media}`
    + `<div class="xrm-proj-body">`
    + `<h3 class="xrm-proj-title"><a href="${url}">${title}</a></h3>`
    + (excerpt ? `<p class="xrm-proj-ex">${excerpt}</p>` : "")
    + `<a class="xrm-proj-more" href="${url}">View Project</a>`
    + `</div></div>`;
}

// Card styles injected once (marker -> idempotent). Font/colors inherited from
// the site's own values; same visual language as the News cards.
function ensureProjectCss(html) {
  if (html.includes(PROJ_CSS_MARK)) return html;
  const css = `${PROJ_CSS_MARK}<style>`
    // BORDERLESS like News cards: no border, no background box.
    + `.xrm-proj{display:flex;flex-direction:column;background:transparent;border:0;}`
    + `.xrm-proj-media{display:block;}`
    + `.xrm-proj-media img{width:100%;height:230px;object-fit:cover;display:block;}`
    + `.xrm-proj-body{padding:14px 0 22px;}`
    + `.xrm-proj-title{margin:0 0 8px;font-size:21px;line-height:1.25;}`
    + `.xrm-proj-title a{color:#004165;text-decoration:none;}`
    + `.xrm-proj-title a:hover{color:#0068A3;}`
    + `.xrm-proj-ex{margin:0 0 14px;font-size:15px;line-height:1.6;color:#5a6b76;}`
    + `.xrm-proj-more{display:inline-block;color:#0068A3;font-weight:600;`
    + `font-size:14px;text-decoration:none;}`
    + `.xrm-proj-more:hover{text-decoration:underline;}`
    + `</style>`;
  return html.includes("</head>") ? html.replace("</head>", css + "</head>") : css + html;
}

// Elementor's AJAX "Load More" region: spinner + anchor + button + message.
// In the static site this AJAX does not work (the 28 projects remaining on the old
// page were unreachable), so the ENTIRE region is replaced with our client-side button.
const PROJ_LM_REGION =
  /<span class="e-load-more-spinner">[\s\S]*?<div class="e-load-more-message"><\/div>/;

// NO "Load More" on the projects page: all projects are shown directly.
//
// Why: on this page NO click's DEFAULT ACTION works -- neither a real mouse click
// nor a synthetic cb.click() toggles the checkbox (some layer on the page cancels
// the click). The CSS rule itself is correct: when the checkbox is checked manually
// all 54 cards open, meaning the user simply cannot toggle it.
// Instead of a broken button we show the full 54-card portfolio on one page.
// (The same toggle WORKS on the News page in THREE browsers; it stays there.)
export function rebuildProjectsGrid(html, projects) {
  const open = LOOP_OPEN.exec(html);
  if (!open) return html;                          // no loop grid: leave untouched
  const start = open.index + open[0].length;
  const end = matchingDivEnd(html, start);
  if (end === -1) return html;
  const cards = projects.map(renderProjectCard).join("");
  html = html.slice(0, start) + "\n" + cards + "\n" + html.slice(end);
  // Remove Elementor's dead AJAX load-more region (spinner+anchor+button+message).
  html = html.replace(PROJ_LM_REGION, "");
  // 2 columns on desktop: change only the loop-grid widget's column class.
  html = html.replace(
    /(<div class="elementor-element elementor-element-\w+ )elementor-grid-1( [^"]*elementor-widget-loop-grid")/,
    "$1elementor-grid-2$2");
  return ensureProjectCss(html);
}

// --- The "Other Xperiences" sidebar on a single project page ---
//
// It was a WordPress loop grid rendered ONCE, at export time, and then frozen into
// the HTML. All 54 project pages therefore carried the identical three cards, the
// list never rotated when a project was added, one of the three was a leftover
// duplicate page ("... - Copy"), the thumbnails belonged to other posts, and the
// page you were reading recommended ITSELF.
//
// Now it is rebuilt from the content index on every build, like every other grid
// on this site: newest first, the current page removed, real covers. Still no
// JavaScript -- the cards are plain HTML.
//
// The heading is also renamed. The menu and the listing page say "Projects" while
// the breadcrumb and this heading said "Xperiences"; two names for one thing. The
// URLs stay /xperiences/... (F12), only the visible words change.
const RELATED_COUNT = 3;
const RELATED_HEADING = /(<h3 class="elementor-heading-title[^"]*">)\s*Other Xperiences\s*(<\/h3>)/i;
// Visible breadcrumb. Its link also pointed at https://www.xr-masters.com/xperiences/
// -- an absolute URL to the old WordPress host, for a page that does not exist here.
// The listing lives at /projects/.
const BREADCRUMB = /<a href="https:\/\/www\.xr-masters\.com\/xperiences\/" itemprop="item"><span itemprop="name">Xperiences<\/span><\/a>/g;
const BREADCRUMB_FIXED = '<a href="/projects/" itemprop="item"><span itemprop="name">Projects</span></a>';
// The same crumb in the JSON-LD graph, so Google sees the same word.
const BREADCRUMB_LD = /("item":"https:\/\/www\.xr-masters\.com\/xperiences\/","name":)"Xperiences"/g;

export function rebuildRelatedProjects(html, projects, currentSlug) {
  html = html.replace(BREADCRUMB, BREADCRUMB_FIXED).replace(BREADCRUMB_LD, '$1"Projects"');
  const heading = RELATED_HEADING.exec(html);
  if (!heading) return html;                       // page has no such sidebar
  html = html.replace(RELATED_HEADING, "$1Other Projects$2");

  // The loop container belonging to THIS heading is the first one after it.
  const from = heading.index;
  const open = LOOP_OPEN.exec(html.slice(from));
  if (!open) return html;
  const start = from + open.index + open[0].length;
  const end = matchingDivEnd(html, start);
  if (end === -1) return html;

  const picks = projects
    .filter((p) => p.slug !== currentSlug)         // never recommend the page you are on
    .slice(0, RELATED_COUNT);
  if (!picks.length) return html;
  const cards = picks.map(renderProjectCard).join("");
  html = html.slice(0, start) + "\n" + cards + "\n" + html.slice(end);
  return ensureProjectCss(html);
}

// Hidden cards have class "xrm-proj xrm-lm-hidden e-loop-item" -> check by prefix.
export function countProjectCards(html) {
  return (html.match(/<div class="xrm-proj[ "]/g) || []).length;
}
