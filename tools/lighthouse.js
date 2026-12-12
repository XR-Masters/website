// The Part 15 lab targets, measured rather than assumed: Lighthouse ≥ 95 on
// Performance, Accessibility, Best Practices and SEO, for the four page types.
// Dev-only, like the rest of tools/.
import { once } from 'node:events';
import { writeFileSync, mkdirSync } from 'node:fs';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';
import { build } from '../src/build/index.js';
import { createSiteServer } from '../src/server/server.js';
import { repoPath } from '../src/build/collect.js';

export const TARGET = 95;
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/** One page of each kind the prompt names (15.1). */
export function pagesToMeasure(index) {
  const article = index.find((i) => i.type === 'news');
  const project = index.find((i) => i.type === 'projects');
  return [
    { name: 'home', url: '/' },
    { name: 'listing', url: '/news/' },
    { name: 'article', url: article ? article.url : '/news/' },
    { name: 'project', url: project ? project.url : '/projects/' },
    { name: 'form', url: '/contact-us/' }
  ];
}

export async function runLighthouse({ log = () => {} } = {}) {
  const built = build();
  if (built.errors.length) throw new Error(`the build failed: ${built.errors[0]}`);

  const server = createSiteServer();
  server.listen(0);
  await once(server, 'listening');
  const base = `http://localhost:${server.address().port}`;

  // Lighthouse drives the browser Playwright already downloaded.
  const browser = await chromium.launch({ args: ['--remote-debugging-port=9222'] });
  const results = [];
  try {
    for (const page of pagesToMeasure(built.index)) {
      const run = await lighthouse(base + page.url, {
        port: 9222,
        output: 'json',
        logLevel: 'error',
        onlyCategories: CATEGORIES,
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 390, height: 844, deviceScaleFactor: 2, disabled: false },
        throttling: { rttMs: 150, throughputKbps: 1638, cpuSlowdownMultiplier: 4 }
      });
      const scores = Object.fromEntries(CATEGORIES.map((c) =>
        [c, Math.round((run.lhr.categories[c].score || 0) * 100)]));
      const metrics = {
        lcp: Math.round(run.lhr.audits['largest-contentful-paint'].numericValue),
        cls: Number(run.lhr.audits['cumulative-layout-shift'].numericValue.toFixed(3)),
        tbt: Math.round(run.lhr.audits['total-blocking-time'].numericValue)
      };
      results.push({ ...page, scores, metrics, lhr: run.lhr });
      log(`${page.name.padEnd(8)} ${CATEGORIES.map((c) => `${c[0].toUpperCase()}${scores[c]}`).join(' ')} ` +
        `LCP ${metrics.lcp}ms CLS ${metrics.cls} TBT ${metrics.tbt}ms`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  return results;
}

/** Audits that cost a page its points, so the report says what to fix. */
export function failures(lhr) {
  const out = [];
  for (const category of CATEGORIES) {
    for (const ref of lhr.categories[category].auditRefs) {
      const audit = lhr.audits[ref.id];
      if (!audit || audit.score === null || audit.score >= 0.9 || ref.weight === 0) continue;
      out.push(`${category}: ${audit.title} (${Math.round(audit.score * 100)})`);
    }
  }
  return out;
}

if (process.argv[1]?.endsWith('lighthouse.js')) {
  const results = await runLighthouse({ log: (l) => console.log(l) });
  const lines = ['# Lighthouse', '', '| Page | Performance | Accessibility | Best practices | SEO | LCP | CLS |', '|---|---|---|---|---|---|---|'];
  let worst = 100;
  for (const r of results) {
    lines.push(`| ${r.name} | ${r.scores.performance} | ${r.scores.accessibility} | ${r.scores['best-practices']} | ${r.scores.seo} | ${r.metrics.lcp} ms | ${r.metrics.cls} |`);
    worst = Math.min(worst, ...Object.values(r.scores));
  }
  lines.push('', '## What costs points', '');
  for (const r of results) {
    const f = failures(r.lhr);
    if (f.length) lines.push(`**${r.name}**`, ...f.map((x) => `- ${x}`), '');
  }
  mkdirSync(repoPath('REWAMP'), { recursive: true });
  writeFileSync(repoPath('REWAMP/lighthouse.md'), `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nworst score ${worst}, target ${TARGET}. Report in REWAMP/lighthouse.md`);
  process.exit(worst >= TARGET ? 0 : 1);
}
