// The block model and its renderer (6.5). Pure: no I/O, no env.
// An unknown block type is skipped with a warning and is never rendered raw (R6).
import { escapeHtml, safeHref, isExternalHref } from './sanitize.js';
import { richtext, plaintext } from './richtext.js';

export const BLOCK_TYPES = [
  'heading', 'text', 'list', 'image', 'gallery', 'video', 'quote', 'button',
  'callout', 'columns', 'divider', 'spacer', 'embed', 'stat', 'logoRow', 'faq',
  'cta', 'relatedManual', 'html'
];

export const EMBED_HOSTS = ['www.youtube-nocookie.com', 'player.vimeo.com'];

/** The grey default from the brand, for anything that has no picture of its own. */
export const DEFAULT_COVER = '/brand/default-cover.webp';
const BUTTON_VARIANTS = ['primary', 'secondary', 'ghost'];
const VIDEO_FILE = /^(https:\/\/[^\s"<>]+|\/assets\/[^\s"<>]+)\.(mp4|webm)$/i;
const CALLOUT_TONES = ['info', 'success', 'warning'];

/** Parse a block document body. Throws with a readable message. */
export function parseBlockDocument(body, where = 'body') {
  const text = String(body || '').trim();
  if (text === '') return [];
  // A page's body may be plain HTML, edited as code in the panel; it is one html block.
  if (text.startsWith('<')) return [{ id: 'html', type: 'html', props: { html: text } }];
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new Error(`${where}: body is not valid block JSON (${err.message})`);
  }
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  if (!Array.isArray(blocks)) throw new Error(`${where}: body has no "blocks" array`);
  return blocks;
}

/**
 * Validate blocks. Returns { errors, warnings } — the build fails on errors and
 * reports warnings.
 */
export function validateBlocks(blocks, where = 'body', depth = 0) {
  const errors = [];
  const warnings = [];
  const ids = new Set();
  blocks.forEach((block, i) => {
    const at = `${where}[${i}]`;
    if (!block || typeof block !== 'object') { errors.push(`${at}: not an object`); return; }
    if (!block.type) { errors.push(`${at}: missing "type"`); return; }
    if (!BLOCK_TYPES.includes(block.type)) {
      warnings.push(`${at}: unknown block type "${block.type}" — skipped`);
      return;
    }
    if (block.id) {
      if (ids.has(block.id)) errors.push(`${at}: duplicate block id "${block.id}"`);
      ids.add(block.id);
    }
    const p = block.props || {};
    if (block.type === 'heading') {
      const level = Number(p.level);
      if (![2, 3, 4].includes(level)) errors.push(`${at}: heading level must be 2, 3 or 4 (h1 is the page title)`);
    }
    if (block.type === 'image' && !p.src) errors.push(`${at}: image needs a src`);
    if (block.type === 'image' && (p.alt === undefined || p.alt === null)) {
      errors.push(`${at}: image needs alt text`);
    }
    if (block.type === 'gallery') {
      if (!Array.isArray(p.items) || p.items.length === 0) errors.push(`${at}: gallery needs items`);
      else p.items.forEach((it, j) => {
        if (!it || !it.src) errors.push(`${at}.items[${j}]: needs a src`);
        else if (it.alt === undefined || it.alt === null) errors.push(`${at}.items[${j}]: needs alt text`);
      });
    }
    if (block.type === 'video' && p.provider === 'file') {
      if (!VIDEO_FILE.test(String(p.src || ''))) errors.push(`${at}: a video file needs an https or /assets/ src ending in .mp4 or .webm`);
      if (!p.title) errors.push(`${at}: video needs a title for its accessible name`);
    } else if (block.type === 'video') {
      if (!['youtube', 'vimeo', 'file'].includes(p.provider)) errors.push(`${at}: video provider must be youtube, vimeo or file`);
      if (!p.id || !/^[a-zA-Z0-9_-]{4,20}$/.test(String(p.id))) errors.push(`${at}: video id is missing or malformed`);
      if (!p.title) errors.push(`${at}: video needs a title for its accessible name`);
    }
    if (block.type === 'button') {
      if (!p.label) errors.push(`${at}: button needs a label`);
      if (!safeHref(p.href || '')) errors.push(`${at}: button href is missing or not allowed`);
      if (p.variant && !BUTTON_VARIANTS.includes(p.variant)) errors.push(`${at}: unknown button variant "${p.variant}"`);
    }
    if (block.type === 'callout' && p.tone && !CALLOUT_TONES.includes(p.tone)) {
      errors.push(`${at}: unknown callout tone "${p.tone}"`);
    }
    if (block.type === 'columns') {
      if (depth > 0) { errors.push(`${at}: columns may not be nested (6.5)`); return; }
      if (!Array.isArray(p.columns) || p.columns.length < 2) errors.push(`${at}: columns needs at least two columns`);
      else p.columns.forEach((col, j) => {
        if (!Array.isArray(col)) { errors.push(`${at}.columns[${j}]: not a block array`); return; }
        const inner = validateBlocks(col, `${at}.columns[${j}]`, depth + 1);
        errors.push(...inner.errors);
        warnings.push(...inner.warnings);
      });
    }
    if (block.type === 'embed') {
      const host = embedHost(p.html);
      if (!host) errors.push(`${at}: embed must contain exactly one iframe from an allowed host`);
      else if (!EMBED_HOSTS.includes(host)) errors.push(`${at}: embed host "${host}" is not allowed`);
    }
    if (block.type === 'stat' && (p.value === undefined || p.value === '')) {
      errors.push(`${at}: stat needs a value — it is static text, never a counter (2.4.6)`);
    }
    if (block.type === 'faq') {
      if (!Array.isArray(p.items) || p.items.length === 0) errors.push(`${at}: faq needs items`);
      else p.items.forEach((it, j) => {
        if (!it || !it.q || !it.a) errors.push(`${at}.items[${j}]: needs a question and an answer`);
      });
    }
  });
  return { errors, warnings };
}

function embedHost(html) {
  const matches = String(html || '').match(/<iframe\b[^>]*>/gi) || [];
  if (matches.length !== 1) return null;
  const src = /\ssrc\s*=\s*"([^"]+)"/i.exec(matches[0]) || /\ssrc\s*=\s*'([^']+)'/i.exec(matches[0]);
  if (!src) return null;
  try {
    return new URL(src[1]).host;
  } catch {
    return null;
  }
}

function attr(name, value) {
  return value === undefined || value === null || value === '' ? '' : ` ${name}="${escapeHtml(value)}"`;
}

/** <img> with explicit dimensions and responsive sources (8.6). */
export function image(src, alt, { width, height, caption, sizes, lazy = true, className, priority = false, widths } = {}) {
  const safe = safeHref(src);
  if (!safe) return '';
  // The variants tools/responsive-images.js writes, named by the same rule. A
  // thumbnail then costs a thumbnail, not the full cover (8.6).
  const srcset = widths && /\.webp$/.test(safe)
    ? [...widths.map((w) => `${safe.replace(/\.webp$/, `-${w}.webp`)} ${w}w`), `${safe} ${width || 1600}w`].join(', ')
    : null;
  // alt is always written, including when it is empty: an absent alt and a
  // deliberately empty one mean different things to a screen reader.
  const img = `<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt ?? '')}"` +
    attr('width', width) + attr('height', height) +
    (srcset ? attr('srcset', srcset) : '') +
    (sizes ? attr('sizes', sizes) : '') +
    (lazy ? ' loading="lazy" decoding="async"' : ' decoding="async"') +
    (priority ? ' fetchpriority="high"' : '') +
    (alt === '' ? ' role="presentation"' : '') + ' />';
  if (!caption) return className ? `<span class="${escapeHtml(className)}">${img}</span>` : img;
  return `<figure class="figure${className ? ` ${escapeHtml(className)}` : ''}">${img}` +
    `<figcaption>${plaintext(caption)}</figcaption></figure>`;
}

export function link(href, label, { className, extra = '' } = {}) {
  const safe = safeHref(href) || '#';
  const external = isExternalHref(safe)
    ? ' target="_blank" rel="noopener"'
    : '';
  const icon = external ? '<span class="ext" aria-hidden="true"></span><span class="sr-only"> (opens in a new tab)</span>' : '';
  return `<a href="${escapeHtml(safe)}"${className ? ` class="${escapeHtml(className)}"` : ''}${external}${extra}>` +
    `${plaintext(label)}${icon}</a>`;
}

export function button({ label, href, variant = 'secondary' }) {
  const v = BUTTON_VARIANTS.includes(variant) ? variant : 'secondary';
  return link(href, label, { className: `btn btn-${v}` });
}

/**
 * Render a block document.
 * @returns {{html: string, warnings: string[]}}
 */
/** True when markup carries no visible text: tags, spaces and &nbsp; only. */
function isBlank(html) {
  return String(html).replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').trim() === '';
}

export function renderBlocks(blocks, ctx = {}) {
  const warnings = [];
  const html = (blocks || []).map((b) => renderBlock(b, ctx, warnings)).filter(Boolean).join('\n');
  return { html, warnings };
}

function renderBlock(block, ctx, warnings, depth = 0) {
  if (!block || typeof block !== 'object' || !BLOCK_TYPES.includes(block.type)) {
    warnings.push(`skipped unknown block ${JSON.stringify(block && block.type)}`);
    return '';
  }
  const p = block.props || {};
  switch (block.type) {
    case 'html':
      return String(p.html || '');
    case 'heading': {
      const level = [2, 3, 4].includes(Number(p.level)) ? Number(p.level) : 2;
      const id = p.id && /^[a-z0-9-]+$/.test(p.id) ? ` id="${escapeHtml(p.id)}"` : '';
      const text = richtext(p.html);
      // An empty heading is worse than a missing one: it breaks the outline a
      // screen reader announces (Part 14).
      return isBlank(text) ? '' : `<h${level}${id}>${text}</h${level}>`;
    }
    case 'text': {
      // WordPress left 117 paragraphs across the library holding nothing but a
      // non-breaking space. Rendered, each one is an unexplained gap in the
      // reading - so a paragraph with no visible text is not a paragraph.
      const body = richtext(p.html);
      return isBlank(body) ? '' : `<p>${body}</p>`;
    }
    case 'list': {
      const tag = p.style === 'number' ? 'ol' : 'ul';
      const items = (p.items || []).map((i) => `<li>${richtext(i)}</li>`).join('');
      return items ? `<${tag} class="prose-list">${items}</${tag}>` : '';
    }
    case 'image':
      return image(p.src, p.alt, {
        width: p.width, height: p.height, caption: p.caption,
        className: p.align ? `align-${String(p.align).replace(/[^a-z]/g, '')}` : undefined
      });
    case 'gallery': {
      const cols = Math.min(Math.max(Number(p.columns) || 3, 2), 4);
      const items = (p.items || []).map((it) =>
        `<li>${image(it.src, it.alt, { caption: it.caption, width: it.width, height: it.height })}</li>`
      ).join('');
      return items ? `<ul class="gallery" data-columns="${cols}">${items}</ul>` : '';
    }
    case 'video': {
      // "Video" is the placeholder title the migration gave every clip: it names
      // the iframe for a screen reader but says nothing worth a caption.
      const caption = p.caption || (p.title && p.title !== 'Video' ? p.title : '');
      const figcaption = caption ? `<figcaption>${plaintext(caption)}</figcaption>` : '';
      if (p.provider === 'file') {
        if (!VIDEO_FILE.test(String(p.src || ''))) return '';
        const poster = p.poster ? ` poster="${escapeHtml(p.poster)}"` : '';
        return `<figure class="video"><video controls playsinline preload="metadata"${poster} src="${escapeHtml(p.src)}" title="${escapeHtml(p.title || 'Video')}"></video>${figcaption}</figure>`;
      }
      // Plays on the page. Until the click, the frame holds only our own poster
      // (srcdoc), so nothing is fetched from YouTube or Vimeo; the click loads the
      // privacy-mode player into the same frame. No script.
      const id = encodeURIComponent(p.id || '');
      const player = p.provider === 'vimeo'
        ? `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1`
        : `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
      const facade = '<style>*{margin:0}html,body,a{height:100%}a{display:block;position:relative}' +
        'img{width:100%;height:100%;object-fit:cover;display:block}' +
        'b{position:absolute;left:50%;top:50%;width:68px;height:68px;margin:-34px 0 0 -34px;border-radius:50%;background:orangered}' +
        'b::after{content:"";position:absolute;left:27px;top:22px;border-left:20px solid white;border-top:12px solid transparent;border-bottom:12px solid transparent}</style>' +
        `<a href="${escapeHtml(player)}" aria-label="Play: ${escapeHtml(plaintext(p.title || 'Video'))}">` +
        `<img src="${escapeHtml(p.poster || DEFAULT_COVER)}" alt=""><b></b></a>`;
      return `<figure class="video"><div class="embed">` +
        `<iframe src="${escapeHtml(player)}" srcdoc="${escapeHtml(facade)}" title="${escapeHtml(plaintext(p.title || 'Video'))}" ` +
        `loading="lazy" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>` +
        `</div>${figcaption}</figure>`;
    }
    case 'quote':
      // <cite>, not <footer>: a quote's attribution is a citation, and a second
      // <footer> on the page muddies the landmark map.
      return `<blockquote><p>${richtext(p.html)}</p>` +
        (p.attribution ? `<cite>${plaintext(p.attribution)}</cite>` : '') + `</blockquote>`;
    case 'button':
      return `<p class="block-button">${button(p)}</p>`;
    case 'callout': {
      const tone = CALLOUT_TONES.includes(p.tone) ? p.tone : 'info';
      return `<aside class="callout callout-${tone}"><p>${richtext(p.html)}</p></aside>`;
    }
    case 'columns': {
      if (depth > 0) { warnings.push('nested columns flattened'); return ''; }
      const ratio = /^[0-9]+-[0-9]+$/.test(String(p.ratio || '')) ? p.ratio : 'even';
      const cols = (p.columns || []).map((col) =>
        `<div class="col">${(col || []).map((b) => renderBlock(b, ctx, warnings, depth + 1)).filter(Boolean).join('\n')}</div>`
      ).join('');
      return cols ? `<div class="columns" data-ratio="${escapeHtml(ratio)}">${cols}</div>` : '';
    }
    case 'divider':
      return '<hr class="divider" />';
    case 'spacer': {
      const size = ['s', 'm', 'l'].includes(p.size) ? p.size : 'm';
      return `<div class="spacer spacer-${size}" aria-hidden="true"></div>`;
    }
    case 'embed': {
      const host = embedHost(p.html);
      if (!host || !EMBED_HOSTS.includes(host)) {
        warnings.push(`embed from "${host}" rejected`);
        return '';
      }
      const src = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(p.html)[1];
      const title = plaintext(p.title || 'Embedded content');
      return `<div class="embed"><iframe src="${escapeHtml(src)}" title="${title}" ` +
        `loading="lazy" referrerpolicy="no-referrer" allowfullscreen></iframe></div>`;
    }
    case 'stat':
      return `<div class="stat"><span class="stat-value">${plaintext(p.value)}` +
        (p.suffix ? `<span class="stat-suffix">${plaintext(p.suffix)}</span>` : '') +
        `</span><span class="stat-label">${plaintext(p.label)}</span></div>`;
    case 'logoRow': {
      const clients = ctx.clients || {};
      const items = (p.clients || []).map((slug) => {
        const c = clients[slug];
        if (!c) { warnings.push(`logoRow: unknown client "${slug}"`); return ''; }
        const logo = image(c.logo, `${c.name} logo`, { width: 160, height: 64 });
        return `<li>${c.url ? `<a href="${escapeHtml(c.url)}">${logo}</a>` : logo}</li>`;
      }).filter(Boolean).join('');
      return items ? `<ul class="logo-strip">${items}</ul>` : '';
    }
    case 'faq': {
      const items = (p.items || []).map((it) =>
        `<details class="faq-item"><summary>${plaintext(it.q)}</summary>` +
        `<div class="faq-answer">${richtext(it.a)}</div></details>`
      ).join('');
      return items ? `<div class="faq">${items}</div>` : '';
    }
    case 'cta':
      return `<aside class="cta-band"><div class="wrap">` +
        `<h2>${plaintext(p.title)}</h2>` +
        (p.text ? `<p>${richtext(p.text)}</p>` : '') +
        (p.button ? button({ ...p.button, variant: p.button.variant || 'primary' }) : '') +
        `</div></aside>`;
    case 'relatedManual':
      return ''; // consumed by the page template, not rendered inline
    default:
      return '';
  }
}

/** FAQ blocks feed FAQPage JSON-LD (13.2). */
export function collectFaq(blocks) {
  const out = [];
  for (const b of blocks || []) {
    if (b && b.type === 'faq') out.push(...(b.props?.items || []));
    if (b && b.type === 'columns') for (const col of b.props?.columns || []) out.push(...collectFaq(col));
  }
  return out;
}

/** A relatedManual block overrides the automatic related list (6.5). */
export function manualRelated(blocks) {
  const b = (blocks || []).find((x) => x && x.type === 'relatedManual');
  return b ? (b.props?.items || []) : null;
}
