import test from 'node:test';
import assert from 'node:assert/strict';
import { renderBlocks, validateBlocks, parseBlockDocument, BLOCK_TYPES, collectFaq, manualRelated } from '../src/lib/blocks.js';

const render = (blocks, ctx) => renderBlocks(blocks, ctx).html;

test('every block type in the reference renders something, or is deliberately silent', () => {
  const samples = {
    heading: { level: 2, html: 'H' },
    text: { html: 'T' },
    list: { style: 'bullet', items: ['a'] },
    image: { src: '/a.png', alt: 'a', width: 10, height: 10 },
    gallery: { items: [{ src: '/a.png', alt: 'a' }] },
    video: { provider: 'youtube', id: 'abcd1234', title: 'V' },
    quote: { html: 'Q', attribution: 'A' },
    button: { label: 'B', href: '/x/' },
    callout: { tone: 'info', html: 'C' },
    columns: { columns: [[{ type: 'text', props: { html: 'l' } }], [{ type: 'text', props: { html: 'r' } }]] },
    divider: {},
    spacer: { size: 'm' },
    embed: { html: '<iframe src="https://player.vimeo.com/video/1"></iframe>', title: 'E' },
    stat: { value: '12', label: 'things' },
    html: { html: '<p>raw</p>' },
    logoRow: { clients: ['acme'] },
    faq: { items: [{ q: 'Q', a: 'A' }] },
    cta: { title: 'CTA', text: 'x', button: { label: 'Go', href: '/x/' } },
    relatedManual: { items: [{ type: 'news', slug: 'x' }] }
  };
  assert.deepEqual(Object.keys(samples).sort(), [...BLOCK_TYPES].sort());
  const ctx = { clients: { acme: { slug: 'acme', name: 'Acme', logo: '/l.svg', url: '/projects/x/' } } };
  for (const [type, props] of Object.entries(samples)) {
    const html = render([{ id: 'b', type, props }], ctx);
    if (type === 'relatedManual') assert.equal(html, '', 'relatedManual is consumed by the template');
    else assert.ok(html.length > 0, `${type} rendered nothing`);
  }
});

test('an unknown block type is skipped with a warning and never rendered raw', () => {
  const { html, warnings } = renderBlocks([
    { id: 'a', type: 'elementor-widget', props: { html: '<script>x</script>' } },
    { id: 'b', type: 'text', props: { html: 'kept' } }
  ]);
  assert.equal(html, '<p>kept</p>');
  assert.equal(warnings.length, 1);
  const { warnings: vw } = validateBlocks([{ type: 'elementor-widget' }]);
  assert.match(vw.join(), /unknown block type/);
});

test('h1 cannot come from a block: the page title owns it', () => {
  const { errors } = validateBlocks([{ type: 'heading', props: { level: 1, html: 'x' } }]);
  assert.match(errors.join(), /level must be 2, 3 or 4/);
  assert.match(render([{ type: 'heading', props: { level: 9, html: 'x' } }]), /^<h2>/);
});

test('an image without alt text is a build error', () => {
  assert.match(validateBlocks([{ type: 'image', props: { src: '/a.png' } }]).errors.join(), /needs alt text/);
  assert.equal(validateBlocks([{ type: 'image', props: { src: '/a.png', alt: '' } }]).errors.length, 0);
});

test('a decorative image still writes an empty alt', () => {
  const html = render([{ type: 'image', props: { src: '/a.png', alt: '', width: 2, height: 2 } }]);
  assert.match(html, /alt=""/);
  assert.match(html, /role="presentation"/);
});

test('columns nest exactly one level deep', () => {
  const inner = { type: 'columns', props: { columns: [[], []] } };
  const { errors } = validateBlocks([{ type: 'columns', props: { columns: [[inner], [{ type: 'text', props: { html: 'x' } }]] } }]);
  assert.match(errors.join(), /may not be nested/);
});

test('an embed from an unlisted host is refused', () => {
  const bad = { type: 'embed', props: { html: '<iframe src="https://evil.example/x"></iframe>' } };
  assert.match(validateBlocks([bad]).errors.join(), /not allowed/);
  const { html, warnings } = renderBlocks([bad]);
  assert.equal(html, '');
  assert.equal(warnings.length, 1);
});

test('a stat is static text, never a counter that can render zero', () => {
  assert.match(validateBlocks([{ type: 'stat', props: { label: 'x' } }]).errors.join(), /never a counter/);
  const html = render([{ type: 'stat', props: { value: '12', suffix: 'x', label: 'times' } }]);
  assert.match(html, />12</);
  assert.doesNotMatch(html, /data-counter|elementor/);
});

test('a video plays on the page, with no script and nothing fetched from YouTube before the click', () => {
  const html = render([{ type: 'video', props: { provider: 'youtube', id: 'abcd1234', title: 'V', poster: '/p.png' } }]);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/abcd1234\?autoplay=1/);
  // Until the click the frame shows our own poster (srcdoc), linking to the player.
  assert.match(html, /srcdoc="[^"]*&lt;img src=&quot;\/p\.png&quot;/);
  assert.match(html, /title="V" loading="lazy"/);
});

test('a video always shows a still, so the play button is never on nothing', () => {
  const none = render([{ type: 'video', props: { provider: 'youtube', id: 'abcd1234', title: 'Video' } }]);
  assert.match(none, /&lt;img src=&quot;\/brand\/default-cover\.webp&quot;/);
  // The placeholder title names the frame, but is not worth a caption.
  assert.doesNotMatch(none, /<figcaption>/);
});

test('a video file plays in a native player; a bad src renders nothing and fails validation', () => {
  const ok = { type: 'video', props: { provider: 'file', src: '/assets/2022/04/clip.mp4', title: 'Demo' } };
  assert.match(render([ok]), /<video controls playsinline preload="metadata" src="\/assets\/2022\/04\/clip\.mp4"/);
  assert.deepEqual(validateBlocks([ok]).errors, []);
  const bad = { type: 'video', props: { provider: 'file', src: 'javascript:alert(1)//.mp4', title: 'X' } };
  assert.equal(render([bad]), '');
  assert.match(validateBlocks([bad]).errors.join(), /video file/);
});

test('the FAQ is details and summary, so it works without JavaScript', () => {
  const html = render([{ type: 'faq', props: { items: [{ q: 'Q', a: 'A' }] } }]);
  assert.match(html, /<details/);
  assert.match(html, /<summary>Q<\/summary>/);
});

test('a logoRow entry with no matching client is dropped and reported', () => {
  const { html, warnings } = renderBlocks([{ type: 'logoRow', props: { clients: ['nope'] } }], { clients: {} });
  assert.equal(html, '');
  assert.match(warnings.join(), /unknown client/);
});

test('a body that is not block JSON fails with the file name', () => {
  assert.throws(() => parseBlockDocument('not json', 'content/news/x.md'), /content\/news\/x\.md/);
  assert.deepEqual(parseBlockDocument(''), []);
  assert.throws(() => parseBlockDocument('{"foo":1}', 'x'), /no "blocks" array/);
});

test('duplicate block ids are an error', () => {
  const { errors } = validateBlocks([
    { id: 'b1', type: 'text', props: { html: 'a' } },
    { id: 'b1', type: 'text', props: { html: 'b' } }
  ]);
  assert.match(errors.join(), /duplicate block id/);
});

test('faq items and a manual related list can be read back out of a document', () => {
  const blocks = [
    { type: 'faq', props: { items: [{ q: 'Q', a: 'A' }] } },
    { type: 'relatedManual', props: { items: [{ type: 'news', slug: 'x' }] } }
  ];
  assert.equal(collectFaq(blocks).length, 1);
  assert.deepEqual(manualRelated(blocks), [{ type: 'news', slug: 'x' }]);
  assert.equal(manualRelated([]), null);
});
