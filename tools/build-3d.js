// templates/3d/hero.js -> templates/scene.bundle.js: the live 3D of the home banner
// with the parts of three.js it uses, in one file. The bundle is committed, so
// building and serving the site needs no install (R5); run this again only after
// changing the source. Dev-only, like the rest of tools/.
import { build } from 'esbuild';
import { statSync, readFileSync } from 'node:fs';
import { repoPath } from '../src/build/collect.js';

/** The shaders inside three.js are text, so minifying leaves their indentation in. */
const slimShaders = {
  name: 'slim-shaders',
  setup: (b) => b.onLoad({ filter: /three\.module\.js$/ }, ({ path }) => ({
    contents: readFileSync(path, 'utf8').replace(/(\\n)(?:\\n|\\t)+/g, '$1')
  }))
};

await build({
  entryPoints: [repoPath('templates/3d/hero.js')],
  outfile: repoPath('templates/scene.bundle.js'),
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  plugins: [slimShaders],
  legalComments: 'inline',
  charset: 'utf8'
});
console.log(`scene.bundle.js: ${Math.round(statSync(repoPath('templates/scene.bundle.js')).size / 1024)} KB`);
