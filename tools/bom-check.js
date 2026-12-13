// L13: the encoding of a text file is part of its contract. No BOM, no CRLF, in
// any source file we own.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../src/build/collect.js';
import { report, isMain } from './lib/dist-pages.js';

// The cache holds WordPress's own output, CRLF and all; it is not ours to fix.
const SKIP = new Set(['dist', 'node_modules', '.git', 'assets', 'tools/generated', 'tools/cache', '.playwright-mcp', 'graphify-out']);
const TEXT = /\.(js|json|md|css|html|txt|xml|svg|yml|yaml)$/;

function walk(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (SKIP.has(rel) || SKIP.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, rel));
    else if (TEXT.test(name)) out.push(rel);
  }
  return out;
}

export function bomCheck() {
  const problems = [];
  const files = walk(ROOT);
  for (const rel of files) {
    const buf = readFileSync(path.join(ROOT, rel));
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) problems.push(`${rel}: starts with a UTF-8 BOM`);
    if (buf.includes(0)) problems.push(`${rel}: contains a NUL byte`);
    if (rel !== 'package-lock.json' && buf.includes('\r\n')) problems.push(`${rel}: CRLF line endings`);
  }
  return { problems, checked: `${files.length} source files` };
}

if (isMain(import.meta.url)) {
  const { problems, checked } = bomCheck();
  process.exit(report('bom-check', problems, { checked }));
}
