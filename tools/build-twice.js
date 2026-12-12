// R3: building twice over the same inputs produces identical bytes. This is what
// lets a deploy be trusted and a regression be detected by hashing.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { build, DIST, listDist } from '../src/build/index.js';
import { report, isMain } from './lib/dist-pages.js';

function snapshot() {
  const out = new Map();
  for (const rel of listDist()) {
    out.set(rel, createHash('sha256').update(readFileSync(path.join(DIST, rel))).digest('hex'));
  }
  return out;
}

export function buildTwice() {
  const problems = [];
  const first = build();
  if (first.errors.length) return { problems: first.errors, checked: 'build failed' };
  const a = snapshot();
  const second = build();
  if (second.errors.length) return { problems: second.errors, checked: 'second build failed' };
  const b = snapshot();

  for (const [rel, hash] of a) {
    if (!b.has(rel)) problems.push(`${rel} disappeared on the second build`);
    else if (b.get(rel) !== hash) problems.push(`${rel} differs between builds`);
  }
  for (const rel of b.keys()) if (!a.has(rel)) problems.push(`${rel} appeared only on the second build`);

  return { problems, checked: `${a.size} files hashed twice` };
}

if (isMain(import.meta.url)) {
  const { problems, checked } = buildTwice();
  process.exit(report('build-twice', problems, { checked }));
}
