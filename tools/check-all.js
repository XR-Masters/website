// Everything in 18.5, in one command, with the three buckets printed at the end.
import { build } from '../src/build/index.js';
import { legacyGrep } from './legacy-grep.js';
import { linkCheck } from './link-check.js';
import { a11yCheck } from './a11y-check.js';
import { weightCheck } from './weight-check.js';
import { seoCheck } from './seo-check.js';
import { bomCheck } from './bom-check.js';
import { urlCheck, loadLiveUrls } from './url-check.js';
import { buildTwice } from './build-twice.js';
import { report } from './lib/dist-pages.js';

const result = build();
for (const w of result.warnings) console.warn(`build warning: ${w}`);
if (result.errors.length) {
  for (const e of result.errors) console.error(`build error: ${e}`);
  process.exit(1);
}
console.log(`build: ${result.files.length} files`);

let failed = 0;
const run = (name, fn) => {
  const { problems, checked } = fn();
  failed += report(name, problems, { checked });
};

run('bom-check', bomCheck);
run('legacy-grep', legacyGrep);
run('link-check', linkCheck);
run('a11y-check', a11yCheck);
run('weight-check', weightCheck);
run('seo-check', seoCheck);
run('build-twice', buildTwice);

const live = loadLiveUrls();
if (live) run('url-check', () => urlCheck(live));
else console.log('url-check: skipped — no tools/generated/live-urls.txt yet (Stage 2)');

process.exit(failed ? 1 : 0);
