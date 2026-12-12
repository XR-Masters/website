// Shared by every check in tools/: read what the build actually produced.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIST, listDist } from '../../src/build/index.js';

/** True when this module is the script node was asked to run. */
export function isMain(metaUrl) {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(metaUrl);
}

export function distFiles() {
  if (!existsSync(DIST)) throw new Error('dist/ does not exist — run `npm run build` first');
  return listDist();
}

export function htmlPages() {
  return distFiles().filter((f) => f.endsWith('.html')).map((rel) => ({
    rel,
    url: `/${rel.replace(/index\.html$/, '')}`,
    html: readFileSync(path.join(DIST, rel), 'utf8')
  }));
}

export function readDist(rel) {
  return readFileSync(path.join(DIST, rel), 'utf8');
}

export function existsInDist(rel) {
  return existsSync(path.join(DIST, rel.replace(/^\//, '')));
}

export function report(name, problems, { checked } = {}) {
  const count = problems.length;
  if (count === 0) {
    console.log(`${name}: pass${checked ? ` (${checked})` : ''}`);
    return 0;
  }
  console.error(`${name}: ${count} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  return 1;
}
