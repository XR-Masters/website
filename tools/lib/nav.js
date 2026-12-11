// Adds a CSS-ONLY dropdown menu to the "Solutions" item in the nav.
//
// NO JavaScript: on these pages WP Rocket's "delay JS" layer and EAEL's
// handlers sabotage click/listener binding (observed with Load More). The
// dropdown opens with pure CSS :hover -> no plugin can break it.
//
// The old /our-solutions-2-2/ page has been RETIRED: Solutions in the nav no
// longer LINKS there (the link was removed; it only opens the menu); the page
// was not deleted and can still be reached by typing its full URL.

import { escapeHtml } from "./sanitize.js";

const SPOT = "<!--xrm-sol-->";          // where the menu goes (permanent marker)
const CSS_MARK = "<!--xrm-nav-->";
const CSS_END = "<!--/xrm-nav-->";
// Attribute-tolerant: when an id was added to the menu (id="xrm-solutions") this
// pattern could no longer find the old one -> strip() was not cleaning it up,
// and every build added ONE MORE MENU (two elements with the same id).
// The pattern no longer inspects the ul's attributes.
const MENU_RE = /<ul\b[^>]*class="xrm-sol-menu"[^>]*>[\s\S]*?<\/ul>/g;

// The menu is now fed from the CONTENT INDEX: when a solution is published
// from the panel it automatically appears in the list (no separate location to update).
// solutionItems converts solutions entries from posts-index.json into menu items.
export function solutionItems(entries) {
  const seen = new Set();
  const items = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || entry.category !== "solutions") continue;
    const item = { title: entry.title || entry.slug, url: entry.url || `/solution/${entry.slug}/` };
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    items.push(item);
  }
  return items;
}

// How many items are visible in the menu at once; extras SCROLL (menu does not grow).
export const VISIBLE_ITEMS = 8;

// Only http(s) and site-relative paths; schemes like javascript:/data: are rejected (F4).
function safeUrl(url) {
  const s = String(url ?? "").trim();
  if (!s || s.startsWith("//")) return null;
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (m) return /^https?$/i.test(m[1]) ? s : null;
  return s.startsWith("/") ? s : null;
}

function menuHtml(items) {
  const li = items.map((s) => {
    const url = safeUrl(s.url);
    if (!url) return "";
    const ext = /^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : "";
    return `<li><a href="${escapeHtml(url)}"${ext}>${escapeHtml(s.title)}</a></li>`;
  }).join("");
  return `<ul id="xrm-solutions" class="xrm-sol-menu">${li}</ul>`;
}

function css() {
  return `${CSS_MARK}<style>`
    + `.e-n-menu-item:has(.xrm-sol-menu){position:relative}`
    + `.xrm-sol-menu{display:none;position:absolute;top:100%;left:0;z-index:9999;`
    + `min-width:250px;max-height:${VISIBLE_ITEMS * 44}px;overflow-y:auto;`
    + `margin:0;padding:6px 0;list-style:none;background:#fff;`
    + `border:1px solid #e3e8ec;border-radius:6px;box-shadow:0 10px 28px rgba(0,0,0,.14)}`
    // Stays open while heading/menu is hovered or keyboard-focused.
    + `.e-n-menu-item:hover .xrm-sol-menu,.xrm-sol-menu:hover{display:block}`
    + `.e-n-menu-item:focus-within .xrm-sol-menu{display:block}`
    + `.xrm-sol-menu li{margin:0;padding:0;list-style:none}`
    + `.xrm-sol-menu a{display:block;padding:10px 18px;font-size:15px;line-height:1.3;`
    + `color:#004165;text-decoration:none;white-space:nowrap}`
    + `.xrm-sol-menu a:hover{background:#f0f6fa;color:#0068A3}`
    // Scrollbar when more than 8 items: menu does not grow.
    + `.xrm-sol-menu::-webkit-scrollbar{width:8px}`
    + `.xrm-sol-menu::-webkit-scrollbar-thumb{background:#c7d3db;border-radius:4px}`
    // MOBILE: no :hover on touch -> list stays OPEN in the hamburger menu
    // (indented sub-list). Without this, solutions were unreachable on phones.
    + `@media(max-width:1024px){`
    // Mobile panel: <li> is horizontal flex -- the list was sliding next to/below the heading.
    // Setting it to block stacks the heading and list vertically.
    + `.e-n-menu-heading>.e-n-menu-item:has(.xrm-sol-menu){display:block!important;width:100%}`
    // Elementor's mobile panel is TRANSPARENT: page content was visible through
    // the list -> we give the list its own opaque background.
    + `.xrm-sol-menu{display:block;position:relative;top:auto;left:auto;z-index:2;max-height:none;`
    + `overflow:visible;min-width:0;margin:2px 10px 10px;padding:6px 0 6px 12px;`
    + `background:#fff;border:0;border-left:3px solid #6EC1E4;border-radius:0;`
    + `box-shadow:0 2px 10px rgba(0,0,0,.08)}`
    + `.xrm-sol-menu a{padding:9px 12px;font-size:14px;white-space:normal;color:#004165}`
    + `}`
    + `</style>${CSS_END}`;
}

function strip(html) {
  html = html.replace(MENU_RE, "");
  const a = html.indexOf(CSS_MARK);
  if (a === -1) return html;
  const b = html.indexOf(CSS_END, a);
  return b === -1 ? html : html.slice(0, a) + html.slice(b + CSS_END.length);
}

// Finds the Solutions link in the nav: removes the href (no longer links to the
// retired page) and places the menu immediately after the heading.
const SOL_HREF = /\s*href="(?:https?:\/\/(?:www\.)?xr-masters\.com)?\/our-solutions-2-2\/"/;

// The old site answered "Contact Us" with an Elementor popup overlay (library
// id 4561). Every page still carried that hidden ~13 KB form. Contact Us is a
// real page now (/contact-us/), so the popup is dead weight that can still be
// opened by a stray anchor -- it goes out at build time.
//
// Balanced <div> scan: the block is full of nested divs, so a lazy regex would
// cut it in the wrong place.
const POPUP_OPEN = /<div\b[^>]*data-elementor-type="popup"[^>]*>/;
const DIV_TAG = /<div\b|<\/div>/g;

export function stripContactPopup(html) {
  for (;;) {
    const open = POPUP_OPEN.exec(html);
    if (!open) return html;
    DIV_TAG.lastIndex = open.index;
    let depth = 0, end = -1, tag;
    while ((tag = DIV_TAG.exec(html))) {
      depth += tag[0] === "</div>" ? -1 : 1;
      if (depth === 0) { end = tag.index + tag[0].length; break; }
    }
    if (end === -1) return html;              // unbalanced: leave the page alone
    html = html.slice(0, open.index) + html.slice(end);
  }
}

function routeOldNavigation(html) {
  html = stripContactPopup(html);

  html = html.replace(/\bdata-settings="([^"]*)"/g, (attribute, raw) => {
    let settings;
    try {
      settings = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    } catch { return attribute; }
    if (!Array.isArray(settings.menu_items)) return attribute;
    let changed = false;
    for (const item of settings.menu_items) {
      if (item.item_title === "Solutions") {
        item.item_link = { ...item.item_link, url: "#xrm-solutions" };
        delete item.__dynamic__;
        changed = true;
      } else if (item.item_title === "Contact Us") {
        item.item_link = { ...item.item_link, url: "/contact-us/" };
        delete item.__dynamic__;
        changed = true;
      }
    }
    return changed ? `data-settings="${escapeHtml(JSON.stringify(settings))}"` : attribute;
  });

  html = html.replace(/\bhref="([^"]*)"/gi, (attribute, href) => {
    let decoded = href;
    try { decoded = decodeURIComponent(href); } catch { /* keep raw URL */ }
    const popup = /elementor-action.*popup:open/i.test(decoded)
      && decoded.includes("eyJpZCI6IjQ1NjEi");
    const contactHash = /^(?:https?:\/\/(?:www\.)?xr-masters\.com)?\/?#contact-us\/?$/i.test(decoded);
    return popup || contactHash ? 'href="/contact-us/"' : attribute;
  });

  return html.replace(
    /<script\b[^>]*data-popup-trigger="contact-us-popup-trigger-code"[^>]*>[\s\S]*?<\/script>/i,
    '<script>if (window.location.hash === "#contact-us") window.location.replace("/contact-us/");</script>',
  );
}

export function injectSolutionsDropdown(html, items) {
  html = strip(html);
  html = routeOldNavigation(html);

  // The menu's position is held by the MARKER. The first pass drops the href and
  // leaves the marker; on subsequent builds the href is gone and the marker keeps
  // the menu in the same place (without it the dropdown would vanish on the second build).
  let at = html.indexOf(SPOT);
  if (at !== -1) {
    at += SPOT.length;
  } else {
    const m = SOL_HREF.exec(html);
    if (!m) return html;                     // no Solutions nav on this page
    // Stay focused on the menu instead of navigating to the retired Solutions page.
    html = html.slice(0, m.index) + ' href="#xrm-solutions" aria-haspopup="true"' + html.slice(m.index + m[0].length);
    // Place the marker AFTER the </div> that wraps the heading (first </div> after </a>).
    const close = html.indexOf("</div>", m.index);
    if (close === -1) return html;
    at = close + "</div>".length;
    html = html.slice(0, at) + SPOT + html.slice(at);
    at += SPOT.length;
  }
  if (!Array.isArray(items) || !items.length) return html;
  html = html.slice(0, at) + menuHtml(items) + html.slice(at);
  return html.includes("</head>")
    ? html.replace("</head>", css() + "</head>")
    : css() + html;
}
