// The homepage (9.1). Seven sections, every one of them derived from the index.
// Tagging a post `featured` or `media` never removes it from Most Recent — the old
// site got that wrong and posts disappeared (9.1).
import { escapeHtml } from '../lib/sanitize.js';
import { plaintext } from '../lib/richtext.js';
import { image, button } from '../lib/blocks.js';
import { newest, bySection, solutionsInOrder } from '../lib/index-query.js';
import { page } from '../../templates/shell.js';
import { card, section, logoStrip, newsletterBand } from '../../templates/components.js';

export function renderHome(ctx) {
  const { site, index } = ctx;
  const hero = site.hero;

  // The hero is a full-width banner with the headline over it, the way the old
  // site opened — and under it the claim strip it had too. The image is eager and
  // high priority: it is the largest thing on the first screen (15.2).
  const heroHtml = `<section class="hero">
  ${hero.visual ? `<div class="hero-image">${image(hero.visual, hero.visualAlt || '', {
    width: 2000, height: 884, lazy: false, priority: true
  })}</div>` : ''}
  <div class="wrap hero-inner">
    ${hero.eyebrow ? `<p class="eyebrow">${plaintext(hero.eyebrow)}</p>` : ''}
    <h1>${plaintext(hero.headline)}</h1>
    ${hero.text ? `<p class="lede">${plaintext(hero.text)}</p>` : ''}
    <p class="hero-actions">
      ${button({ ...hero.primary, variant: 'primary' })}
      ${button({ ...hero.secondary, variant: 'secondary' })}
    </p>
  </div>
</section>
<aside class="claim-band"><div class="wrap"><p>${plaintext(site.claim)}</p></div></aside>`;

  const solutions = solutionsInOrder(index);
  const copy = site.sections || {};
  const solutionsHtml = section({
    id: 'solutions',
    title: copy.solutions || 'Solutions',
    body: solutions.length ? `<ul class="solution-boxes">${solutions.map((s) => `
    <li class="solution-box">
      ${s.icon ? image(s.icon, '', { width: 32, height: 32, className: 'solution-icon' }) : ''}
      <h3><a href="${escapeHtml(s.url)}">${plaintext(s.title)}</a></h3>
      <p>${plaintext(s.summary || s.teaser)}</p>
    </li>`).join('')}</ul>` : '',
    seeAll: solutions.length ? { label: 'See all solutions', href: '/solutions/' } : null
  });

  // Featured: newest 2 tagged `featured`; falls back to the newest 2 overall.
  let featured = bySection(index, 'featured', { limit: 2 }).filter((i) => i.type === 'news');
  if (!featured.length) featured = newest(index, { type: 'news', limit: 2 });
  const featuredHtml = section({
    id: 'featured',
    title: copy.featured || 'Featured',
    tone: 'mist',
    body: featured.length ? `<div class="grid grid-2">${featured.map((i) => card(i, { large: true, variants: ctx.variants })).join('\n')}</div>` : ''
  });

  // Most Recent: newest 9 news items, independent of any section tag.
  const recent = newest(index, { type: 'news', limit: 9 });
  const recentHtml = recent.length >= 3
    ? section({
      title: copy.updates || 'Most recent',
      body: `<div class="grid">${recent.map((i) => card(i, { variants: ctx.variants })).join('\n')}</div>`,
      seeAll: { label: copy.updatesLink || 'See all news', href: '/news/' }
    })
    : '';

  // The heading and the link text are the client's own, from site.json. The band
  // only exists when there is something in it: a heading over white space is not
  // a section.
  const media = bySection(index, 'media', { limit: 2 });
  const mediaHtml = media.length ? section({
    title: copy.media || 'Media coverage',
    tone: 'mist',
    body: `<div class="grid grid-2">${media.map((i) => card(i, { variants: ctx.variants })).join('\n')}</div>`,
    seeAll: { label: copy.mediaLink || 'More media stories', href: '/news/' }
  }) : '';

  const strip = logoStrip(ctx.clients);
  const clientsHtml = section({
    title: copy.clients || 'Customer success',
    lede: copy.clientsLede || '',
    body: strip
  });

  const main = [
    heroHtml, solutionsHtml, featuredHtml, recentHtml, mediaHtml, clientsHtml,
    newsletterBand(site)
  ].filter(Boolean).join('\n');

  return {
    html: page({
      ...ctx.shell,
      site,
      nav: ctx.nav,
      index,
      baseUrl: ctx.baseUrl,
      url: '/',
      title: site.name,
      description: site.description,
      cover: site.ogImage,
      coverAlt: site.ogImageAlt,
      bodyClass: 'page-home',
      main
    }),
    warnings: []
  };
}
