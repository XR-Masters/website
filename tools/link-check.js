// No broken internal links, no missing assets, and no absolute internal URL in the
// body of a page (L7/R14). canonical and og: tags are absolute by design, so the
// head is checked for existence only.
import { htmlPages, existsInDist, report, isMain } from './lib/dist-pages.js';

const ATTR_RE = /\s(?:href|src)\s*=\s*"([^"]*)"/gi;
const SRCSET_RE = /\ssrcset\s*=\s*"([^"]*)"/gi;
const ABSOLUTE_INTERNAL = /^https?:\/\/(www\.)?xr-masters\.com/i;

function targets(html) {
  const out = [];
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(html))) out.push(m[1]);
  // Every candidate in a srcset is a real file too; a missing variant is a
  // broken image for whoever's screen picks it.
  SRCSET_RE.lastIndex = 0;
  while ((m = SRCSET_RE.exec(html))) {
    for (const candidate of m[1].split(',')) {
      const url = candidate.trim().split(/\s+/)[0];
      if (url) out.push(url);
    }
  }
  return out;
}

function split(html) {
  const at = html.indexOf('</head>');
  return at === -1 ? { head: '', body: html } : { head: html.slice(0, at), body: html.slice(at) };
}

export function linkCheck() {
  const pages = htmlPages();
  let checked = 0;
  const problems = [];
  for (const page of pages) {
    const { head, body } = split(page.html);
    for (const [where, html] of [['head', head], ['body', body]]) {
      for (const target of targets(html)) {
        if (where === 'body' && ABSOLUTE_INTERNAL.test(target)) {
          problems.push(`${page.rel}: absolute internal URL in the body: ${target} (R14)`);
          continue;
        }
        if (/^(https?:|mailto:|tel:|#|data:)/i.test(target) || target === '') continue;
        if (!target.startsWith('/')) {
          problems.push(`${page.rel}: "${target}" is not root-relative (R14)`);
          continue;
        }
        checked += 1;
        const clean = target.split('#')[0].split('?')[0];
        const candidate = clean.endsWith('/') ? `${clean}index.html` : clean;
        if (!existsInDist(candidate)) problems.push(`${page.rel}: nothing at ${target}`);
      }
    }
  }
  return { problems, checked: `${pages.length} pages, ${checked} internal references` };
}

if (isMain(import.meta.url)) {
  const { problems, checked } = linkCheck();
  process.exit(report('link-check', problems, { checked }));
}
