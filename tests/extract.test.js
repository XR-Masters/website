import test from 'node:test';
import assert from 'node:assert/strict';
import { extractBlocks } from '../src/migrate/extract.js';

const counter = (to, prefix = '', suffix = '') =>
  `<div class="elementor-widget elementor-widget-counter" data-widget_type="counter.default">` +
  `<div class="elementor-counter"><div class="elementor-counter-number-wrapper">` +
  `<span class="elementor-counter-number-prefix">${prefix}</span>` +
  `<span class="elementor-counter-number"${to === null ? '' : ` data-to-value="${to}"`} data-from-value="0">0</span>` +
  `<span class="elementor-counter-number-suffix">${suffix}</span></div></div></div>`;
const page = (...widgets) => `<div data-elementor-type="wp-post">${widgets.join('')}</div>`;

test('a counter keeps the number its script counted up to, as static text', () => {
  const { blocks, warnings } = extractBlocks(page(counter('2.4', '', ' Kat'), counter('70', '%')));
  const stats = blocks.filter((b) => b.type === 'stat').map((b) => b.props);
  assert.deepEqual(stats.map((s) => [s.value, s.suffix]), [['2.4', ' Kat'], ['%70', undefined]]);
  assert.equal(warnings.filter((w) => /counter/.test(w)).length, 0);
  // Without a value there is nothing true to write: flag it, never a 0.
  const none = extractBlocks(page(counter(null)));
  assert.equal(none.blocks.filter((b) => b.type === 'stat').length, 0);
  assert.match(none.warnings.join(), /value needed from Ege/);
});

test('a project takes the picture on its archive card, not the site default in og:image', async () => {
  const { cardCovers } = await import('../src/migrate/inventory.js');
  const card = (slug, srcset) => `<a href="https://www.xr-masters.com/xperiences/${slug}/"> <picture>` +
    `<source data-lazy-srcset="https://www.xr-masters.com/wp-content/webp-express/x.jpg.webp 800w" type="image/webp">` +
    `<img src="data:image/svg+xml,%3Csvg%3E" data-lazy-srcset="${srcset}"></picture></a>`;
  const covers = cardCovers(card('one', 'https://x.test/a-300x169.jpg 300w, https://x.test/a.jpg 1326w, https://x.test/a-800x451.jpg 800w') +
    card('one', 'https://x.test/later.jpg 900w'), '/xperiences/');
  // Largest original wins, the lazy-load placeholder never does, the first card for an item wins.
  assert.equal(covers.get('/xperiences/one/'), 'https://x.test/a.jpg');
  assert.equal(covers.size, 1);
});
