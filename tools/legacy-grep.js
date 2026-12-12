// The WordPress tripwire (18.6). The build fails if the old site leaks back in,
// one page at a time.
import { distFiles, readDist, report, isMain } from './lib/dist-pages.js';

export const FORBIDDEN = [
  'elementor', 'wpbf-', 'eael-', 'wp-content/plugins', 'data-rocket', 'jquery',
  'admin-ajax', 'data-elementor-type', '[elementor-tag', 'wp-block-'
];

export function legacyGrep() {
  const problems = [];
  const text = distFiles().filter((f) => /\.(html|css|js|json|xml|txt)$/.test(f));
  for (const rel of text) {
    // A retired WordPress address may contain the word; the redirect table and the
    // links that point into it are the one legitimate place for it to survive.
    const contents = readDist(rel).toLowerCase().split('/elementor_reflogo/').join('/legacy-brand/');
    for (const needle of FORBIDDEN) {
      if (contents.includes(needle.toLowerCase())) problems.push(`${rel}: contains "${needle}"`);
    }
  }
  return { problems, checked: `${text.length} text files, ${FORBIDDEN.length} patterns` };
}

if (isMain(import.meta.url)) {
  const { problems, checked } = legacyGrep();
  process.exit(report('legacy-grep', problems, { checked }));
}
