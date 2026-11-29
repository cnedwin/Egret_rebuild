// SPDX-License-Identifier: Apache-2.0
import {execFileSync} from 'node:child_process';
import {copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {preparePortableGlbFile} from '../../project/prepare-portable-glb.mjs';

const [source, output, mode] = process.argv.slice(2);
const encounters = mode === '--encounters';
if (!source || !output || (mode !== undefined && !encounters) || process.argv.length > 5)
  throw new Error('Usage: node prepare-portable-duel.mjs <pinned SnowTemple directory> <new game directory> [--encounters]');
const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(output);
try { await lstat(target); throw new Error('Output must be a new directory'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(path.dirname(target), {recursive:true});

function decodeJpeg(input, budget) {
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  const decoded = execFileSync(java, ['-Djava.awt.headless=true',path.join(here,'DecodeTexture.java'),String(budget)],
    {input, maxBuffer:Math.max(8,budget + 8), windowsHide:true});
  return {width:decoded.readUInt32BE(0), height:decoded.readUInt32BE(4), rgba:decoded.subarray(8)};
}

const stage = await mkdtemp(path.join(path.dirname(target), '.egret-portable-duel-'));
try {
  const project = path.join(stage,'game');
  // This existing preparer authenticates the game sources, browser renderer, assets and notices.
  execFileSync(process.execPath,[path.join(here,'prepare.mjs'),path.resolve(source),project,encounters ? '--encounters' : '--duel'],{stdio:'inherit'});
  const manifest = JSON.parse(await readFile(path.join(project,'project.json'),'utf8'));
  const models = [];
  for (const name of encounters ? ['hero-low','blade-low','bow-low','shield-low'] : ['hero-low','blade-low']) {
    const prepared = name + '.egret-model';
    models.push(await preparePortableGlbFile(path.join(project,name + '.glb'),path.join(project,prepared),{decodeJpeg}));
    manifest.assets[manifest.assets.indexOf(name + '.glb')] = prepared;
  }
  manifest.portableEntry = 'game.mjs';
  await copyFile(path.join(here,encounters ? 'portable-encounters.mjs' : 'portable-duel.mjs'),path.join(project,'game.mjs'));
  if (encounters) await copyFile(path.join(here,'yard-save.mjs'),path.join(project,'yard-save.mjs'));
  await copyFile(path.join(here,'portable-hud.mjs'),path.join(project,'portable-hud.mjs'));
  await writeFile(path.join(project,'main.mjs'),[
    "import { installAndroidPortableProject } from '@egret/android-player-portable';",
    "import { openGame } from './game.mjs';",
    "import { WIDTH, HEIGHT } from './actors.mjs';",
    "installAndroidPortableProject({width: WIDTH, height: HEIGHT, openGame});", ''
  ].join('\n'));
  await writeFile(path.join(project,'project.json'),JSON.stringify(manifest,null,2)+'\n');
  await rename(project,target);
  console.log(JSON.stringify({portableEntry:manifest.portableEntry,models}));
} finally {
  await rm(stage,{recursive:true,force:true});
}
