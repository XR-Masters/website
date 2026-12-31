// The Part 15 budgets. A page that gets heavier fails the build, which is how
// 13.7 KB of hidden popup on 315 pages never happens again (L10).
import { statSync } from 'node:fs';
import path from 'node:path';
import { DIST } from '../src/build/index.js';
import { htmlPages, distFiles, report, isMain } from './lib/dist-pages.js';

const BUDGETS = {
  htmlBytes: 150 * 1024,
  cssBytes: 60 * 1024,
  jsBytes: 30 * 1024,
  // The live 3D of the home banner, fetched after the page has finished and never
  // by visitors who asked for less motion or less data: budgeted on its own.
  sceneBytes: 640 * 1024,
  // What an English page actually downloads: the latin subset of the four faces.
  // The latin-ext files sit beside them and are fetched only when a Turkish
  // character appears, which is the point of subsetting (8.3).
  fontBytes: 120 * 1024,
  coverBytes: 300 * 1024,
  requests: 25
};

function sizeOf(rel) {
  return statSync(path.join(DIST, rel.replace(/^\//, ''))).size;
}

export function weightCheck() {
  const problems = [];
  const files = distFiles();

  const css = files.filter((f) => f.endsWith('.css'));
  const isScene = (f) => /(^|\/)scene\.[0-9a-f]+\.js$/.test(f);
  const js = files.filter((f) => f.endsWith('.js') && !isScene(f));
  const sceneBytes = files.filter(isScene).reduce((n, f) => n + sizeOf(f), 0);
  if (css.length !== 1) problems.push(`${css.length} stylesheets in dist, the rule is one (15.2)`);
  const cssBytes = css.reduce((n, f) => n + sizeOf(f), 0);
  const jsBytes = js.reduce((n, f) => n + sizeOf(f), 0);
  if (cssBytes > BUDGETS.cssBytes) problems.push(`CSS is ${kb(cssBytes)}, budget ${kb(BUDGETS.cssBytes)}`);
  if (jsBytes > BUDGETS.jsBytes) problems.push(`JS is ${kb(jsBytes)}, budget ${kb(BUDGETS.jsBytes)}`);
  if (sceneBytes > BUDGETS.sceneBytes) problems.push(`the live 3D is ${kb(sceneBytes)}, budget ${kb(BUDGETS.sceneBytes)}`);

  const latinFonts = files.filter((f) => /^fonts\/.*-latin\.woff2$/.test(f));
  const fontBytes = latinFonts.reduce((n, f) => n + sizeOf(f), 0);
  if (fontBytes > BUDGETS.fontBytes) problems.push(`fonts are ${kb(fontBytes)} per page, budget ${kb(BUDGETS.fontBytes)}`);

  const pages = htmlPages();
  for (const { rel, html } of pages) {
    const bytes = Buffer.byteLength(html, 'utf8');
    if (bytes > BUDGETS.htmlBytes) problems.push(`${rel} is ${kb(bytes)} of HTML, budget ${kb(BUDGETS.htmlBytes)}`);
    // Requests a browser makes on first view: this page, plus every asset it names
    // that is not lazy.
    const refs = new Set([...html.matchAll(/\s(?:href|src)\s*=\s*"(\/[^"]+)"/g)].map((m) => m[1]));
    const eager = [...refs].filter((r) => !/\.(html)$/.test(r) && !r.endsWith('/'));
    const lazy = (html.match(/loading="lazy"/g) || []).length;
    const requests = 1 + Math.max(0, eager.length - lazy);
    if (requests > BUDGETS.requests) problems.push(`${rel} needs ~${requests} requests on first view, budget ${BUDGETS.requests}`);

    // The cover is the one image above the fold, so it carries the image budget.
    const og = /<meta property="og:image" content="([^"]+)"/.exec(html);
    if (og) {
      const local = og[1].replace(/^https?:\/\/[^/]+/, '');
      try {
        const bytes = sizeOf(local);
        if (bytes > BUDGETS.coverBytes) problems.push(`${rel}: its cover is ${kb(bytes)}, budget ${kb(BUDGETS.coverBytes)}`);
      } catch {
        problems.push(`${rel}: og:image ${local} is not in dist`);
      }
    }
  }

  return {
    problems,
    checked: `${pages.length} pages, CSS ${kb(cssBytes)}, JS ${kb(jsBytes)}, 3D ${kb(sceneBytes)}, fonts ${kb(fontBytes)}`
  };
}

function kb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

if (isMain(import.meta.url)) {
  const { problems, checked } = weightCheck();
  process.exit(report('weight-check', problems, { checked }));
}
