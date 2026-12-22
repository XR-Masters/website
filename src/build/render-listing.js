// Listing pages (9.2) and the 404 (9.9). Both are functions of the index (R13).
import { escapeHtml } from '../lib/sanitize.js';
import { plaintext } from '../lib/richtext.js';
import { getType } from '../lib/types.js';
import { ofType, newest, solutionsInOrder } from '../lib/index-query.js';
import { image } from '../lib/blocks.js';
import { page as renderPage } from '../../templates/shell.js';
import { cardGrid, breadcrumb, breadcrumbLd, itemListLd, ctaBand, card } from '../../templates/components.js';

/**
 * Items per listing page. Every card ships a cover, so the number is what the
 * largest contentful paint costs: 36 covers put /news/ at 83 on Lighthouse against
 * a target of 95, and 12 puts it back with the rest. The rest arrive by Load
 * more, twelve at a time (9.2).
 */
export const PER_PAGE = 12;

export function paginate(items) {
  if (items.length <= PER_PAGE) return [items];
  const pages = [];
  for (let i = 0; i < items.length; i += PER_PAGE) pages.push(items.slice(i, i + PER_PAGE));
  return pages;
}

/** /news/ for the first page, /news/page/2/ after that. */
export function listingPageUrl(type, page) {
  const base = getType(type).urlBase;
  return page <= 1 ? base : `${base}page/${page}/`;
}

export function renderListing(type, ctx, { page = 1, pages = 1, items: pageItems } = {}) {
  const t = getType(type);
  const items = pageItems || (type === 'solutions' ? solutionsInOrder(ctx.index) : ofType(ctx.index, type));
  const url = listingPageUrl(type, page);
  const trail = [{ label: 'Home', href: '/' }, { label: t.plural, href: t.urlBase }];
  if (page > 1) trail.push({ label: `Page ${page}`, href: url });

  // On a listing the cards sit directly under the h1, so their titles are h2 —
  // heading levels never skip (Part 14).
  const body = type === 'solutions'
    ? solutionList(items, ctx.variants)
    : cardGrid(items, { showClient: type === 'projects', level: 2, variants: ctx.variants });

  const empty = `<p class="lede">Nothing here yet. The first ${plaintext(t.singular.toLowerCase())} will appear on this page the moment it is published.</p>`;

  // Load more (9.2). Without a script it is a plain link to the next page, a real
  // address a reader and a search engine can both follow (R1). templates/reveal.js
  // turns the click into an in-place append, without changing the address, so a
  // reload starts again at the first set. No hidden checkbox, so no jump (L4).
  const total = type === 'solutions' ? items.length : ofType(ctx.index, type).length;
  const left = Math.max(0, total - page * PER_PAGE);
  const noun = plaintext((left === 1 ? t.singular : t.plural).toLowerCase());
  const pager = page < pages ? `<nav class="load-more" aria-label="More ${escapeHtml(t.plural.toLowerCase())}">
  <a class="btn btn-secondary load-more-btn" rel="next" href="${escapeHtml(listingPageUrl(type, page + 1))}" data-load-more aria-label="Load more, ${left} more ${noun}">Load more <span class="load-more-count" aria-hidden="true">${left}</span></a>
  <p class="sr-only" aria-live="polite" data-load-more-status></p>
</nav>` : '';

  const main = `<div class="wrap article-breadcrumb">${breadcrumb(trail)}</div>
<div class="wrap article-head">
  <h1>${plaintext(t.listingTitle)}</h1>
  <p class="lede">${plaintext(t.listingLede)}</p>
</div>
<div class="wrap listing">
${items.length ? body : empty}
${pager}
</div>
${ctaBand(ctx.site)}`;

  return {
    html: renderPage({
      ...ctx.shell,
      site: ctx.site,
      nav: ctx.nav,
      index: ctx.index,
      baseUrl: ctx.baseUrl,
      url,
      title: page > 1 ? `${t.listingTitle}, page ${page}` : t.listingTitle,
      description: t.listingLede,
      bodyClass: `page-listing listing-${t.key}`,
      main,
      jsonLd: [itemListLd(items, ctx.baseUrl, t.listingTitle), breadcrumbLd(trail, ctx.baseUrl)]
    }),
    warnings: []
  };
}

/** The solutions page: each solution with its own cover photo, in `order`. */
function solutionList(items, variants = {}) {
  if (!items.length) return '';
  return `<ul class="solution-boxes solution-list">${items.map((s) => `
  <li class="solution-box">
    ${s.cover ? `<a class="solution-cover" href="${escapeHtml(s.url)}" tabindex="-1" aria-hidden="true">${image(s.cover, '', { width: 800, height: 450, widths: variants?.[s.cover], sizes: '(max-width: 700px) 92vw, 400px' })}</a>` : ''}
    ${s.icon ? image(s.icon, '', { width: 32, height: 32, className: 'solution-icon' }) : ''}
    <h2><a href="${escapeHtml(s.url)}">${plaintext(s.title)}</a></h2>
    <p>${plaintext(s.summary || s.teaser)}</p>
    <p><a class="more-link" href="${escapeHtml(s.url)}">Read more</a></p>
  </li>`).join('')}</ul>`;
}

/** 404 (9.9). Served with HTTP 404, never 200. */
export function render404(ctx) {
  const links = [
    { label: 'Solutions', href: '/solutions/' },
    { label: 'News', href: '/news/' },
    { label: 'Projects', href: '/projects/' },
    { label: 'Contact', href: '/contact-us/' }
  ].map((l) => `<li><a class="btn btn-secondary" href="${escapeHtml(l.href)}">${plaintext(l.label)}</a></li>`).join('');
  const recent = newest(ctx.index, { limit: 5 });
  const main = `<section class="error-page">
  <div class="wrap">
    <p class="eyebrow">404</p>
    <h1>That page is not here</h1>
    <p class="lede">Sorry. The address may have changed when we rebuilt the site. These still work:</p>
    <ul class="error-links">${links}</ul>
  </div>
</section>
${recent.length ? `<section class="section section-mist"><div class="wrap">
  <h2>Newest from us</h2>
  <div class="grid">${recent.slice(0, 3).map((i) => card(i, { variants: ctx.variants })).join('\n')}</div>
</div></section>` : ''}`;
  return {
    html: renderPage({
      ...ctx.shell,
      site: ctx.site,
      nav: ctx.nav,
      index: ctx.index,
      baseUrl: ctx.baseUrl,
      url: '/404.html',
      title: 'Page not found',
      description: 'The page you asked for does not exist on xr-masters.com.',
      noindex: true,
      bodyClass: 'page-404',
      main
    }),
    warnings: []
  };
}
