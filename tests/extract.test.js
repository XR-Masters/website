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
