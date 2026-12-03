import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readStudioModules } from './studios.js';
import { copySoundAssets } from './sound-assets.js';

const root = new URL('../', import.meta.url);
const output = new URL('dist/gameedukasi/', root);
const [html, css, studios] = await Promise.all([
  readFile(new URL('index.html', root), 'utf8'),
  readFile(new URL('game.css', root), 'utf8'),
  readStudioModules(),
]);

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('src/main.js', root))],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  minify: true,
  write: false,
  plugins: [{
    name: 'island-art-studios',
    setup(builder) {
      builder.onResolve({ filter: /^\.\.\/studio\/[a-z]+\.js$/ }, ({ path }) => ({
        path: path.slice('../studio/'.length, -'.js'.length),
        namespace: 'studio',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'studio' }, ({ path }) =>
        Object.hasOwn(studios, path) ? { contents: studios[path], loader: 'js' } : null);
    },
  }],
});

function embed(page, original, replacement) {
  if (!page.includes(original)) throw new Error(`Missing deployment entry in index.html: ${original}`);
  return page.replace(original, () => replacement);
}

let page = embed(html, '<link rel="stylesheet" href="./studio/ui.css">', `<style>\n${studios.uiCss}\n</style>`);
page = embed(page, '<link rel="stylesheet" href="./game.css">', `<style>\n${css}\n</style>`);
page = embed(page, '<script type="module" src="./src/main.js"></script>', '');
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
page = embed(page, '</body>', `<script>\n${script}</script>\n</body>`);

const music = 'assets/music/';
await mkdir(new URL(music, output), { recursive: true });
const tracks = (await readdir(new URL(music, root))).filter(name => name.endsWith('.mp3'));
await Promise.all([
  writeFile(new URL('index.html', output), page, 'utf8'),
  copySoundAssets(root, output),
  ...tracks.map(name => copyFile(new URL(music + name, root), new URL(music + name, output))),
]);
console.log('Bundled website ready in dist/gameedukasi/');
