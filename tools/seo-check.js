// title, description, canonical, og:image (13.1). The og:image is verified as a
// file that exists; Stage 4 verifies it over HTTP against the live domain (L8).
import { htmlPages, existsInDist, report, isMain } from './lib/dist-pages.js';

function meta(html, re) {
  const m = re.exec(html);
  // Lengths are counted on what a search engine sees, not on the escaped source:
  // "&amp;" is one character in the result, not five.
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null;
}

export function seoCheck() {
  const pages = htmlPages();
  const problems = [];
  const canonicals = new Map();
  for (const { rel, html } of pages) {
    const add = (msg) => problems.push(`${rel}: ${msg}`);
    const title = meta(html, /<title>([^<]*)<\/title>/);
    if (!title) add('no <title>');
    else if (title.length > 60) add(`title is ${title.length} chars, the budget is 60 (13.1): "${title}"`);

    const description = meta(html, /<meta name="description" content="([^"]*)"/);
    if (!description) add('no meta description');
    else if (description.length > 160) add(`description is ${description.length} chars`);

    const canonical = meta(html, /<link rel="canonical" href="([^"]*)"/);
    if (!canonical) add('no canonical');
    else {
      if (!/^https?:\/\//.test(canonical)) add(`canonical is not absolute: ${canonical}`);
      if (canonicals.has(canonical)) add(`canonical ${canonical} is also claimed by ${canonicals.get(canonical)}`);
      canonicals.set(canonical, rel);
    }

    for (const required of ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name']) {
      if (!html.includes(`property="${required}"`)) add(`no ${required}`);
    }

    const ogImage = meta(html, /<meta property="og:image" content="([^"]*)"/);
    if (ogImage) {
      const local = ogImage.replace(/^https?:\/\/[^/]+/, '');
      if (!existsInDist(local)) add(`og:image points at ${ogImage}, which is not in dist (L8)`);
      if (!html.includes('property="og:image:alt"')) add('og:image without og:image:alt');
    }

    if (!/application\/ld\+json/.test(html)) add('no JSON-LD');
  }
  return { problems, checked: `${pages.length} pages` };
}

if (isMain(import.meta.url)) {
  const { problems, checked } = seoCheck();
  process.exit(report('seo-check', problems, { checked }));
}
