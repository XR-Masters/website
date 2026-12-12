// Part 20: the deploy path is a file in the repository, not something somebody
// remembers. These tests keep the two in step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { repoPath } from '../src/build/collect.js';

const dockerfile = readFileSync(repoPath('Dockerfile'), 'utf8');
const deployDoc = readFileSync(repoPath('DEPLOY.md'), 'utf8');
const pkg = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));

test('the image installs no development dependency', () => {
  assert.match(dockerfile, /--omit=dev/);
  assert.match(dockerfile, /npm pkg delete devDependencies/);
  assert.ok(!/npm install sharp|npm i sharp/.test(dockerfile));
});

test('the build runs during the image build and again on start (20.2)', () => {
  const builds = dockerfile.match(/node src\/build\/index\.js/g) || [];
  assert.equal(builds.length, 2, 'once in RUN, once in CMD');
  assert.match(dockerfile, /CMD \[/);
});

test('dist and the caches never go into the image', () => {
  const ignore = readFileSync(repoPath('.dockerignore'), 'utf8');
  for (const entry of ['dist', 'node_modules', 'tools/cache']) {
    assert.match(ignore, new RegExp(`^${entry.replace('/', '\/')}$`, 'm'), `${entry} must be ignored`);
  }
});

test('every environment variable the code reads is documented', () => {
  const sources = [
    'src/build/index.js', 'src/server/server.js', 'src/server/persist.js',
    'src/server/auth.js', 'src/server/sessions.js', 'src/build/collect.js',
    'src/server/forms.js', 'src/migrate/crawl.js'
  ];
  const used = new Set();
  for (const rel of sources) {
    const text = readFileSync(repoPath(rel), 'utf8');
    for (const m of text.matchAll(/(?:process\.)?env\.([A-Z][A-Z0-9_]+)/g)) used.add(m[1]);
  }
  for (const name of used) {
    assert.ok(deployDoc.includes(name), `${name} is read by the code but not in DEPLOY.md`);
  }
  assert.ok(used.has('PUBLIC_URL'));
  assert.ok(used.has('ALLOWED_GITHUB_IDS'));
});

test('sharp is a tool, not part of what ships (R5)', () => {
  assert.deepEqual(Object.keys(pkg.dependencies || {}), []);
  assert.ok(Object.keys(pkg.devDependencies).includes('sharp'));
  for (const rel of ['src/build/index.js', 'src/server/server.js', 'src/lib/blocks.js', 'src/build/collect.js']) {
    assert.ok(!readFileSync(repoPath(rel), 'utf8').includes("from 'sharp'"), `${rel} must not import sharp`);
  }
});

test('the runbook says the two things that are easiest to forget', () => {
  assert.match(deployDoc, /commit SHA at the tip of the remote branch/i);
  assert.match(deployDoc, /Update `PUBLIC_URL`/i);
  assert.ok(existsSync(repoPath('HANDOVER.md')));
});

test('every script named in package.json exists', () => {
  for (const [name, command] of Object.entries(pkg.scripts)) {
    const file = /node (?:--\S+ )*([\w./-]+\.js)/.exec(command);
    if (file) assert.ok(existsSync(repoPath(file[1])), `${name} points at ${file[1]}, which is missing`);
  }
});
