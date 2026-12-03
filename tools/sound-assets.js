import { copyFile, mkdir, readdir } from 'node:fs/promises';

const folders = ['ambience', 'auron', 'jobs', 'movement', 'ui', 'village', 'wildlife'];

export const soundAssetPath = new RegExp(`^assets/soundeffects/(${folders.join('|')})/(?!preview_)[a-z0-9_-]+\\.wav$`);

export async function copySoundAssets(root, output) {
  await Promise.all(folders.map(async folder => {
    const directory = `assets/soundeffects/${folder}/`;
    const source = new URL(directory, root);
    const target = new URL(directory, output);
    const files = await readdir(source, { withFileTypes: true });
    await mkdir(target, { recursive: true });
    await Promise.all(files.filter(file => file.isFile() && soundAssetPath.test(directory + file.name))
      .map(file => copyFile(new URL(file.name, source), new URL(file.name, target))));
  }));
}
