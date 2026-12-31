// The non-negotiable rules of Part 3, asserted so that "enforced" means a test
// fails and not that someone remembers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, repoPath } from '../src/build/collect.js';
import { bomCheck } from '../tools/bom-check.js';

const APPROVED_RUNTIME_DEPS = ['marked']; // R5: nothing else without Ege's written approval

function sourceFiles(dir = ROOT, prefix = '') {
  const skip = new Set(['dist', 'node_modules', '.git', 'assets', 'public']);
  const out = [];
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full, rel));
    else if (/\.(js|css)$/.test(name)) out.push(rel);
  }
  return out;
}

/** What ships. Tests are allowed to name a domain and to quote hostile input. */
function shippedFiles() {
  // The migration is the one place that must name the old site: that is where it
  // reads from, and LEGACY_ORIGIN can still override it.
  return sourceFiles().filter((rel) => !rel.startsWith('tests/') && !rel.startsWith('src/migrate/'));
}

/** A rule about what the code calls should not trip over what a comment says. */
function withoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

test('R4: dist is never committed', () => {
  const ignore = readFileSync(repoPath('.gitignore'), 'utf8');
  assert.match(ignore, /^dist\/$/m);
});

test('R5: the runtime dependency list is the approved one', () => {
  const pkg = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
  for (const name of Object.keys(pkg.dependencies || {})) {
    assert.ok(APPROVED_RUNTIME_DEPS.includes(name), `unapproved runtime dependency: ${name}`);
  }
});

test('R8: no key-shaped string in the sources', () => {
  const patterns = [
    /gh[pousr]_[A-Za-z0-9]{16,}/,
    /github_pat_[A-Za-z0-9_]{20,}/,
    /AKIA[0-9A-Z]{16}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/
  ];
  for (const rel of [...sourceFiles(), 'package.json']) {
    const text = readFileSync(path.join(ROOT, rel), 'utf8');
    for (const re of patterns) assert.doesNotMatch(text, re, `${rel} looks like it carries a secret`);
  }
});

test('R15: the shipped code never calls alert, confirm or prompt', () => {
  for (const rel of shippedFiles()) {
    const text = withoutComments(readFileSync(path.join(ROOT, rel), 'utf8'));
    assert.doesNotMatch(text, /(^|[^.\w])(window\.)?(alert|confirm|prompt)\s*\(/, `${rel} uses a browser popup`);
  }
});

test('L13: every source file is UTF-8 without a BOM, LF, no NUL bytes', () => {
  assert.deepEqual(bomCheck().problems, []);
});

test('R12: colour and spacing values exist in one file only', () => {
  const hex = /#[0-9a-fA-F]{6}\b/g;
  const offenders = [];
  for (const rel of shippedFiles()) {
    if (rel === 'templates/tokens.css') continue; // the one place values live
    if (rel.startsWith('tools/make-placeholders')) continue; // generates images, not styles
    if (rel === 'templates/scene.bundle.js') continue; // three.js itself; its source, templates/3d, is checked
    const found = (readFileSync(path.join(ROOT, rel), 'utf8').match(hex) || []);
    if (found.length) offenders.push(`${rel}: ${[...new Set(found)].join(', ')}`);
  }
  assert.deepEqual(offenders, []);
});

test('R14: no shipped source hard-codes the production domain', () => {
  for (const rel of shippedFiles()) {
    const text = withoutComments(readFileSync(path.join(ROOT, rel), 'utf8'));
    assert.doesNotMatch(text, /https?:\/\/(www\.)?xr-masters\.com/,
      `${rel} hard-codes the production domain; it belongs in PUBLIC_URL (L7)`);
  }
});

test('src/lib stays pure: no file system, no network, no process.env', () => {
  const libDir = repoPath('src/lib');
  for (const name of readdirSync(libDir)) {
    const text = readFileSync(path.join(libDir, name), 'utf8');
    for (const forbidden of ['node:fs', 'node:http', 'node:https', 'process.env', 'fetch(']) {
      assert.ok(!text.includes(forbidden), `src/lib/${name} reaches for ${forbidden}`);
    }
  }
});

test('the master prompt and the handover note are in the repository', () => {
  assert.ok(existsSync(repoPath('XR-MASTERS-MASTER-PROMPT.md')));
  assert.ok(existsSync(repoPath('HANDOVER.md')));
});
