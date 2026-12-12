// The component library (8.4). The markup here is what the tests assert.
import { escapeHtml } from '../src/lib/sanitize.js';
import { plaintext } from '../src/lib/richtext.js';
import { getType } from '../src/lib/types.js';
import { image, button } from '../src/lib/blocks.js';

/** Card (8.4.2): the title is the link, so the text stays selectable. */
/** The grey default from the brand, for an item that has no cover of its own. */
export const DEFAULT_COVER = '/brand/default-cover.webp';

export function card(item, { large = false, showClient = false, level = 3, priority = false, variants } = {}) {
  const cover = item.cover || DEFAULT_COVER;
  const t = getType(item.type);
  const meta = [];
  if (item.type === 'projects' && showClient && item.client) meta.push(plaintext(item.client));
  if (item.source) meta.push(plaintext(item.source));
  meta.push(`<time datetime="${escapeHtml(item.date)}">${escapeHtml(formatDate(item.date))}</time>`);
  return `<article class="card${large ? ' card-large' : ''}">
  <div class="card-media">${image(cover, item.cover ? (item.coverAlt || '') : '', {
    width: 800, height: 450, lazy: !priority, priority,
    widths: variants?.[cover], sizes: '(max-width: 700px) 92vw, (max-width: 1024px) 46vw, 30vw'
  })}</div>
  <div class="card-body">
    <p class="card-meta">${meta.join('<span class="sep" aria-hidden="true">·</span>')}</p>
    <h${level} class="card-title"><a href="${escapeHtml(item.url)}">${plaintext(item.title)}</a></h${level}>
    ${item.teaser ? `<p class="card-teaser">${plaintext(item.teaser)}</p>` : ''}
    <p class="card-type sr-only">${plaintext(t.singular)}</p>
  </div>
</article>`;
}

export function formatDate(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  return `${d} ${months[m - 1]} ${y}`;
}

/** Section (8.4.3): eyebrow, h2, optional lede, content, optional "see all". */
export function section({ id, eyebrow, title, lede, body, seeAll, tone = 'paper', reveal = true }) {
  if (!body) return '';
  return `<section class="section section-${tone}${reveal ? ' reveal' : ''}"${id ? ` id="${escapeHtml(id)}"` : ''}>
  <div class="wrap">
    <div class="section-head">
      ${eyebrow ? `<p class="eyebrow">${plaintext(eyebrow)}</p>` : ''}
      <h2>${plaintext(title)}</h2>
      ${lede ? `<p class="lede">${plaintext(lede)}</p>` : ''}
    </div>
    ${body}
    ${seeAll ? `<p class="section-more"><a class="more-link" href="${escapeHtml(seeAll.href)}">${plaintext(seeAll.label)}</a></p>` : ''}
  </div>
</section>`;
}

/** Breadcrumb (8.4.9): the type name comes from the registry (L9). */
export function breadcrumb(trail) {
  const items = trail.map((step, i) => {
    const last = i === trail.length - 1;
    const label = plaintext(step.label);
    return `<li>${last ? `<span aria-current="page">${label}</span>` : `<a href="${escapeHtml(step.href)}">${label}</a>`}</li>`;
  }).join('<li class="sep" aria-hidden="true">/</li>');
  return `<nav class="breadcrumb" aria-label="Breadcrumb"><ol>${items}</ol></nav>`;
}

export function breadcrumbLd(trail, baseUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((step, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: step.label,
      item: `${String(baseUrl).replace(/\/+$/, '')}${step.href}`
    }))
  };
}

/**
 * A grid of cards. There is no in-page "load more": a label click moves focus to
 * the hidden checkbox and Chrome scrolls the page, which is exactly the jump L4
 * forbids — proven in tests/browser.test.js, and not fixable in CSS. Older items
 * live on /news/page/2/ and so on: real addresses, plain links, no JavaScript.
 */
export function cardGrid(items, { showClient = false, level = 3, variants } = {}) {
  if (!items.length) return '';
  // The first card is the largest thing on the first screen, so it does not wait
  // in the lazy queue behind the rest (15.2).
  const cards = items.map((item, i) => card(item, { showClient, level, priority: i === 0, variants })).join('\n');
  return `<div class="grid">${cards}</div>`;
}

export function itemListLd(items, baseUrl, name) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `${String(baseUrl).replace(/\/+$/, '')}${item.url}`,
      name: item.title
    }))
  };
}

/** CTA band (8.4.11), from site.json so the words exist once (R12). */
export function ctaBand(site) {
  const c = site.cta;
  if (!c) return '';
  return `<aside class="cta-band reveal">
  <div class="wrap">
    <h2>${plaintext(c.title)}</h2>
    ${c.text ? `<p>${plaintext(c.text)}</p>` : ''}
    ${c.button ? button(c.button) : ''}
  </div>
</aside>`;
}

export function newsletterBand(site) {
  const n = site.newsletter;
  if (!n) return '';
  return `<section class="section section-mist newsletter reveal">
  <div class="wrap">
    <h2>${plaintext(n.title)}</h2>
    ${n.text ? `<p class="lede">${plaintext(n.text)}</p>` : ''}
    ${button({ ...n.cta, variant: 'secondary' })}
  </div>
</section>`;
}

/** Logo strip (8.4.6). A brand with no logo file is skipped, never a broken image. */
export function logoStrip(clients) {
  const items = clients.filter((c) => c.logo).map((c) => {
    const logo = image(c.logo, `${c.name} logo`, { width: 160, height: 64 });
    return `<li>${c.url ? `<a href="${escapeHtml(c.url)}">${logo}</a>` : logo}</li>`;
  }).join('');
  return items ? `<ul class="logo-strip">${items}</ul>` : '';
}

/** Reading time, stated in whole minutes, from the rendered text. */
export function readingTime(html) {
  const words = String(html).replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

/** Share row (9.3): plain links, no scripts, no trackers. */
export function shareRow(url, title, baseUrl) {
  const abs = `${String(baseUrl).replace(/\/+$/, '')}${url}`;
  const e = encodeURIComponent;
  const targets = [
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${e(abs)}`],
    ['X', `https://twitter.com/intent/tweet?url=${e(abs)}&text=${e(title)}`],
    ['WhatsApp', `https://wa.me/?text=${e(`${title} ${abs}`)}`]
  ];
  const links = targets.map(([label, href]) =>
    `<li><a href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}<span class="sr-only"> (opens in a new tab)</span></a></li>`).join('');
  return `<div class="share"><h2 class="share-head">Share this</h2><ul>${links}</ul></div>`;
}
