// The Part 14 rules, asserted over every generated page. Not a replacement for a
// keyboard run and a screen reader, but it catches every regression a template
// can cause.
import { htmlPages, report, isMain } from './lib/dist-pages.js';

function tags(html, name) {
  const re = new RegExp(`<${name}\\b[^>]*>`, 'gi');
  return html.match(re) || [];
}

function headingOrder(html) {
  const found = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)].map((m) => Number(m[1]));
  const problems = [];
  let previous = 0;
  for (const level of found) {
    if (previous && level > previous + 1) problems.push(`heading jumps from h${previous} to h${level}`);
    previous = level;
  }
  return problems;
}

export function a11yCheck() {
  const pages = htmlPages();
  const problems = [];
  for (const { rel, html } of pages) {
    const add = (msg) => problems.push(`${rel}: ${msg}`);

    if (!/<html[^>]*\slang="[a-z]{2}(-[A-Za-z]+)?"/.test(html)) add('no lang on <html>');

    const h1s = tags(html, 'h1').length;
    if (h1s !== 1) add(`${h1s} <h1> elements, expected exactly 1`);
    for (const p of headingOrder(html)) add(p);

    for (const landmark of ['header', 'main', 'footer']) {
      const n = tags(html, landmark).length;
      if (n !== 1) add(`${n} <${landmark}> elements, expected exactly 1`);
    }

    // Every nav needs its own accessible name, or two navs are indistinguishable.
    for (const nav of tags(html, 'nav')) {
      if (!/aria-label="[^"]+"|aria-labelledby="[^"]+"/.test(nav)) add(`a <nav> has no accessible name: ${nav}`);
    }

    const firstFocusable = /<a\b[^>]*href=/i.exec(html);
    if (!firstFocusable || !/class="skip-link"/.test(firstFocusable[0])) {
      add('the first link is not the skip link');
    }
    if (!/<a class="skip-link" href="#main">/.test(html)) add('no skip link to #main');
    if (!/id="main"/.test(html)) add('nothing with id="main" to skip to');

    for (const img of tags(html, 'img')) {
      if (!/\salt="/.test(img)) add(`<img> without alt: ${img.slice(0, 120)}`);
      if (!/\swidth="\d+"/.test(img) || !/\sheight="\d+"/.test(img)) {
        add(`<img> without explicit dimensions (CLS): ${img.slice(0, 120)}`);
      }
    }

    for (const input of [...tags(html, 'input'), ...tags(html, 'select'), ...tags(html, 'textarea')]) {
      const id = /\sid="([^"]+)"/.exec(input);
      const type = (/\stype="([^"]+)"/.exec(input) || [])[1];
      if (['hidden', 'submit', 'checkbox'].includes(type) && !id) continue;
      if (!id) { add(`form control without an id: ${input}`); continue; }
      const labelled = html.includes(`for="${id[1]}"`) || /aria-label(ledby)?="/.test(input);
      if (!labelled) add(`no label for #${id[1]}`);
    }

    if (/\son[a-z]+\s*=\s*"/.test(html)) add('inline event handler in the markup (R1)');
    if (/outline\s*:\s*none/.test(html)) add('outline:none in the markup');
  }
  return { problems, checked: `${pages.length} pages` };
}

if (isMain(import.meta.url)) {
  const { problems, checked } = a11yCheck();
  process.exit(report('a11y-check', problems, { checked }));
}
