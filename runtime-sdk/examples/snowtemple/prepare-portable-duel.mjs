// SPDX-License-Identifier: Apache-2.0
import {execFileSync} from 'node:child_process';
import {copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {decodeJpeg} from './decode-game-texture.mjs';
import {preparePortableGlbFile} from '../../project/prepare-portable-glb.mjs';

const [source, output, mode] = process.argv.slice(2);
const full = mode === '--full';
const encounters = mode === '--encounters' || full;
if (!source || !output || (mode !== undefined && !encounters) || process.argv.length > 5)
  throw new Error('Usage: node prepare-portable-duel.mjs <pinned SnowTemple directory> <new game directory> [--encounters | --full]');
const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(output);
try { await lstat(target); throw new Error('Output must be a new directory'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(path.dirname(target), {recursive:true});

const stage = await mkdtemp(path.join(path.dirname(target), '.egret-portable-duel-'));
try {
  const project = path.join(stage,'game');
  // This existing preparer authenticates the game sources, browser renderer, assets and notices.
  execFileSync(process.execPath,[path.join(here,'prepare.mjs'),path.resolve(source),project,full ? '--full' : encounters ? '--encounters' : '--duel'],{stdio:'inherit'});
  const manifest = JSON.parse(await readFile(path.join(project,'project.json'),'utf8'));
  const models = [];
  const roles = ['hero-low','blade-low'];
  if (encounters) roles.push('bow-low','shield-low');
  if (full) roles.push('lu-low');
  for (const name of roles) {
    const prepared = name + '.egret-model';
    models.push(await preparePortableGlbFile(path.join(project,name + '.glb'),path.join(project,prepared),{decodeJpeg}));
    manifest.assets[manifest.assets.indexOf(name + '.glb')] = prepared;
  }
  manifest.portableEntry = full ? 'full-scene.mjs' : 'game.mjs';
  if (full) {
    const {prepareFullAudio} = await import('./prepare-full-audio.mjs');
    manifest.name = '风雪山神庙';
    manifest.orientation = 'landscape';
    manifest.assets.push(...await prepareFullAudio(path.resolve(source),project));
    for (const file of ['full-scene','full-game','full-game-hud','full-game-save','full-controls',
                        'full-view','full-view-geometry','full-view-foley','full-hud']) {
      await copyFile(path.join(here,file+'.mjs'),path.join(project,file+'.mjs'));
    }
    // This HUD requires the iOS font service. Only advertise its native entry.
    delete manifest.script;
    delete manifest.entry;
    await rm(path.join(project,'main.mjs'));
    await rm(path.join(project,'index.html'));
  } else {
    await copyFile(path.join(here,encounters ? 'portable-encounters.mjs' : 'portable-duel.mjs'),path.join(project,'game.mjs'));
    if (encounters) await copyFile(path.join(here,'yard-save.mjs'),path.join(project,'yard-save.mjs'));
    await copyFile(path.join(here,'portable-hud.mjs'),path.join(project,'portable-hud.mjs'));
    await writeFile(path.join(project,'main.mjs'),[
      "import { installAndroidPortableProject } from '@egret/android-player-portable';",
      "import { openGame } from './" + manifest.portableEntry + "';",
      "import { WIDTH, HEIGHT } from './actors.mjs';",
      "installAndroidPortableProject({width: WIDTH, height: HEIGHT, openGame});", ''
    ].join('\n'));
  }
  await writeFile(path.join(project,'project.json'),JSON.stringify(manifest,null,2)+'\n');
  if (full) execFileSync(process.execPath,[path.join(here,'full-hud-atlas.mjs'),project],{stdio:'inherit'});
  await rename(project,target);
  console.log(JSON.stringify({portableEntry:manifest.portableEntry,models}));
} finally {
  await rm(stage,{recursive:true,force:true});
}
