// Every kind of page at the screen widths of the phones, tablets and laptops people
// use (Samsung and iPhone small to large, iPad both ways, laptop): nothing may make
// the page scroll sideways, and below 1025 px the Menu button must open a menu whose
// every link is on the screen. Writes a screenshot of each page and width to
// tools/generated/viewports/ to look at. Dev-only, like the rest of tools/.
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { build } from '../src/build/index.js';
import { createSiteServer } from '../src/server/server.js';
import { repoPath } from '../src/build/collect.js';

export const WIDTHS = [
  ['galaxy-s', 360, 780], ['iphone', 390, 844], ['iphone-max', 430, 932],
  ['ipad', 768, 1024], ['ipad-landscape', 1024, 768], ['laptop', 1280, 800], ['desktop', 1536, 864]
];

function pagesToCheck(index) {
  const first = (type) => index.find((i) => i.type === type)?.url;
  return [
    '/', '/news/', first('news'), '/news/nft-summit-istanbul-2022/', '/projects/', first('projects'),
    '/solutions/', first('solutions'), '/about-us/', '/clients/', '/privacy-policy/', '/contact-us/', '/no-such-page/'
  ].filter(Boolean);
}

/** What is wrong with the page as it stands: [] when nothing is. */
function problems(page, width) {
  return page.evaluate(async (width) => {
    const found = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1) {
      const wide = [...document.querySelectorAll('body *')].find((e) => e.getBoundingClientRect().right > doc.clientWidth + 1);
      found.push(`scrolls sideways by ${doc.scrollWidth - doc.clientWidth}px${wide ? ` (${wide.tagName.toLowerCase()}.${[...wide.classList].join('.')})` : ''}`);
    }
    for (const img of document.querySelectorAll('main img')) {
      const r = img.getBoundingClientRect();
      if (r.width > doc.clientWidth + 1) found.push(`image wider than the screen: ${img.getAttribute('src')}`);
    }
    if (width <= 1024) {
      const burger = document.querySelector('.nav-burger');
      if (!burger || !burger.offsetWidth) found.push('no Menu button');
      else {
        burger.click();
        await new Promise((r) => setTimeout(r, 50));
        const links = [...document.querySelectorAll('.nav-list a')];
        if (!links.length || !links[0].offsetWidth) found.push('Menu does not open');
        for (const a of links) {
          const r = a.getBoundingClientRect();
          if (r.width && (r.left < -1 || r.right > doc.clientWidth + 1)) { found.push(`menu link off the screen: ${a.textContent.trim()}`); break; }
        }
        burger.click();
      }
    }
    return found;
  }, width);
}

export async function checkViewports({ log = () => {}, shots = true } = {}) {
  const built = build({ quiet: true });
  if (built.errors.length) throw new Error(`the build failed: ${built.errors[0]}`);
  const server = createSiteServer();
  server.listen(0);
  await once(server, 'listening');
  const base = `http://localhost:${server.address().port}`;
  const dir = repoPath('tools/generated/viewports');
  if (shots) mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const failures = [];
  try {
    for (const [name, width, height] of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 1024, hasTouch: width < 1024, deviceScaleFactor: 1 });
      const page = await context.newPage();
      for (const url of pagesToCheck(built.index)) {
        await page.goto(base + url, { waitUntil: 'load' });
        const found = await problems(page, width);
        for (const p of found) failures.push(`${name} ${width}px ${url}: ${p}`);
        if (shots) await page.screenshot({ path: `${dir}/${name}${url.replace(/\//g, '_') || '_'}.png` });
        log(`${found.length ? 'FAIL' : 'ok  '} ${name} ${width}px ${url}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return failures;
}

if (process.argv[1]?.endsWith('viewport-check.js')) {
  const failures = await checkViewports({ log: console.log });
  console.log(failures.length ? `\n${failures.length} problem(s):\n${failures.join('\n')}` : '\nviewport-check: pass (every page fits every width, the menu opens on the screen)');
  process.exit(failures.length ? 1 : 0);
}
