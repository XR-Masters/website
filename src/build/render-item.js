// One item -> one page (9.3, 9.4, 9.5). The same function serves the published
// page and the panel preview, so they cannot drift (5.2).
import { escapeHtml } from '../lib/sanitize.js';
import { plaintext } from '../lib/richtext.js';
import { getType } from '../lib/types.js';
import { absolute } from '../lib/urls.js';
import { renderBlocks, collectFaq, manualRelated, image, button } from '../lib/blocks.js';
import { related, projectsForSolution, isSame } from '../lib/index-query.js';
import { page, shareable, header, footer } from '../../templates/shell.js';
import {
  card, cardGrid, breadcrumb, breadcrumbLd, section, formatDate, readingTime,
  shareRow, ctaBand, itemListLd
} from '../../templates/components.js';

const LD_TYPE = { news: 'BlogPosting', projects: 'CreativeWork', solutions: 'Service', page: 'WebPage' };

function moreSection(ctx, item) {
  const t = getType(item.type);
  const manual = manualRelated(item.blocks);
  const items = manual
    ? manual.map((ref) => ctx.index.find((i) => i.type === ref.type && i.slug === ref.slug)).filter(Boolean)
    : related(ctx.index, item, 3);
  const safe = items.filter((i) => !isSame(i, item)); // never the page we are on (L3/R13)
  if (!safe.length) return '';
  return section({
    title: t.moreLabel,
    tone: 'mist',
    body: `<div class="grid">${safe.map((i) => card(i, { showClient: i.type === 'projects', variants: ctx.variants })).join('\n')}</div>`,
    seeAll: { label: `See all ${t.plural.toLowerCase()}`, href: t.urlBase }
  });
}

function itemLd(item, ctx) {
  const base = ctx.baseUrl;
  const ld = {
    '@context': 'https://schema.org',
    '@type': LD_TYPE[item.type],
    headline: item.title,
    name: item.title,
    description: item.description || item.teaser,
    url: absolute(base, item.url),
    datePublished: item.published || item.date,
    dateModified: item.updated || item.date,
    author: { '@type': 'Organization', name: item.author || ctx.site.name },
    publisher: { '@type': 'Organization', name: ctx.site.name }
  };
  if (item.cover) ld.image = absolute(base, item.cover);
  if (item.type !== 'news') { delete ld.headline; delete ld.datePublished; delete ld.dateModified; }
  return ld;
}

function faqLd(blocks) {
  const items = collectFaq(blocks);
  if (!items.length) return [];
  return [{
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((it) => ({
      '@type': 'Question',
      name: String(it.q).replace(/<[^>]*>/g, ''),
      acceptedAnswer: { '@type': 'Answer', text: String(it.a).replace(/<[^>]*>/g, '') }
    }))
  }];
}

/** @returns {{html: string, warnings: string[]}} */
export function renderItem(item, ctx) {
  const t = getType(item.type);
  const { html: body, warnings } = renderBlocks(item.blocks, { clients: ctx.clientsBySlug });
  const trail = [{ label: 'Home', href: '/' }];
  if (t.listed) trail.push({ label: t.plural, href: t.urlBase });
  trail.push({ label: item.title, href: item.url });

  let head;
  if (item.type === 'solutions') {
    head = `<section class="hero">
  ${item.heroImage || item.cover
    ? `<div class="hero-image">${image(item.heroImage || item.cover, item.coverAlt || '', { width: 1600, height: 900, lazy: false })}</div>`
    : ''}
  <div class="wrap hero-inner">
    <div>
      ${breadcrumb(trail)}
      <p class="eyebrow">${plaintext(t.singular)}</p>
      <h1>${plaintext(item.title)}</h1>
      <p class="lede">${plaintext(item.summary || item.teaser)}</p>
      <p class="hero-actions">${button({
        label: item.ctaLabel || 'Talk to us',
        href: item.ctaHref || '/contact-us/',
        variant: 'primary'
      })}</p>
    </div>
  </div>
</section>`;
  } else {
    const meta = [`<time datetime="${escapeHtml(item.date)}">${escapeHtml(formatDate(item.date))}</time>`];
    if (item.type === 'news') meta.push(`${readingTime(body)} min read`);
    if (item.client) meta.unshift(plaintext(item.client));
    if (item.year) meta.push(String(item.year));
    head = `<div class="wrap article-breadcrumb">${breadcrumb(trail)}</div>
<div class="wrap article-head">
  <h1>${plaintext(item.title)}</h1>
  <p class="article-meta">${meta.join('<span class="sep" aria-hidden="true">·</span>')}</p>
  ${item.teaser ? `<p class="lede">${plaintext(item.teaser)}</p>` : ''}
  ${item.services && item.services.length
    ? `<ul class="chips">${item.services.map((s) => `<li>${plaintext(s)}</li>`).join('')}</ul>`
    : ''}
</div>
${item.cover ? `<div class="wrap article-cover">${image(item.cover, item.coverAlt || '', { width: 1600, height: 900, lazy: false })}</div>` : ''}`;
  }

  const extras = [];
  if (item.type === 'projects' && item.results && item.results.length) {
    extras.push(`<div class="prose"><h2>Results</h2><ul class="prose-list">${
      item.results.map((r) => `<li>${plaintext(r)}</li>`).join('')}</ul></div>`);
  }
  if (item.type === 'projects' && item.relatedSolutions && item.relatedSolutions.length) {
    const sols = item.relatedSolutions
      .map((slug) => ctx.index.find((i) => i.type === 'solutions' && i.slug === slug))
      .filter(Boolean);
    if (sols.length) {
      extras.push(section({
        title: 'Solutions used here',
        body: `<ul class="solution-boxes">${sols.map((s) => `<li class="solution-box">
        <h3><a href="${escapeHtml(s.url)}">${plaintext(s.title)}</a></h3>
        <p>${plaintext(s.summary || s.teaser)}</p></li>`).join('')}</ul>`
      }));
    }
  }
  if (item.type === 'solutions') {
    const projects = projectsForSolution(ctx.index, item.slug);
    if (projects.length) {
      extras.push(section({
        title: 'Projects built with it',
        tone: 'mist',
        body: cardGrid(projects, { showClient: true, variants: ctx.variants })
      }));
    }
  }

  const main = `<article class="article${item.type === 'solutions' ? ' layout-wide' : ''}"${langAttr(item)}>
${head}
<div class="prose">
${body}
</div>
${item.type === 'news' ? shareRow(item.url, item.title, ctx.baseUrl) : ''}
</article>
${extras.join('\n')}
${moreSection(ctx, item)}
${ctaBand(ctx.site)}`;

  const html = page({
    ...ctx.shell,
    site: ctx.site,
    nav: ctx.nav,
    index: ctx.index,
    baseUrl: ctx.baseUrl,
    url: item.url,
    title: item.title,
    description: item.description || item.teaser,
    cover: item.cover,
    coverAlt: item.coverAlt,
    ogType: item.type === 'news' ? 'article' : 'website',
    noindex: Boolean(item.noindex),
    bodyClass: `page-${item.type}`,
    main,
    jsonLd: [itemLd(item, ctx), breadcrumbLd(trail, ctx.baseUrl), ...faqLd(item.blocks)]
  });
  return { html, warnings: warnings.map((w) => `${item.file}: ${w}`) };
}

/** The menus and footer stay English; only the item's own words are Turkish, so
 *  the language goes on the article, not on <html> (WCAG 3.1.2). */
const langAttr = (item) => (item.lang && item.lang !== 'en' ? ` lang="${escapeHtml(item.lang)}"` : '');

/** Static editable pages (9.6, 9.8). */
export function renderStatic(item, ctx) {
  const own = item.blocks?.length === 1 && item.blocks[0].type === 'html' && String(item.blocks[0].props.html);
  if (own && /^\s*<!doctype/i.test(own)) return { html: ownDocument(own, item, ctx), warnings: [] };
  const trail = [{ label: 'Home', href: '/' }, { label: item.title, href: item.url }];
  // The table of contents assigns the heading ids it links to, so it runs first.
  const toc = item.layout === 'legal' ? tableOfContents(item.blocks) : '';
  const { html: body, warnings } = renderBlocks(item.blocks, { clients: ctx.clientsBySlug });
  const main = `<article class="article layout-${escapeHtml(item.layout || 'default')}"${langAttr(item)}>
  <div class="wrap article-breadcrumb">${breadcrumb(trail)}</div>
  <div class="wrap article-head">
    <h1>${plaintext(item.title)}</h1>
    ${item.teaser ? `<p class="lede">${plaintext(item.teaser)}</p>` : ''}
    ${item.updated ? `<p class="article-meta">Last updated ${escapeHtml(formatDate(item.updated))}</p>` : ''}
  </div>
  <div class="prose">
${toc}
${body}
  </div>
</article>
${ctaBand(ctx.site)}`;
  const html = page({
    ...ctx.shell,
    site: ctx.site,
    nav: ctx.nav,
    index: ctx.index,
    baseUrl: ctx.baseUrl,
    url: item.url,
    title: item.title,
    description: item.description || item.teaser,
    cover: item.cover,
    coverAlt: item.coverAlt,
    noindex: Boolean(item.noindex),
    bodyClass: 'page-static',
    main,
    jsonLd: [breadcrumbLd(trail, ctx.baseUrl), ...faqLd(item.blocks)]
  });
  return { html, warnings: warnings.map((w) => `${item.file}: ${w}`) };
}

/** A page kept as its whole HTML file is served as it is, except for what the build
 *  owns: the hashed stylesheet and script names, the site's address, the JPEG copy of
 *  the cover a shared link shows, and the menu and footer, which list the newest posts
 *  and so are the site's current ones, never a copy that has gone stale. */
function ownDocument(html, item, ctx) {
  const origin = html.match(/<link rel="canonical" href="(https?:\/\/[^/"]+)/)?.[1];
  return (origin ? html.replaceAll(origin, ctx.baseUrl) : html).trimEnd()
    .replace(/\/assets\/css\/site\.[0-9a-f]{8}\.css/g, ctx.shell.cssHref)
    .replace(/\/assets\/js\/reveal\.[0-9a-f]{8}\.js/g, ctx.shell.jsHref)
    .replace(/\/assets\/js\/scene\.[0-9a-f]{8}\.js/g, ctx.shell.sceneHref)
    .replace(/(<meta (?:property="og:image"|name="twitter:image") content="[^"]*?)(\/(?:assets|brand)\/[^"]+)"/g, (m, head, src) => `${head}${shareable(src)}"`)
    .replace(/<header class="site-header">[\s\S]*?<\/header>/, () => header({ site: ctx.site, nav: ctx.nav, index: ctx.index, currentUrl: item.url }))
    .replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, () => footer({ site: ctx.site, index: ctx.index, newsletterAction: ctx.shell.newsletterAction }));
}

function tableOfContents(blocks) {
  const heads = (blocks || []).filter((b) => b.type === 'heading' && Number(b.props?.level) === 2);
  if (heads.length < 3) return '';
  const items = heads.map((h, i) => {
    const id = h.props.id && /^[a-z0-9-]+$/.test(h.props.id) ? h.props.id : `section-${i + 1}`;
    h.props.id = id;
    return `<li><a href="#${escapeHtml(id)}">${plaintext(String(h.props.html).replace(/<[^>]*>/g, ''))}</a></li>`;
  }).join('');
  return `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ol>${items}</ol></nav>`;
}

export { itemListLd };
