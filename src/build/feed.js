// sitemap.xml, robots.txt, feed.xml (13.3). Deterministic: no clock, no random.
import { escapeHtml } from '../lib/sanitize.js';
import { absolute } from '../lib/urls.js';
import { ofType } from '../lib/index-query.js';
import { LISTED_TYPES, getType } from '../lib/types.js';
import { paginate, listingPageUrl } from './render-listing.js';

function x(value) {
  return escapeHtml(value);
}

export function sitemap(ctx) {
  const urls = [
    { loc: '/', lastmod: null },
    ...LISTED_TYPES.flatMap((t) => paginate(ctx.index.filter((i) => i.type === t))
      .map((_, i) => ({ loc: listingPageUrl(t, i + 1), lastmod: null }))),
    // The three form pages are public pages (13.3); their thank-you pages are not.
    ...(ctx.forms?.forms || []).map((f) => ({ loc: `/${f.slug}/`, lastmod: null })),
    ...ctx.index.filter((i) => !i.noindex).map((i) => ({ loc: i.url, lastmod: i.updated || i.date }))
  ];
  const body = urls.map((u) => `  <url>
    <loc>${x(absolute(ctx.baseUrl, u.loc))}</loc>${u.lastmod ? `
    <lastmod>${x(u.lastmod)}</lastmod>` : ''}
  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
}

export function robots(ctx) {
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/

Sitemap: ${absolute(ctx.baseUrl, '/sitemap.xml')}
`;
}

export function feed(ctx) {
  const items = ofType(ctx.index, 'news').slice(0, 20);
  const body = items.map((i) => `    <item>
      <title>${x(i.title)}</title>
      <link>${x(absolute(ctx.baseUrl, i.url))}</link>
      <guid isPermaLink="true">${x(absolute(ctx.baseUrl, i.url))}</guid>
      <pubDate>${x(rfc822(i.date))}</pubDate>
      <description>${x(i.teaser || '')}</description>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${x(ctx.site.name)} news</title>
    <link>${x(absolute(ctx.baseUrl, '/news/'))}</link>
    <description>${x(ctx.site.description)}</description>
    <language>en</language>
${body}
  </channel>
</rss>
`;
}

function rfc822(date) {
  const d = new Date(`${date}T09:00:00Z`);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getUTCDay()]}, ${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()} 09:00:00 +0000`;
}
