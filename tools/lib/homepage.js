// Fills the sections of the homepage from the content index. All injectors are
// IDEMPOTENT: running them on the same homepage repeatedly produces the same result
// (locally every post triggers runBuild; on Railway every deploy starts from a clean
// homepage via COPY . . -- neither path should multiply content).
//
// RULES:
//  - Most Recent (News grid): the 9 newest news posts (ALL of them). Featured/Media
//    is an ADDITIONAL placement and does not remove the post from the grid.
//    build.js filters and passes them in.
//  - Customer Success: logos use an HONOUR SYSTEM -- they are added and STAY, no limit.
//    Injected logos live between <!--xrm-cs--> markers; each build deletes the old
//    block first then writes the current one -> removing a CS post also removes its logo.
//  - Featured: grid of the 2 BIG posts under "Updates & Recent" (desktop-2);
//    the 2 newest featured posts go to the front, existing ones are kept.
//    There is NO separate "Featured" strip.
//  - 9-grid (desktop-3) and Featured (desktop-2) are told apart by their column class.

import { escapeHtml } from "./sanitize.js";

// Cover images on panel cards are fitted into a FIXED thumbnail box
// (object-fit: cover), otherwise a portrait/square cover (e.g. 1920x1884 headshot)
// comes out enormous. Applied ONLY to our cards (xrm-home-card / xrm-media-card);
// other WP grids on the page are unaffected. Idempotent: marker, injected once.
const CARD_CSS_MARK = "<!--xrm-card-css-->";
export function ensureCardCss(html) {
  if (html.includes(CARD_CSS_MARK)) return html;
  const css = `${CARD_CSS_MARK}<style>`
    + `.xrm-home-card .post-grid-thumbnail{overflow:hidden;border-radius:8px;}`
    + `.xrm-home-card .post-grid-thumbnail img{width:100%;height:200px;object-fit:cover;display:block;}`
    + `.wpcap-grid-desktop-2 .xrm-home-card .post-grid-thumbnail img{height:240px;}`
    + `.xrm-media-card .elementor-post__thumbnail img{width:100%;height:180px;object-fit:cover;display:block;}`
    + `</style>`;
  return html.includes("</head>") ? html.replace("</head>", css + "</head>") : css + html;
}

function coverSrc(cover) {
  if (!cover) return null;
  const s = String(cover);
  if (/^https?:\/\//i.test(s)) return s;
  return "/" + s.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// Homepage "elementor-blog-posts" (wpcap) card skeleton; plain <img> (single cover).
export function renderHomeCard(post) {
  const url = escapeHtml(post.url || `/${post.slug}/`);
  const title = escapeHtml(post.title || post.slug);
  const excerpt = escapeHtml(post.teaser || post.description || "");
  const id = post.id ?? 0;
  const src = coverSrc(post.cover);
  const thumbClass = src ? " has-post-thumbnail" : "";
  const thumb = src
    ? `\n            <div class="post-grid-thumbnail"><a href="${url}">`
      + `<img decoding="async" src="${escapeHtml(src)}" `
      + `class="attachment-medium_large size-medium_large wp-post-image" alt=""></a></div>`
    : "";
  return `<article id="post-${id}" class="wpcap-post xrm-home-card post-${id} post type-post status-publish format-standard${thumbClass} hentry category-blog wpbf-post">
            <div class="post-grid-inner">${thumb}
                <div class="post-grid-text-wrap">
                    <h3 class="title"><a href="${url}">${title}</a></h3>
                    <div class="post-grid-meta"><span class="post-categories"><a href="/news/" rel="category tag">Blog</a></span></div>
                    <div class="post-grid-excerpt"><p>${excerpt}</p></div>
                    <a class="read-more-btn" href="${url}">Read More »</a>
                </div>
            </div><!-- .blog-inner -->
        </article>`;
}

// openEnd (index AFTER the opening <div ...>) -> index of the matching </div>.
// Counts nested divs to find the correct closing tag (no single-level regex problem).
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

// Post grid (9-slot): the 3-column grid under "Updates & Recent". The Featured
// grid is 2-column (desktop-2), so we tell them apart by their column class.
const RECENT_OPEN = /<div class="wpcap-grid-container[^"]*wpcap-grid-desktop-3[^"]*">/;

// Post grid: COMPLETELY regenerates the News grid from the index (newest N, by date).
// `posts` arrives already sorted and trimmed by the caller; the grid content is
// replaced exactly with them. This way the grid always shows the newest N posts on
// every publish (regardless of publish order). Old WordPress cards are replaced by
// the generated ones (intended behaviour).
export function fillRecent(html, posts, { limit = 9 } = {}) {
  const m = RECENT_OPEN.exec(html);
  if (!m) return html;
  const innerStart = m.index + m[0].length;
  const closeIdx = matchingDivEnd(html, innerStart);
  if (closeIdx === -1) return html;
  const cards = posts.slice(0, limit).map(renderHomeCard);
  return `${html.slice(0, innerStart)}\n${cards.join("\n")}\n${html.slice(closeIdx)}`;
}

// Featured container: grid of the 2 BIG posts under "Updates & Recent" (2-column).
const FEATURED_OPEN = /<div class="wpcap-grid-container[^"]*wpcap-grid-desktop-2[^"]*">/;

// Featured: prepends the newest featured posts to the front of the existing 2-big-post
// grid, deduplicates by post-id (idempotent), and trims to 2. There is NO separate
// "Featured" strip or heading. If there are no featured posts, the existing 2 big
// posts are left untouched.
// renderHomeCard markup is the same as this widget's (wpcap-post). Same pattern as fillMedia.
export function fillFeatured(html, posts, { limit = 2 } = {}) {
  const m = FEATURED_OPEN.exec(html);
  if (!m) return html;
  const innerStart = m.index + m[0].length;
  const closeIdx = matchingDivEnd(html, innerStart);
  if (closeIdx === -1) return html;
  const inner = html.slice(innerStart, closeIdx);
  const existing = [...inner.matchAll(/<article[\s\S]*?<\/article>/g)].map((x) => x[0]);
  // Remove panel cards (xrm-home-card) we injected in a previous build so a featured
  // post DELETED from the panel does not stay stuck in the grid; only real legacy WP
  // big posts remain. Idempotent: every build produces the same result.
  const legacy = existing.filter((a) => !a.includes("xrm-home-card"));
  const cards = [...posts.map(renderHomeCard), ...legacy].slice(0, limit);
  return `${html.slice(0, innerStart)}\n${cards.join("\n")}\n${html.slice(closeIdx)}`;
}

// --- Media Coverage: "posts.classic" widget (elementor-post markup) ---

export function renderMediaCard(post) {
  const url = escapeHtml(post.url || `/${post.slug}/`);
  const title = escapeHtml(post.title || post.slug);
  const excerpt = escapeHtml(post.teaser || post.description || "");
  const id = post.id ?? 0;
  const src = coverSrc(post.cover);
  const thumbClass = src ? " has-post-thumbnail" : "";
  const thumb = src
    ? `<a class="elementor-post__thumbnail__link" href="${url}" tabindex="-1">`
      + `<div class="elementor-post__thumbnail"><img src="${escapeHtml(src)}" `
      + `class="attachment-medium size-medium" alt=""></div></a>`
    : "";
  return `<article class="elementor-post xrm-media-card elementor-grid-item post-${id} post type-post status-publish format-standard${thumbClass} hentry category-blog category-media-coverage wpbf-post" role="listitem">
${thumb}
    <div class="elementor-post__text">
      <h3 class="elementor-post__title"><a href="${url}">${title}</a></h3>
      <div class="elementor-post__excerpt"><p>${excerpt}</p></div>
      <a class="elementor-post__read-more" href="${url}" tabindex="-1">Read More »</a>
    </div>
</article>`;
}

const MEDIA_OPEN = /<div class="elementor-posts-container[^"]*"[^>]*>/;

// Prepend the newest Media posts to the Media Coverage widget (limit 2).
// Same pattern as fillFeatured: remove previously injected panel cards (xrm-media-card)
// -> a deleted media post does not stay stuck in the grid; legacy WP cards remain.
export function fillMedia(html, posts, { limit = 2 } = {}) {
  const m = MEDIA_OPEN.exec(html);
  if (!m) return html;
  const innerStart = m.index + m[0].length;
  const closeIdx = matchingDivEnd(html, innerStart);
  if (closeIdx === -1) return html;
  const inner = html.slice(innerStart, closeIdx);
  const existing = [...inner.matchAll(/<article[\s\S]*?<\/article>/g)].map((x) => x[0]);
  const legacy = existing.filter((a) => !a.includes("xrm-media-card"));
  const cards = [...posts.map(renderMediaCard), ...legacy].slice(0, limit);
  return `${html.slice(0, innerStart)}\n${cards.join("\n")}\n${html.slice(closeIdx)}`;
}

// --- Customer Success: logo carousel (swiper reflogo slides) ---
// RULE 4: homepage shows LOGO only; clicking goes to the post (logo is required).

export function renderLogoSlide(post) {
  const url = escapeHtml(post.url || `/${post.slug}/`);
  const logo = coverSrc(post.logo);
  if (!logo) return "";                         // Customer Success without a logo is not shown
  const id = post.id ?? 0;
  const title = escapeHtml(post.title || post.slug);
  return `<div data-elementor-type="loop-item" data-elementor-id="8032" class="elementor elementor-8032 swiper-slide e-loop-item e-loop-item-${id} post-${id} elementor_reflogo type-elementor_reflogo status-publish hentry wpbf-post" data-elementor-post-type="elementor_library" role="group" aria-roledescription="slide">
<section class="elementor-section elementor-top-section elementor-element elementor-element-6702d02 elementor-section-full_width elementor-section-height-default" data-id="6702d02" data-element_type="section">
<div class="elementor-container elementor-column-gap-default">
<div class="elementor-column elementor-col-100 elementor-top-column elementor-element elementor-element-a48c2f5" data-id="a48c2f5" data-element_type="column">
<div class="elementor-widget-wrap elementor-element-populated">
<div class="elementor-element elementor-element-38d2c4b elementor-widget elementor-widget-image" data-id="38d2c4b" data-element_type="widget" data-widget_type="image.default">
<div class="elementor-widget-container">
<a href="${url}"><img decoding="async" src="${escapeHtml(logo)}" class="attachment-thumbnail size-thumbnail" alt="${title}"></a>
</div>
</div>
</div>
</div>
</div>
</section>
</div>`;
}

const CS_OPEN = /<div class="swiper-wrapper" aria-live="off">/;

// Injected panel logos live between these two markers. The existing WordPress logos
// in the carousel (outside the markers) are NEVER touched; strip removes only our region.
const CS_MARK = "<!--xrm-cs-->";
const CS_MARK_END = "<!--/xrm-cs-->";

function stripCustomerSuccess(html) {
  const a = html.indexOf(CS_MARK);
  if (a === -1) return html;
  const b = html.indexOf(CS_MARK_END, a);
  if (b === -1) return html;
  return html.slice(0, a) + html.slice(b + CS_MARK_END.length);
}

// Prepend Customer Success logos to the FRONT of the carousel. ALWAYS deletes the
// previous injected region first, then writes the current one: idempotent (repeated
// builds do not multiply) and when a CS post is deleted from the panel its logo also
// disappears. Existing WP logos (outside markers) are not touched.
// Honour system -> no limit, all are kept.
export function fillCustomerSuccess(html, posts) {
  html = stripCustomerSuccess(html);
  const fresh = posts.map(renderLogoSlide).filter(Boolean);   // posts without a logo are filtered out
  if (!fresh.length) return html;
  const m = CS_OPEN.exec(html);
  if (!m) return html;
  const at = m.index + m[0].length;
  // All whitespace is INSIDE the marker region: strip undoes it completely, so
  // even whitespace does not grow on repeated builds (byte-for-byte idempotent).
  return `${html.slice(0, at)}${CS_MARK}\n${fresh.join("\n")}\n${CS_MARK_END}${html.slice(at)}`;
}
