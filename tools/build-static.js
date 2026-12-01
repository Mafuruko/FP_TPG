import { mkdir, writeFile } from 'node:fs/promises';
import { readStudioModules } from './studios.js';

const outDir = new URL('../studio/', import.meta.url);
await mkdir(outDir, { recursive: true });
const modules = await readStudioModules();
for (const [key, content] of Object.entries(modules)) {
  const filename = key === 'uiCss' ? 'ui.css' : `${key}.js`;
  await writeFile(new URL(filename, outDir), content, 'utf8');
}
console.log('Static studio modules written to ./studio/');
