// The shell: head, header, navigation, footer. One file, used by every page (L2).
// Nothing else in the codebase is allowed to emit a header or a footer.
import { existsSync, readFileSync } from 'node:fs';
import { escapeHtml } from '../src/lib/sanitize.js';
import { plaintext } from '../src/lib/richtext.js';
import { getType } from '../src/lib/types.js';
import { absolute } from '../src/lib/urls.js';
import { image, link } from '../src/lib/blocks.js';
import { bySection, newest, solutionsInOrder } from '../src/lib/index-query.js';

/**
 * The real mark from the brand, which already carries the word "Masters" — so the
 * link is labelled rather than repeating it in text beside the image.
 */
export function logo(site) {
  return `<a class="logo" href="/" aria-label="${escapeHtml(site.name)} — home">` +
    image('/brand/xr-masters-mark.webp', '', { width: 220, height: 215, lazy: false }) +
    `</a>`;
}

function panelItems(index, type) {
  const t = getType(type);
  return newest(index, { type, limit: 3 }).map((item) => `
          <li class="np-item">
            <a href="${escapeHtml(item.url)}">
              ${item.cover ? image(item.cover, '', { width: 160, height: 90 }) : ''}
              <span class="np-title">${plaintext(item.title)}</span>
            </a>
          </li>`).join('') + `
          <li class="np-all"><a href="${escapeHtml(t.urlBase)}">See all ${plaintext(t.plural.toLowerCase())}</a></li>`;
}

function solutionsPanel(index) {
  const items = solutionsInOrder(index).map((s) => `
          <li class="np-item np-solution">
            <a href="${escapeHtml(s.url)}">
              ${s.icon ? image(s.icon, '', { width: 32, height: 32, className: 'np-icon' }) : ''}
              <span class="np-title">${plaintext(s.title)}</span>
              <span class="np-summary">${plaintext(s.summary || s.teaser || '')}</span>
            </a>
          </li>`).join('') + `
          <li class="np-all"><a href="/solutions/">See all solutions</a></li>`;
  return items;
}

/**
 * The navigation (Part 10). Opens on hover and on focus-within, so Tab reaches it;
 * no JavaScript anywhere in it.
 */
export function navigation({ nav, index, currentUrl }) {
  const items = nav.primary.map((item, i) => {
    const current = item.href === currentUrl ? ' aria-current="page"' : '';
    const active = currentUrl.startsWith(item.href) && item.href !== '/' ? ' data-section="true"' : '';
    if (!item.panel) {
      const href = escapeHtml(item.href);
      const external = /^https?:/.test(item.href);
      return `
      <li class="nav-item">${external
        ? link(item.href, item.label, { className: 'nav-link' })
        : `<a class="nav-link" href="${href}"${current}${active}>${plaintext(item.label)}</a>`}</li>`;
    }
    const list = item.panel === 'solutions' ? solutionsPanel(index) : panelItems(index, item.panel);
    const panelId = `nav-panel-${i}`;
    return `
      <li class="nav-item has-panel">
        <a class="nav-link" href="${escapeHtml(item.href)}"${current}${active} aria-describedby="${panelId}">${plaintext(item.label)}</a>
        <div class="nav-panel" id="${panelId}">
          <ul class="np-list">${list}
          </ul>
        </div>
      </li>`;
  }).join('');

  return `
  <nav class="nav" aria-label="Main">
    <input class="nav-toggle" type="checkbox" id="nav-toggle" />
    <label class="nav-burger" for="nav-toggle">
      <span class="nav-burger-bars" aria-hidden="true"></span>
      <span class="nav-burger-text">Menu</span>
    </label>
    <ul class="nav-list">${items}
    </ul>
  </nav>`;
}

export function header({ site, nav, index, currentUrl }) {
  return `<header class="site-header">
  <div class="wrap header-inner">
    ${logo(site)}
    ${navigation({ nav, index, currentUrl })}
  </div>
</header>`;
}

/** The newsletter sign-up the old site had in its footer on every page: name, email
 *  and a button, posted to /newsletter/ like the form page (11.2), plus the consent
 *  box the privacy rules ask for. Until a form service is connected it offers the
 *  email address instead, never a form that goes nowhere. */
function newsletterSignup(site, action) {
  const n = site.newsletter;
  if (!n) return '';
  const email = site.contact.email;
  const body = action ? `<form class="footer-newsletter-form" method="post" action="${escapeHtml(action)}">
      <input type="hidden" name="form" value="newsletter" />
      <input type="hidden" name="opened_at" value="0" />
      <div class="honeypot" aria-hidden="true">
        <label for="nl-company_website">Leave this field empty</label>
        <input id="nl-company_website" name="company_website" type="text" tabindex="-1" autocomplete="off" />
      </div>
      <label class="sr-only" for="nl-name">Name</label>
      <input id="nl-name" name="name" type="text" placeholder="Name" required minlength="2" autocomplete="name" />
      <label class="sr-only" for="nl-email">Email</label>
      <input id="nl-email" name="email" type="email" placeholder="Email" required autocomplete="email" />
      <button class="btn btn-primary" type="submit">${plaintext(n.cta?.label || 'Join Our Newsletter')}</button>
      <label class="footer-newsletter-consent" for="nl-consent">
        <input id="nl-consent" name="consent" type="checkbox" value="yes" required />
        <span>${plaintext(n.consent || 'Yes, send me the XR Masters newsletter.')} <a href="/privacy-policy/">Privacy policy</a></span>
      </label>
    </form>`
    : `<p class="footer-newsletter-form"><a class="btn btn-primary" href="mailto:${escapeHtml(email)}?subject=Newsletter">${plaintext(n.cta?.label || 'Join Our Newsletter')}</a></p>`;
  return `<div class="wrap footer-newsletter">
    <div>
      <h2 class="footer-newsletter-head">${plaintext(n.title)}</h2>
      ${n.text ? `<p class="footer-newsletter-text">${plaintext(n.text)}</p>` : ''}
    </div>
    ${body}
  </div>`;
}

export function footer({ site, index, newsletterAction = '' }) {
  const solutions = solutionsInOrder(index).map((s) =>
    `<li><a href="${escapeHtml(s.url)}">${plaintext(s.title)}</a></li>`).join('');
  // The old site carried its press coverage above the footer menus on every page,
  // not on the homepage alone: two posts, each with its own magazine cover. The
  // covers are portrait, so nothing here crops them to a card shape.
  const press = bySection(index, 'media', { limit: 2 });
  const mediaBand = press.length ? `<div class="wrap footer-media">
    <h2 class="footer-media-head">${plaintext(site.sections?.media || 'Media coverage')}</h2>
    <ul class="footer-media-list">${press.map((i) => `
      <li>
        <a class="footer-media-item" href="${escapeHtml(i.url)}">
          ${i.cover ? image(i.cover, '', { width: 240, height: 338, className: 'footer-media-cover' }) : ''}
          <span class="footer-media-title">${plaintext(i.title)}</span>
        </a>
      </li>`).join('')}</ul>
    <p class="footer-media-more"><a href="/news/">${plaintext(site.sections?.mediaLink || 'More media stories')}</a></p>
  </div>` : '';
  const col = (links) => links.map((l) =>
    `<li>${/^https?:/.test(l.href) ? link(l.href, l.label) : `<a href="${escapeHtml(l.href)}">${plaintext(l.label)}</a>`}</li>`).join('');
  return `<footer class="site-footer">
  ${newsletterSignup(site, newsletterAction)}
  ${mediaBand}
  <div class="wrap footer-grid">
    <div class="footer-col footer-brand">
      ${logo(site)}
      <p class="footer-claim">${plaintext(site.claim)}</p>
      <p class="footer-contact"><a href="mailto:${escapeHtml(site.contact.email)}">${plaintext(site.contact.email)}</a></p>
    </div>
    <div class="footer-col">
      <h2 class="footer-head">Solutions</h2>
      <ul class="footer-list">${solutions || '<li class="muted">Coming soon</li>'}</ul>
    </div>
    <div class="footer-col">
      <h2 class="footer-head">Company</h2>
      <ul class="footer-list">${col(site.footer.company)}</ul>
    </div>
    <div class="footer-col">
      <h2 class="footer-head">Legal</h2>
      <ul class="footer-list">${col(site.footer.legal)}</ul>
      <ul class="footer-social">${col(site.socials)}</ul>
    </div>
  </div>
  <div class="wrap footer-bottom">
    <p>&copy; ${plaintext(site.legalName)}. All rights reserved.</p>
  </div>
</footer>`;
}

/**
 * The 60-character title of 13.1. Many migrated titles are longer than that on
 * their own, so the site name is dropped first and only then is the title cut,
 * always at a word boundary. The h1 always shows the whole title.
 */
export function pageTitle(title, siteName) {
  const full = title === siteName ? siteName : `${title} · ${siteName}`;
  if (full.length <= 60) return full;
  if (title.length <= 60) return title;
  const cut = title.slice(0, 59);
  const at = cut.lastIndexOf(' ');
  return `${(at > 30 ? cut.slice(0, at) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

/** The 160-character description of 13.1, cut at a word boundary. */
export function metaDescription(text) {
  const clean = String(text || '').trim();
  if (clean.length <= 160) return clean;
  const cut = clean.slice(0, 159);
  const at = cut.lastIndexOf(' ');
  return `${(at > 100 ? cut.slice(0, at) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

function jsonLdBlock(data) {
  // JSON-LD is generated from the same index as the page, so it cannot disagree
  // with it (13.2). Serialised with the one escape a script block needs.
  const json = JSON.stringify(data, null, 0).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

function organizationLd(site, baseUrl) {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: site.name,
      url: absolute(baseUrl, '/'),
      description: site.description,
      sameAs: site.socials.map((s) => s.href)
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: site.name,
      url: absolute(baseUrl, '/')
    }
  ];
}

/** LinkedIn, WhatsApp and Outlook show no WebP in a link preview and pick another
 *  picture from the page instead, so a shared link uses the JPEG copy beside the cover
 *  (tools/responsive-images.js writes it) when there is one. */
const ROOT = new URL('../', import.meta.url);
const onDisk = (src) => ['', 'public/'].map((dir) => new URL(dir + src.slice(1), ROOT)).find(existsSync);
export function shareable(src) {
  const jpg = src.replace(/\.webp$/, '-share.jpg');
  return jpg !== src && onDisk(jpg) ? jpg : src;
}

/** Width and height of a PNG or JPEG from its header. WhatsApp shows the large
 *  picture in a preview only when the page states them. null when unknown. */
export function imageSize(src) {
  const file = onDisk(src);
  if (!file) return null;
  const b = readFileSync(file);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    // A start-of-frame marker (C0 to CF, except C4, C8 and CC) holds the size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  }
  return null;
}

/**
 * One page, whole and complete. There is no inject-into-existing-HTML path in
 * this codebase (L1).
 */
export function page({
  site, nav, index, baseUrl, cssHref, jsHref, sceneHref, newsletterAction = '',
  url, title, description, cover, coverAlt, ogType = 'website',
  noindex = false, bodyClass = '', main, jsonLd = [], lang = 'en'
}) {
  const fullTitle = pageTitle(title, site.name);
  const canonical = absolute(baseUrl, url);
  // A link shared without a picture looks broken, so the grey default stands in.
  const ogSrc = shareable(cover || site.defaultCover || '/brand/default-cover.webp');
  const ogImage = absolute(baseUrl, ogSrc);
  const ogSize = imageSize(ogSrc);
  const ogMime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' }[ogSrc.split('.').pop().toLowerCase()];
  const ld = [...organizationLd(site, baseUrl), ...jsonLd];
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${plaintext(fullTitle)}</title>
<meta name="description" content="${escapeHtml(metaDescription(description || site.description))}" />
<link rel="canonical" href="${escapeHtml(canonical)}" />
${noindex ? '<meta name="robots" content="noindex, nofollow" />\n' : ''}<meta property="og:site_name" content="${escapeHtml(site.name)}" />
<meta property="og:type" content="${escapeHtml(ogType)}" />
<meta property="og:title" content="${escapeHtml(title)}" />
<meta property="og:description" content="${escapeHtml(metaDescription(description || site.description))}" />
<meta property="og:url" content="${escapeHtml(canonical)}" />
${ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}" />
${ogMime ? `<meta property="og:image:type" content="${ogMime}" />\n` : ''}${ogSize ? `<meta property="og:image:width" content="${ogSize[0]}" />\n<meta property="og:image:height" content="${ogSize[1]}" />\n` : ''}<meta property="og:image:alt" content="${escapeHtml(coverAlt || title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="${escapeHtml(ogImage)}" />
` : '<meta name="twitter:card" content="summary" />\n'}<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png" />
<link rel="icon" href="/favicon-512.png" sizes="512x512" type="image/png" />
<link rel="apple-touch-icon" href="/favicon-180.png" />
<link rel="preload" href="/fonts/montserrat-700-latin.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/roboto-400-latin.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="${escapeHtml(cssHref)}" />
<link rel="alternate" type="application/rss+xml" title="${escapeHtml(site.name)} news" href="/feed.xml" />
${ld.map(jsonLdBlock).join('\n')}
</head>
<body class="${escapeHtml(bodyClass)}">
<a class="skip-link" href="#main">Skip to content</a>
${header({ site, nav, index, currentUrl: url })}
<main id="main" class="site-main">
${main}
</main>
${footer({ site, index, newsletterAction })}
<script src="${escapeHtml(jsHref)}"${sceneHref ? ` data-scene="${escapeHtml(sceneHref)}"` : ''} defer></script>
</body>
</html>
`;
}
