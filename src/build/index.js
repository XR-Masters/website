// The build. content/ + data/ -> dist/. Single pass, every output a pure function
// of the inputs, order of rendering irrelevant to the result (5.3).
import { mkdirSync, writeFileSync, readFileSync, rmSync, cpSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { collect, repoPath, ROOT } from './collect.js';
import { LISTED_TYPES } from '../lib/types.js';
import { solutionsInOrder } from '../lib/index-query.js';
import { outputPath } from '../lib/urls.js';
import { renderItem, renderStatic } from './render-item.js';
import { renderListing, render404, paginate, listingPageUrl } from './render-listing.js';
import { renderHome } from './render-home.js';
import { renderForm, renderThanks, formUrl, thanksUrl } from './render-form.js';
import { sitemap, robots, feed } from './feed.js';

export const DIST = repoPath('dist');

function write(rel, contents) {
  const file = path.join(DIST, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  // UTF-8, no BOM, LF (L13).
  writeFileSync(file, contents, { encoding: 'utf8' });
  return file;
}

function hash8(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 8);
}

function copyTree(from, to) {
  if (!existsSync(from)) return;
  cpSync(from, to, { recursive: true });
}

/**
 * The stylesheet, the script, and their hashed addresses — a pure function of the
 * template files. A page rendered outside a build (a preview, a form answered with
 * errors) links the same stylesheet the published site does, instead of guessing a
 * name that was never written (15.2, R12).
 */
export function assets() {
  const css = [
    readFileSync(repoPath('templates/tokens.css'), 'utf8'),
    readFileSync(repoPath('templates/fonts.css'), 'utf8'),
    readFileSync(repoPath('templates/site.css'), 'utf8')
  ].join('\n');
  const js = readFileSync(repoPath('templates/reveal.js'), 'utf8');
  // The live 3D of the home banner: three.js and the scene, bundled by tools/build-3d.js.
  const scene = readFileSync(repoPath('templates/scene.bundle.js'), 'utf8');
  return {
    css, js, scene,
    cssHref: `/assets/css/site.${hash8(css)}.css`, jsHref: `/assets/js/reveal.${hash8(js)}.js`, sceneHref: `/assets/js/scene.${hash8(scene)}.js`
  };
}

/**
 * @param {{baseUrl?: string, quiet?: boolean}} options
 * @returns {{files: string[], errors: string[], warnings: string[], index: object[]}}
 */
export function build(options = {}) {
  const baseUrl = options.baseUrl || process.env.PUBLIC_URL || 'http://localhost:4000';
  const collected = collect({ today: options.today });
  const errors = [...collected.errors];
  const warnings = [...collected.warnings];
  if (errors.length) return { files: [], errors, warnings, index: collected.index };

  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });

  // Hashed asset names: long cache, deterministic from the file contents (15.2).
  // One stylesheet on the wire (15.2), one place a value is defined (R12).
  const { css, js, scene, cssHref, jsHref, sceneHref } = assets();

  const ctx = {
    ...collected,
    baseUrl,
    // The footer's newsletter form posts only where a form service is connected.
    shell: { cssHref, jsHref, sceneHref, newsletterAction: collected.formsConnected ? '/newsletter/' : '' }
  };

  const files = [];
  const emit = (url, html) => {
    files.push(outputPath(url));
    write(outputPath(url), html);
  };
  const take = (result) => {
    warnings.push(...(result.warnings || []));
    return result.html;
  };

  emit('/', take(renderHome(ctx)));
  for (const type of LISTED_TYPES) {
    // A listing longer than one page becomes /news/, /news/page/2/, and so on: real
    // addresses, plain links, no JavaScript (R1).
    const all = ctx.index.filter((i) => i.type === type);
    // Solutions follow their `order` field, everything else is newest first.
    const batches = paginate(type === 'solutions' ? solutionsInOrder(ctx.index) : [...all].sort((a, b) => (a.date < b.date ? 1 : -1)));
    batches.forEach((items, i) => {
      const page = i + 1;
      emit(listingPageUrl(type, page), take(renderListing(type, ctx, { page, pages: batches.length, items })));
    });
  }
  for (const item of ctx.index) {
    emit(item.url, take(item.type === 'page' ? renderStatic(item, ctx) : renderItem(item, ctx)));
  }
  for (const form of ctx.forms.forms || []) {
    emit(formUrl(form), take(renderForm(form, ctx)));
    emit(thanksUrl(form), take(renderThanks(form, ctx)));
  }
  write('404.html', take(render404(ctx)));
  files.push('404.html');

  write('sitemap.xml', sitemap(ctx));
  write('robots.txt', robots(ctx));
  write('feed.xml', feed(ctx));
  files.push('sitemap.xml', 'robots.txt', 'feed.xml');

  write(cssHref.replace(/^\//, ''), css);
  write(jsHref.replace(/^\//, ''), js);
  write(sceneHref.replace(/^\//, ''), scene);
  files.push(...[cssHref, jsHref, sceneHref].map((h) => h.replace(/^\//, '')));

  // The redirect table is generated, committed for review, and read by the server.
  const redirectsJson = `${JSON.stringify({ redirects: ctx.redirects }, null, 2)}\n`;
  writeFileSync(repoPath('data/redirects.json'), redirectsJson, { encoding: 'utf8' });
  write('redirects.json', redirectsJson);
  files.push('redirects.json');

  copyTree(repoPath('public'), DIST);
  copyTree(repoPath('assets'), path.join(DIST, 'assets'));

  return { files: files.sort(), errors, warnings, index: ctx.index, redirects: ctx.redirects, baseUrl };
}

/** Every file in dist, relative and sorted. Used by the idempotency check. */
export function listDist(dir = DIST, prefix = '') {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listDist(full, `${prefix}${name}/`));
    else out.push(`${prefix}${name}`);
  }
  return out;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, 'src/build/index.js');
if (invokedDirectly) {
  const started = Date.now();
  const result = build();
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  if (result.errors.length) {
    for (const e of result.errors) console.error(`error: ${e}`);
    console.error(`\nBuild failed with ${result.errors.length} error(s). Nothing was written.`);
    process.exit(1);
  }
  console.log(`built ${result.files.length} files in ${Date.now() - started} ms (base ${result.baseUrl})`);
  if (result.warnings.length) console.log(`${result.warnings.length} warning(s) above`);
}
