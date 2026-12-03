import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { readStudioModules } from './studios.js';
import { copySoundAssets } from './sound-assets.js';

const root = new URL('../', import.meta.url);
const output = new URL('dist/site/', root);
const studio = new URL('studio/', output);
const music = new URL('assets/music/', root);
const modules = await readStudioModules();
const files = [
  'index.html',
  'game.css',
  ...(await readdir(new URL('src/', root))).filter(name => name.endsWith('.js')).map(name => `src/${name}`),
  ...(await readdir(music)).filter(name => name.endsWith('.mp3')).map(name => `assets/music/${name}`),
];
await Promise.all(['studio/', 'src/', 'assets/music/'].map(dir => mkdir(new URL(dir, output), { recursive: true })));
await Promise.all([
  copySoundAssets(root, output),
  ...files.map(file => copyFile(new URL(file, root), new URL(file, output))),
]);
await Promise.all(Object.entries(modules).map(([key, content]) => {
  const filename = key === 'uiCss' ? 'ui.css' : `${key}.js`;
  return writeFile(new URL(filename, studio), content, 'utf8');
}));
console.log('Static site ready in dist/site/');
