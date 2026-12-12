// data/clients.json from the 26 brand pages (Appendix A). The logos live in the
// homepage loop on the live site, one image per brand page, so that is where they
// are read from — their own pages only carry the default featured image.
import { writeFileSync, readFileSync } from 'node:fs';
import { repoPath } from '../build/collect.js';
import { ORIGIN, cached } from './crawl.js';
import { buildInventory } from './inventory.js';
import { fetchImage } from './media.js';

const LOOP_RE = /e-loop-item-\d+([\s\S]{0,6000}?)(?=e-loop-item-\d+|$)/g;
const ALL_IMG_RE = /(?:data-lazy-src|src|data-src)="(https:\/\/[^"]*\/wp-content\/uploads\/[^"]+)"/gi;

export async function buildClients({ log = () => {} } = {}) {
  const { items } = await buildInventory();
  const brands = new Map(items.filter((i) => i.type === 'clientLogo').map((i) => [i.slug, i.title]));

  // The logos live in the homepage loop, which carries each brand's WordPress post
  // id but no link to its page. The brand page carries the same id in its body
  // class, so the two are joined on it.
  const idOf = new Map();
  for (const slug of brands.keys()) {
    const html = cached(`${ORIGIN}/elementor_reflogo/${slug}/`);
    const id = html && /\bpostid-(\d+)/.exec(html);
    if (id) idOf.set(id[1], slug);
  }
  const home = cached(`${ORIGIN}/`);
  if (!home) throw new Error('the homepage is not in the crawl cache — run src/migrate/crawl.js first');

  const found = new Map();
  for (const chunk of home.matchAll(LOOP_RE)) {
    const block = chunk[1];
    const id = /\bpost-(\d+)\b/.exec(block);
    const img = ALL_IMG_RE.exec(block);
    ALL_IMG_RE.lastIndex = 0;
    if (!id || !img) continue;
    const slug = idOf.get(id[1]);
    if (slug && !found.has(slug)) found.set(slug, img[1]);
  }

  const clients = [];
  const missing = [];
  for (const [slug, name] of brands) {
    const source = found.get(slug);
    if (!source) { missing.push(slug); continue; }
    const got = await fetchImage(source, { slug: `client-${slug}`, date: '2020-01-01', index: 1 });
    if (!got.path) { missing.push(slug); continue; }
    log(`${slug}: ${got.path}`);
    clients.push({
      slug,
      name,
      logo: got.path,
      // 9.1 wants each logo to link to its project. Which project belongs to which
      // brand is Ege's to say, so the link stays empty rather than guessed (R11).
      url: null,
      legacyUrl: `/elementor_reflogo/${slug}/`
    });
  }

  const file = repoPath('data/clients.json');
  const previous = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, `${JSON.stringify({
    _note: previous._note,
    _missing: missing,
    clients: clients.sort((a, b) => (a.slug < b.slug ? -1 : 1))
  }, null, 2)}\n`, 'utf8');
  return { clients, missing };
}

if (process.argv[1]?.endsWith('clients.js')) {
  const { clients, missing } = await buildClients({ log: (l) => process.stdout.write(`${l}\n`) });
  console.log(`${clients.length} brands written, ${missing.length} without a logo: ${missing.join(', ') || 'none'}`);
}
