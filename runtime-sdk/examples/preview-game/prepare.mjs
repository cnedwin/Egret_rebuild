// SPDX-License-Identifier: Apache-2.0
import { copyFile, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makePennantGlb } from '../portable-skin/source.mjs';
import { preparePortableGlb } from '../../project/prepare-portable-glb.mjs';

if (process.argv.length !== 3) throw Error('Usage: node prepare.mjs <new-game-directory>');
const target = path.resolve(process.argv[2]);
try {
  await lstat(target);
  throw Error('Use a new game directory');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const parent = path.dirname(target);
await mkdir(parent, { recursive: true });
const stage = await mkdtemp(path.join(parent, '.egret-preview-'));
try {
  for (const name of ['project.json', 'index.html', 'main.mjs', 'game.mjs', 'lettering.mjs']) {
    await copyFile(new URL(name, import.meta.url), path.join(stage, name));
  }
  // Generate the original sample model locally with the same asset path used by both hosts.
  await writeFile(path.join(stage, 'pennant.egret-model'), preparePortableGlb(makePennantGlb()));
  await rename(stage, target);
} finally {
  await rm(stage, { recursive: true, force: true });
}
