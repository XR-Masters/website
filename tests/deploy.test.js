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

test('Pages builds the site rather than serving a committed dist (R4)', () => {
  const pages = readFileSync(repoPath('.github/workflows/pages.yml'), 'utf8');
  assert.match(pages, /node src\/build\/index\.js/, 'Pages must build');
  assert.match(pages, /path: dist/, 'Pages must publish dist');
  assert.match(pages, /PUBLIC_URL/, 'the build needs to know its own address');
  const ignore = readFileSync(repoPath('.gitignore'), 'utf8');
  assert.match(ignore, /^dist\/$/m);
});

test('the Railway config names the Dockerfile and a health check', () => {
  const railway = JSON.parse(readFileSync(repoPath('railway.json'), 'utf8'));
  assert.equal(railway.build.builder, 'DOCKERFILE');
  assert.equal(railway.build.dockerfilePath, 'Dockerfile');
  assert.match(railway.deploy.startCommand, /src\/build\/index\.js/);
  assert.match(railway.deploy.startCommand, /src\/server\/server\.js/);
  assert.ok(railway.deploy.healthcheckPath);
});

test('no secret is committed, and the runbook says where the real ones live', () => {
  const doc = readFileSync(repoPath('DEPLOY.md'), 'utf8');
  assert.match(doc, /GITHUB_CLIENT_SECRET/);
  assert.match(doc, /never in a file here|Never in a file here/i);
  // The id is public, the secret is not: neither may be hard-coded.
  for (const rel of ['DEPLOY.md', 'railway.json', '.github/workflows/pages.yml', '.github/workflows/ci.yml']) {
    const text = readFileSync(repoPath(rel), 'utf8');
    assert.doesNotMatch(text, /[0-9a-f]{40}/, `${rel} contains something shaped like a secret`);
  }
});

test('the repository keeps LF, whatever machine checks it out (L13)', () => {
  const attrs = readFileSync(repoPath('.gitattributes'), 'utf8');
  assert.match(attrs, /\* text=auto eol=lf/);
  assert.match(attrs, /\*\.webp binary/);
});
