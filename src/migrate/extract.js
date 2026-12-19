// HTML -> blocks, using the mapping in 17.3. Hard rules: never invent text, never
// OCR an image, keep the original order, drop every wrapper, and flag anything that
// cannot be mapped instead of guessing.
import { parseHtml, classesOf, hasClass, find, findAll, innerHtml, textOf, toHtml } from './html.js';
import { richtext, plaintext } from '../lib/richtext.js';
import { decodeEntities } from './inventory.js';

let seq = 0;
const block = (type, props) => ({ id: `b${(seq += 1)}`, type, props });
export const resetIds = () => { seq = 0; };

// Dropped on purpose (17.3): navigation, chrome, decoration, and the plugin widgets
// that render a list of other posts — every list on the new site is generated (R13).
const DROP_WIDGETS = /^(form|nav-menu|n-menu|search-form|social-icons|theme-site-logo|loop-grid|loop-carousel|posts|sitemap|breadcrumbs|theme-post-title|theme-post-excerpt|shortcode|html|menu-anchor|global|login|author-box|post-navigation|post-comments|share-buttons|animated-headline|icon|elementor-blog-posts|eael-[a-z-]+|premium-[a-z-]+)$/;

/** Elementor widget type, or null when the node is not a widget. */
function widgetType(node) {
  // Modifier classes like elementor-widget-divider--view-line name a style, not a
  // widget; the widget itself is always the one without the double hyphen.
  const c = classesOf(node).find((x) => /^elementor-widget-[a-z0-9-]+$/.test(x) &&
    !x.includes('--') && x !== 'elementor-widget-container' && x !== 'elementor-widget-wrap');
  return c ? c.replace('elementor-widget-', '') : null;
}

function videoFrom(src) {
  const yt = /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/.exec(src);
  if (yt) return { provider: 'youtube', id: yt[1] };
  const vi = /(?:player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/.exec(src);
  if (vi) return { provider: 'vimeo', id: vi[1] };
  return null;
}

function imageBlock(node, warn) {
  const img = node.tag === 'img' ? node : find([node], (n) => n.tag === 'img');
  if (!img) return null;
  const src = img.attrs['data-src'] || img.attrs.src;
  if (!src || src.startsWith('data:')) return null;
  const caption = find([node], (n) => n.tag === 'figcaption');
  // WordPress fills alt with the file name or the pixel size often enough that
  // those have to be treated as no alt text at all.
  let alt = decodeEntities(img.attrs.alt || '').trim();
  if (/^\d+\s*[x×]\s*\d+$/i.test(alt) || /\.(jpe?g|png|gif|webp)$/i.test(alt) ||
    /^(image|img|screenshot|photo)[\s_-]*\d*$/i.test(alt)) alt = '';
  if (!alt) warn(`image without alt text: ${src}`);
  const props = { src, alt };
  if (img.attrs.width) props.width = Number(img.attrs.width) || undefined;
  if (img.attrs.height) props.height = Number(img.attrs.height) || undefined;
  if (caption) props.caption = plaintext(textOf(caption).trim());
  return block('image', props);
}

function listBlock(node) {
  const items = (node.children || []).filter((n) => n.tag === 'li')
    .map((li) => richtext(innerHtml(li)).trim()).filter(Boolean);
  return items.length ? block('list', { style: node.tag === 'ol' ? 'number' : 'bullet', items }) : null;
}

function textBlock(html) {
  const clean = richtext(html).replace(/^(\s|<br \/>)+|(\s|<br \/>)+$/g, '').trim();
  return clean && textOf({ children: parseHtml(clean), tag: '#root' }).trim() ? block('text', { html: clean }) : null;
}

/**
 * One node -> zero or more blocks.
 * @param {(msg: string) => void} warn
 */
function fromNode(node, warn, out) {
  const push = (b) => { if (b) out.push(b); };
  if (node.tag === '#text') {
    push(textBlock(node.text));
    return;
  }

  const widget = widgetType(node);
  if (widget) {
    if (DROP_WIDGETS.test(widget)) { warn(`dropped widget: ${widget}`); return; }
    switch (widget) {
      case 'heading': {
        const h = find([node], (n) => /^h[1-6]$/.test(n.tag));
        const level = h ? Math.min(Math.max(Number(h.tag[1]), 2), 4) : 2;
        const html = richtext(innerHtml(h || node)).trim();
        if (html) push(block('heading', { level, html }));
        return;
      }
      case 'text-editor':
      case 'testimonial':
        descend(node, warn, out);
        return;
      case 'image':
      case 'theme-post-featured-image':
        push(imageBlock(node, warn));
        return;
      case 'image-box': {
        const h = find([node], (n) => /^h[2-6]$/.test(n.tag));
        push(imageBlock(node, warn));
        if (h) push(block('heading', { level: 3, html: richtext(innerHtml(h)).trim() }));
        const p = find([node], (n) => hasClass(n, 'elementor-image-box-description'));
        if (p) push(textBlock(innerHtml(p)));
        return;
      }
      case 'gallery':
      case 'image-gallery':
      case 'image-carousel': {
        const items = findAll([node], (n) => n.tag === 'img')
          .map((img) => ({ src: img.attrs['data-src'] || img.attrs.src, alt: decodeEntities(img.attrs.alt || '') }))
          .filter((i) => i.src && !i.src.startsWith('data:'));
        if (items.length) {
          for (const i of items) if (!i.alt) warn(`gallery image without alt text: ${i.src}`);
          push(block('gallery', { columns: 3, items }));
        }
        return;
      }
      case 'video': {
        const frame = find([node], (n) => n.tag === 'iframe');
        // data-settings arrives entity-encoded, so it is decoded before it is read.
        const settings = decodeEntities(node.attrs['data-settings'] || '');
        const url = (frame && (frame.attrs.src || frame.attrs['data-src'])) ||
          (/"(?:youtube|vimeo)_url":"([^"]+)"/.exec(settings) || [])[1] || '';
        const v = videoFrom(decodeEntities(url).replace(/\\\//g, '/'));
        if (v) push(block('video', { ...v, title: 'Video' }));
        else warn('video widget without a recognisable YouTube or Vimeo id');
        return;
      }
      case 'button': {
        const a = find([node], (n) => n.tag === 'a');
        const label = a ? plaintext(textOf(a).trim()) : '';
        if (a && label && a.attrs.href) push(block('button', { label, href: a.attrs.href, variant: 'secondary' }));
        return;
      }
      case 'blockquote':
      case 'quote':
        descend(node, warn, out);
        return;
      case 'counter': {
        // The page shows 0 until a script counts up, but the end value is in the
        // markup as data-to-value. Read it, and write it as static text (2.4.6).
        const part = (cls) => plaintext(textOf(find([node], (n) => hasClass(n, cls)) || { children: [] }).trim());
        const label = part('elementor-counter-title');
        const to = find([node], (n) => hasClass(n, 'elementor-counter-number'))?.attrs?.['data-to-value']?.trim();
        if (!to) {
          warn(`counter widget without a data-to-value — value needed from Ege${label ? ` ("${label}")` : ''} (2.4.6)`);
          return;
        }
        const suffix = part('elementor-counter-number-suffix');
        push(block('stat', { value: `${part('elementor-counter-number-prefix')}${to}`, ...(suffix && { suffix: ` ${suffix}` }), label }));
        return;
      }
      case 'icon-list': {
        const items = findAll([node], (n) => hasClass(n, 'elementor-icon-list-text'))
          .map((n) => richtext(innerHtml(n)).trim()).filter(Boolean);
        if (items.length) push(block('list', { style: 'bullet', items }));
        return;
      }
      case 'toggle':
      case 'accordion': {
        const qs = findAll([node], (n) => hasClass(n, 'elementor-tab-title')).map((n) => plaintext(textOf(n).trim()));
        const as = findAll([node], (n) => hasClass(n, 'elementor-tab-content')).map((n) => richtext(innerHtml(n)).trim());
        const items = qs.map((q, i) => ({ q, a: as[i] || '' })).filter((i) => i.q && i.a);
        if (items.length) push(block('faq', { items }));
        return;
      }
      case 'divider':
        push(block('divider', {}));
        return;
      case 'spacer':
        push(block('spacer', { size: 'm' }));
        return;
      default:
        warn(`unmapped widget: ${widget}`);
        descend(node, warn, out);
        return;
    }
  }

  switch (node.tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const html = richtext(innerHtml(node)).trim();
      if (html) push(block('heading', { level: Math.min(Math.max(Number(node.tag[1]), 2), 4), html }));
      return;
    }
    case 'p': {
      const img = find([node], (n) => n.tag === 'img');
      const frame = find([node], (n) => n.tag === 'iframe');
      if (frame) { fromNode(frame, warn, out); return; }
      if (img && textOf(node).trim() === '') { push(imageBlock(node, warn)); return; }
      push(textBlock(innerHtml(node)));
      return;
    }
    case 'ul': case 'ol':
      push(listBlock(node));
      return;
    case 'figure': case 'img':
      push(imageBlock(node, warn));
      return;
    case 'blockquote': {
      const cite = find([node], (n) => n.tag === 'cite' || n.tag === 'footer');
      const html = richtext(innerHtml(node).replace(cite ? toHtml(cite) : '\u0000', '')).trim();
      if (html) push(block('quote', { html, attribution: cite ? plaintext(textOf(cite).trim()) : undefined }));
      return;
    }
    case 'hr':
      push(block('divider', {}));
      return;
    case 'iframe': {
      const v = videoFrom(node.attrs.src || node.attrs['data-src'] || '');
      if (v) push(block('video', { ...v, title: 'Video' }));
      else warn(`dropped iframe: ${node.attrs.src || '(no src)'}`);
      return;
    }
    case 'table':
      warn('table dropped: the block model has no table type');
      return;
    case 'br': case 'style': case 'script': case 'form': case 'button': case 'svg':
      return;
    default:
      descend(node, warn, out);
  }
}

function descend(node, warn, out) {
  for (const child of node.children || []) fromNode(child, warn, out);
}

/** Collapse runs of adjacent text blocks that the HTML split for layout reasons. */
function tidy(blocks) {
  const out = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (b.type === 'spacer' && (!prev || prev.type === 'spacer' || prev.type === 'divider')) continue;
    if (b.type === 'divider' && prev && prev.type === 'divider') continue;
    out.push(b);
  }
  while (out.length && ['spacer', 'divider'].includes(out[out.length - 1].type)) out.pop();
  return out;
}

/**
 * @param {string} html the page or post body
 * @returns {{blocks: object[], warnings: string[]}}
 */
export function extractBlocks(html) {
  resetIds();
  const warnings = [];
  const warn = (msg) => { if (!warnings.includes(msg)) warnings.push(msg); };
  const tree = parseHtml(html);
  // A full page: work inside the Elementor post wrapper, never the header or footer.
  const scope = find(tree, (n) => n.attrs?.['data-elementor-type'] === 'wp-post' ||
    n.attrs?.['data-elementor-type'] === 'wp-page') ||
    find(tree, (n) => n.tag === 'article' || n.tag === 'main') ||
    { children: tree };
  const out = [];
  descend(scope, warn, out);
  return { blocks: tidy(out), warnings };
}
