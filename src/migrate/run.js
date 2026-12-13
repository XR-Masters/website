// inventory -> content/*.md + assets/ + REWAMP/migration-report.md (17.2, 17.6).
// Re-runnable: everything it reads is cached, everything it writes is derived.
// It never picks a winner for a duplicate and never invents text (17.3, 17.5).
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { repoPath } from '../build/collect.js';
import { stringifyFrontmatter } from '../lib/frontmatter.js';
import { isValidSlug } from '../lib/urls.js';
import { buildInventory, decodeEntities, stripTags } from './inventory.js';
import { ORIGIN } from './crawl.js';
import { extractBlocks } from './extract.js';
import { fetchImage, mediaStats, COVER_BUDGET } from './media.js';

const REPORT = repoPath('REWAMP/migration-report.md');
const DECISIONS = repoPath('REWAMP/decisions.json');

/**
 * WordPress pages whose address the new site generates itself. Keeping them would
 * overwrite the listing: /news/ was a WordPress page *and* the blog index, and the
 * page won, so the blog listing came out empty.
 */
const LISTING_PAGES = { news: '/news/', projects: '/projects/', solutions: '/solutions/', 'our-solutions-2-2': '/solutions/' };

/** Renamed on the way in, with a 301 from the old address (7.3). */
const RENAMED = { 'mygeoverse-download-page': 'app' };

/** Slugs WordPress left behind: tests and broken records (2.4.5). */
const PLACEHOLDER_SLUGS = new Set(['7633-2', '7673-2', 'page-title', 'test-project', 'test-page-titel-blogu', '_news']);

const DIRS = { news: 'news', projects: 'projects', solutions: 'solutions', page: 'pages' };

/** Linked files bigger than this stay where they are (see the note at the call). */
const LINKED_FILE_MAX = 8 * 1024 * 1024;

const SLUG_MAX = 96;

/** Cut an over-long slug back to the last whole word that fits. */
export function shortenSlug(slug) {
  if (slug.length <= SLUG_MAX) return slug;
  const cut = slug.slice(0, SLUG_MAX);
  const atWord = cut.slice(0, cut.lastIndexOf('-'));
  return (atWord.length > 20 ? atWord : cut).replace(/-+$/, '');
}

async function headSize(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return Number(res.headers.get('content-length') || 0);
  } catch {
    return 0;
  }
}

function decisions() {
  return existsSync(DECISIONS) ? JSON.parse(readFileSync(DECISIONS, 'utf8')) : { drop: [], typeOverride: {}, slugWinner: {} };
}

function teaserFrom(excerpt, blocks) {
  const fromBlocks = (blocks.find((b) => b.type === 'text')?.props?.html) || '';
  const source = (excerpt && excerpt.trim().length >= 40 ? excerpt : stripTags(fromBlocks)).trim();
  if (!source) return null;
  if (source.length <= 200) return source.length >= 40 ? source : null;
  const cut = source.slice(0, 197);
  const at = cut.lastIndexOf(' ');
  return `${(at > 120 ? cut.slice(0, at) : cut).replace(/[,;:.\s]+$/, '')}…`;
}

function tagsFrom() {
  return [];  // free vocabulary, assigned by Ege in the panel; never guessed here
}

/**
 * Heading levels on the live pages skip and start wherever the designer felt like
 * it. The order of the headings is kept; only the levels are pulled back into a
 * sequence that never jumps (Part 14).
 */
function normaliseHeadings(blocks) {
  let previous = 1; // the page title is the h1
  for (const b of blocks) {
    if (b.type !== 'heading') continue;
    const wanted = Number(b.props.level) || 2;
    const level = Math.min(Math.max(wanted, 2), previous + 1);
    b.props.level = level;
    previous = level;
  }
  return blocks;
}

/** Rewrite links that point at the old site: root-relative, and at the new address. */
async function rewriteLinks(blocks, origin, legacyMap, warn, item) {
  const media = new Map();
  const fix = (href) => {
    if (!href) return href;
    // "Open the contact popup" was the only way to reach us on the old site; it is
    // a page now (2.3).
    if (href.startsWith('#elementor-action')) return '/contact-us/';
    // The old site's form pages are one page now (2.3).
    if (/^\/?forms?\//i.test(href.replace(/^https?:\/\/[^/]+/, ''))) return '/contact-us/';
    // http or https, with www or without: every spelling of the old site is ours.
    const stripped = href.replace(/^https?:\/\/(www\.)?xr-masters\.com/i, '');
    if (stripped === href && /^https?:/i.test(href)) return href; // genuinely external
    const url = stripped || '/';
    // A file we could not bring with us must not become a dead link; the renderer
    // drops the href and keeps the words.
    if (url.startsWith('/wp-content/')) return media.get(url) || null;
    const mapped = legacyMap[url.toLowerCase()];
    if (!mapped && url !== '/' && !url.startsWith('/assets/')) {
      warn(`link to ${url} has no page on the new site — left for the redirect table`);
    }
    return mapped || url;
  };
  // A file linked straight out of the media library has to come with us, or the
  // link dies at the DNS cutover.
  const uploads = new Set();
  const UPLOAD_RE = /(?:https?:\/\/(?:www\.)?xr-masters\.com)?(\/wp-content\/uploads\/[^"'\\\s)]+)/gi;
  for (const m of JSON.stringify(blocks).matchAll(UPLOAD_RE)) uploads.add(m[1]);
  let n = 900;
  for (const upload of uploads) {
    n += 1;
    // ponytail: a 90 MB mp4 does not belong in a git repository. Big files keep
    // pointing at the old host and are listed for Ege to move to a video service
    // before the DNS cutover; raise LINKED_FILE_MAX once there is somewhere to
    // put them.
    const size = await headSize(`${origin}${upload}`);
    if (size > LINKED_FILE_MAX) {
      warn(`linked file is ${Math.round(size / 1024 / 1024)} MB and was left on the old host: ${upload} — needs a home before the cutover`);
      continue;
    }
    const got = await fetchImage(`${origin}${upload}`, { slug: item.slug, date: item.date, index: n });
    if (got.path) media.set(upload, got.path);
    else warn(`linked file could not be migrated: ${upload}`);
  }

  const walk = (list) => {
    for (const b of list) {
      if (b.type === 'button') b.props.href = fix(b.props.href) || '/contact-us/';
      if (b.props?.html) {
        b.props.html = String(b.props.html).replace(/href="([^"]*)"/g, (m, h) => {
          const next = fix(h);
          return next ? `href="${next}"` : 'data-dead-link="true"';
        });
      }
      if (Array.isArray(b.props?.items)) {
        const rewrite = (s) => String(s).replace(/href="([^"]*)"/g, (m, h) => {
          const next = fix(h);
          return next ? `href="${next}"` : 'data-dead-link="true"';
        });
        b.props.items = b.props.items.map((i) => {
          if (typeof i === 'string') return rewrite(i);
          // Objects too: a FAQ answer and a gallery caption carry links as well.
          const copy = { ...i };
          for (const k of ['q', 'a', 'caption', 'alt']) if (copy[k]) copy[k] = rewrite(copy[k]);
          return copy;
        });
      }
      if (Array.isArray(b.props?.columns)) b.props.columns.forEach(walk);
    }
  };
  walk(blocks);
  return blocks;
}

async function imagesFor(item, blocks, rows) {
  let index = 0;
  for (const b of blocks) {
    if (b.type === 'image') {
      index += 1;
      const got = await fetchImage(b.props.src, { slug: item.slug, date: item.date, index });
      if (got.path) {
        b.props.src = got.path;
        // Width and height come from the file itself, so nothing shifts while the
        // page loads (8.6).
        if (got.width) { b.props.width = got.width; b.props.height = got.height; }
      }
      else { rows.push(`image dropped (${got.note})`); b.props.src = ''; }
    }
    if (b.type === 'gallery') {
      for (const g of b.props.items) {
        index += 1;
        const got = await fetchImage(g.src, { slug: item.slug, date: item.date, index });
        g.src = got.path || '';
        if (got.width) { g.width = got.width; g.height = got.height; }
      }
      b.props.items = b.props.items.filter((g) => g.src);
    }
  }
  return blocks.filter((b) => !(b.type === 'image' && !b.props.src));
}

export async function migrate({ log = () => {}, limit = 0 } = {}) {
  const { items } = await buildInventory({ log });
  const decided = decisions();
  const rows = [];
  // WordPress let a title become a 110-character address. Parking the post threw
  // away a real article over a naming rule, so the slug is cut at a word boundary
  // here, before anything indexes it; legacyUrl is untouched, so the old address
  // still redirects to it.
  const shortened = [];
  for (const i of items) {
    const short = shortenSlug(i.slug);
    if (short !== i.slug) { shortened.push([i.legacyUrl, i.slug.length, short]); i.slug = short; }
  }
  const bySlug = new Map();
  for (const i of items) {
    if (!bySlug.has(i.slug)) bySlug.set(i.slug, []);
    bySlug.get(i.slug).push(i.type);
  }

  // Clear only what a previous migration wrote. A page authored here — contact,
  // newsletter — carries no legacyUrl and is never touched (R11).
  for (const dir of Object.values(DIRS)) {
    const full = repoPath(`content/${dir}`);
    mkdirSync(full, { recursive: true });
    for (const name of readdirSync(full)) {
      const file = path.join(full, name);
      if (readFileSync(file, 'utf8').includes('\nlegacyUrl:')) rmSync(file);
    }
  }

  // Where every old address ends up, known before the first file is written, so a
  // link inside a body can be rewritten to its destination instead of relying on a
  // redirect (R14).
  const legacyMap = {};
  const extraRedirects = [];
  for (const i of items) {
    if (i.type === 'clientLogo') {
      // Until Ege decides whether /clients/ survives (Part 23 question 2), a brand
      // page goes to the projects listing rather than to the homepage (7.2).
      legacyMap[i.legacyUrl.toLowerCase()] = '/projects/';
      extraRedirects.push({ from: i.legacyUrl.toLowerCase(), to: '/projects/', status: 301 });
      continue;
    }
    if (PLACEHOLDER_SLUGS.has(i.slug)) {
      const parent = i.type === 'projects' ? '/projects/' : '/news/';
      legacyMap[i.legacyUrl.toLowerCase()] = parent;
      extraRedirects.push({ from: i.legacyUrl.toLowerCase(), to: parent, status: 301 });
      continue;
    }
    const type = decided.typeOverride[i.legacyUrl] || i.type;
    if (type === 'page' && LISTING_PAGES[i.slug]) {
      legacyMap[i.legacyUrl.toLowerCase()] = LISTING_PAGES[i.slug];
      extraRedirects.push({ from: i.legacyUrl.toLowerCase(), to: LISTING_PAGES[i.slug], status: 301 });
      continue;
    }
    const slug = (type === 'page' && RENAMED[i.slug]) || i.slug;
    legacyMap[i.legacyUrl.toLowerCase()] = type === 'page' ? `/${slug}/` : `/${type}/${slug}/`;
  }

  const written = [];
  const work = limit ? items.slice(0, limit) : items;
  let n = 0;
  for (const item of work) {
    n += 1;
    log(`${n}/${work.length} ${item.legacyUrl}`);
    const warn = [];
    const row = { old: item.legacyUrl, status: 'migrated', neu: '', warnings: warn };
    rows.push(row);

    const type = decided.typeOverride[item.legacyUrl] || item.type;
    if (type === 'clientLogo') {
      row.status = 'redirected';
      row.neu = '/clients/';
      warn.push('client logo page: becomes a brand in clients.json, not a page (7.2)');
      continue;
    }
    if (type === 'page' && LISTING_PAGES[item.slug]) {
      row.status = 'redirected';
      row.neu = LISTING_PAGES[item.slug];
      warn.push(`the new site generates ${LISTING_PAGES[item.slug]} itself, so this page redirects to it`);
      continue;
    }
    if (PLACEHOLDER_SLUGS.has(item.slug) || decided.drop.includes(item.legacyUrl)) {
      row.status = `dropped (placeholder or test record left by WordPress)`;
      continue;
    }
    if (item.status && item.status !== 'publish') {
      row.status = `dropped (WordPress status: ${item.status})`;
      continue;
    }
    // An address whose item does not become a page still has to answer (7.2).
    const parentOf = (t) => (t === 'page' ? '/' : `/${t}/`);
    const park = (why) => {
      extraRedirects.push({ from: item.legacyUrl.toLowerCase(), to: parentOf(type), status: 301 });
      warn.push(`${why}; ${item.legacyUrl} redirects to ${parentOf(type)} meanwhile`);
    };

    const cut = shortened.find(([url]) => url === item.legacyUrl);
    if (cut) warn.push(`slug shortened from ${cut[1]} characters to "${cut[2]}"`);
    if (!isValidSlug(item.slug)) {
      park('the slug is not usable');
      row.status = 'needs Ege';
      warn.push(`slug "${item.slug}" is not a valid slug`);
      continue;
    }

    const { blocks: raw, warnings } = extractBlocks(item.contentHtml);
    warn.push(...warnings);
    const blocks = await rewriteLinks(
      normaliseHeadings(await imagesFor(item, raw, warn)),
      ORIGIN, legacyMap, (m) => warn.push(m), item
    );

    const title = decodeEntities(item.title).trim();
    const date = (item.date || '').slice(0, 10) || '1970-01-01';
    const teaser = teaserFrom(item.excerpt, blocks);
    let cover = null;
    let coverAlt = item.coverAlt ? decodeEntities(item.coverAlt) : '';
    if (item.cover) {
      const got = await fetchImage(item.cover, {
        slug: item.slug, date, index: 0, budget: COVER_BUDGET, variants: item.coverSizes || []
      });
      if (got.path) {
        cover = got.path;
        if (got.note) warn.push(`cover: ${got.note}`);
        if (got.bytes > COVER_BUDGET) warn.push(`cover is ${Math.round(got.bytes / 1024)} KB, over the 300 KB budget`);
      } else warn.push(`cover: ${got.note}`);
    }

    const listed = type !== 'page';
    let draft = false;
    if (listed && !teaser) { warn.push('no teaser could be derived (needs 40–200 characters) — kept as a draft'); draft = true; }
    if (listed && !cover) { warn.push('no cover image on the live page — kept as a draft'); draft = true; }
    // WordPress has no alt text for most covers. Holding 200 posts back as drafts
    // would be a worse answer than shipping them with the cover marked decorative,
    // which is what an empty alt means. Every one of them is listed here.
    if (cover && !coverAlt) warn.push('cover has no alt text in WordPress — carried as decorative, needs Ege');
    if (bySlug.get(item.slug).length > 1) {
      warn.push(`slug also exists as ${bySlug.get(item.slug).filter((t) => t !== item.type).join(', ')} — needs a decision from Ege (2.4.2)`);
    }
    if (!blocks.length) { warn.push('no content could be extracted from the live page'); draft = true; }

    const slug = (type === 'page' && RENAMED[item.slug]) || item.slug;
    const front = {
      title: title || slug,
      slug,
      type,
      date,
      ...(item.modified && item.modified !== date ? { updated: item.modified } : {}),
      ...(teaser ? { teaser } : {}),
      ...(cover ? { cover, coverAlt } : {}),
      ...(tagsFrom(item).length ? { tags: tagsFrom(item) } : {}),
      legacyUrl: item.legacyUrl,
      ...(draft ? { draft: true } : {})
    };
    if (type === 'solutions') {
      front.summary = teaser || title;
      front.order = written.filter((w) => w.type === 'solutions').length + 1;
    }
    if (type === 'projects') front.client = '';

    const file = type === 'page' ? `${slug}.md` : `${date}-${slug}.md`;
    const body = `{"blocks":${JSON.stringify(blocks)}}`;
    // UTF-8, no BOM, LF: WordPress content carries CRLF and it must not (L13).
    const text = stringifyFrontmatter(front, body).replace(/\r\n?/g, '\n');
    writeFileSync(repoPath(`content/${DIRS[type]}/${file}`), text, 'utf8');
    written.push({ type, slug, draft });
    if (draft) {
      const parent = type === 'page' ? '/' : `/${type}/`;
      extraRedirects.push({ from: item.legacyUrl.toLowerCase(), to: parent, status: 301 });
      warn.push(`held as a draft, so ${item.legacyUrl} redirects to ${parent} until it is published`);
    }
    row.neu = type === 'page' ? `/${slug}/` : `/${type}/${slug}/`;
    if (draft) row.status = 'needs Ege';
  }

  // Every address the crawl found that no item claims still has to answer. A page
  // that is deliberately gone redirects to its closest parent, never to the
  // homepage unless there is no parent (7.2).
  const liveUrlsFile = repoPath('tools/generated/live-urls.txt');
  if (existsSync(liveUrlsFile)) {
    const known = new Set(Object.keys(legacyMap));
    for (const raw of readFileSync(liveUrlsFile, 'utf8').split('\n')) {
      const url = raw.trim().replace(/^https?:\/\/[^/]+/, '').toLowerCase();
      if (!url || known.has(url) || url === '/') continue;
      const segments = url.split('/').filter(Boolean);
      let to = null;
      let why = 'no page of its own on the new site';
      if (segments.length === 2 && legacyMap[`/${segments[0]}/`]) {
        to = legacyMap[`/${segments[0]}/`];
        why = 'WordPress attachment page: goes to the post it belongs to';
      } else if (url.startsWith('/xperiences/')) to = '/projects/';
      else if (url.startsWith('/our-solutions')) to = '/solutions/';
      else if (url.startsWith('/cdn-cgi/')) continue; // Cloudflare, never a page
      else to = '/news/';
      extraRedirects.push({ from: url, to, status: 301 });
      rows.push({ old: url, status: 'redirected', neu: to, warnings: [why] });
    }
  }

  // Redirects that belong to no item: brand pages and WordPress leftovers (7.2).
  writeFileSync(repoPath('data/legacy-redirects.json'),
    `${JSON.stringify({ redirects: extraRedirects.sort((a, b) => (a.from < b.from ? -1 : 1)) }, null, 1)}\n`, 'utf8');

  writeReport(rows, written);
  return { rows, written, media: mediaStats() };
}

function writeReport(rows, written) {
  const counts = rows.reduce((acc, r) => {
    const key = r.status.split(' (')[0];
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const drafts = written.filter((w) => w.draft).length;
  const lines = [
    '# Migration report',
    '',
    `Generated by \`node src/migrate/run.js\`. One row per address found by our own crawl of the live site (17.6).`,
    '',
    '| Total | ' + Object.keys(counts).join(' | ') + ' |',
    '|---|' + Object.keys(counts).map(() => '---').join('|') + '|',
    `| ${rows.length} | ` + Object.values(counts).join(' | ') + ' |',
    '',
    `Items written: ${written.length}, of which ${drafts} are drafts held back for Ege.`,
    '',
    '| Old URL | Status | New URL | Warnings |',
    '|---|---|---|---|'
  ];
  for (const r of rows) {
    lines.push(`| \`${r.old}\` | ${r.status} | ${r.neu ? `\`${r.neu}\`` : ''} | ${r.warnings.join('<br>') || '' } |`);
  }
  mkdirSync(path.dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, `${lines.join('\n')}\n`, 'utf8');
}

if (process.argv[1]?.endsWith(path.join('migrate', 'run.js'))) {
  const limit = Number(process.argv[2] || 0);
  const { rows, written, media } = await migrate({ log: (l) => process.stdout.write(`${l}\r`), limit });
  console.log(`\n${rows.length} addresses, ${written.length} items written, ${written.filter((w) => w.draft).length} drafts`);
  console.log(`media: ${media.files} files, ${Math.round(media.bytes / 1024 / 1024)} MB`);
}
