// A real preview, rendered by the same build function as the published page, never
// an approximation (12.5). The server never renders a page by itself (5.2).
import { collect } from '../../build/collect.js';
import { assets } from '../../build/index.js';
import { renderItem, renderStatic } from '../../build/render-item.js';
import { parseBlockDocument } from '../../lib/blocks.js';
import { isType } from '../../lib/types.js';
import { isValidSlug, itemUrl } from '../../lib/urls.js';
import { ApiError } from './items.js';

export function previewHtml(payload, { baseUrl = process.env.PUBLIC_URL || 'http://localhost:4000' } = {}) {
  const { type, slug = 'preview', data = {}, body = '{"blocks":[]}' } = payload || {};
  if (!isType(type)) throw new ApiError(400, `unknown type "${type}"`);
  if (!isValidSlug(slug)) throw new ApiError(400, `"${slug}" is not a valid slug`);

  let blocks;
  try {
    blocks = parseBlockDocument(body, 'preview');
  } catch (err) {
    throw new ApiError(422, err.message);
  }

  const collected = collect();
  const item = {
    ...data,
    type,
    slug,
    blocks,
    url: itemUrl(type, slug),
    file: 'preview',
    tags: data.tags || [],
    sections: data.sections || []
  };
  // The preview item is in the index too, so lists behave exactly as they will
  // once it is published — and still never list the page itself (R13).
  const ctx = {
    ...collected,
    index: [item, ...collected.index.filter((i) => !(i.type === type && i.slug === slug))],
    baseUrl,
    shell: { ...assets(), newsletterAction: collected.formsConnected ? '/newsletter/' : '' }
  };
  const rendered = type === 'page' ? renderStatic(item, ctx) : renderItem(item, ctx);
  return { html: rendered.html, warnings: rendered.warnings };
}
