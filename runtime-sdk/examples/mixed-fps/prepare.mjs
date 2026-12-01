// SPDX-License-Identifier: Apache-2.0
// Reuse FPS's authored rigid model and model placement; the transparent sign is
// a deterministic, original test texture using the game's Standard material settings.
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preparePortableGlbFile } from '../../project/prepare-portable-glb.mjs';
import { decodeJpeg } from '../snowtemple/decode-game-texture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pins = JSON.parse(await readFile(new URL('./source.json', import.meta.url), 'utf8'));
const [input,out,profile,...extra]=process.argv.slice(2);
const performance=profile==='--performance',maps=profile==='--maps'||performance,shadow=profile==='--shadow'||maps,lighting=profile==='--lighting'||shadow,composable=profile==='--composable'||lighting;
if(!input||!out||extra.length||(profile!==undefined&&!composable)) throw Error('Usage: node prepare.mjs <pinned FPS directory> <new project> [--composable|--lighting|--shadow|--maps|--performance]');
const source = path.resolve(input), destination = path.resolve(out);
try { await lstat(destination); throw Error('Use a new output directory'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }

async function checked(name) {
  const bytes = await readFile(path.join(source, name));
  const pin = pins.files[name];
  if (!pin || bytes.length !== pin.size || createHash('sha256').update(bytes).digest('hex') !== pin.sha256)
    throw Error('FPS original source mismatch: ' + name);
  return bytes;
}
function slice(text, start, end) {
  const a = text.indexOf(start), b = end === undefined ? text.length : text.indexOf(end, a + 1);
  if (a < 0 || b <= a) throw Error('Missing FPS source marker: ' + start);
  return text.slice(a, b);
}

await mkdir(path.dirname(destination), { recursive: true });
const stage = await mkdtemp(path.join(path.dirname(destination), '.fps-mixed-'));
try {
  const original = (await checked('src/asset-models.mjs')).toString('utf8');
  // Native packaging owns prepared assets. Preserve the pure authored model
  // description/placement functions while excluding the browser fetch loader.
  const placement = slice(original, 'import {', "import { addModelShadow }") +
    'function addModelShadow(mesh, shadow) { if (shadow) throw Error("This mixed-material fixture does not enable shadow proxies"); mesh.castShadow=false; }\n' +
    slice(original, 'const ZERO', '/** Production waits') + slice(original, 'const FIT_AXIS');
  await writeFile(path.join(stage, 'asset-models.mjs'), placement);
  // Authenticate the complete original scenery module, including the Standard
  // blend setting for the authored stencil/mark, not an unrelated source file.
  const scenery = (await checked('src/scenery.mjs')).toString('utf8');
  if (!scenery.includes("map: texture, alphaMode: 'blend', depthWrite: false, roughness: 0.9"))
    throw Error('Original FPS material reference missing');
  const index = JSON.parse((await checked('assets/models/index.json')).toString('utf8'));
  if (index.barrel.file !== 'barrel.glb') throw Error('FPS barrel role changed');
  const glb = path.join(stage, 'barrel.glb');
  await writeFile(glb, await checked('assets/models/barrel.glb'));
  await preparePortableGlbFile(glb, path.join(stage, 'barrel.egret-model'), { decodeJpeg });
  await rm(glb);
  for (const name of ['game.mjs','main.mjs',...(composable?['composable.mjs','composable-main.mjs']:[]),...(lighting?['composable-lighting.mjs','composable-lighting-main.mjs']:[]),...(shadow?['composable-shadow.mjs','composable-shadow-main.mjs']:[]),...(maps?['composable-maps.mjs','composable-maps-main.mjs']:[]),...(performance?['performance.mjs','performance-main.mjs']:[])]) await copyFile(path.join(here, name), path.join(stage, name));
  await mkdir(path.join(stage, 'notices'));
  const notices = [
    ['assets/models/README.md', 'models.md'],
    ['assets/models/scene-art-provenance.json', 'scene-art-provenance.json'],
    ['README.md', 'fps.md'],
    ['vendor/LICENSE', 'engine.LICENSE']
  ];
  for (const [name, target] of notices) await writeFile(path.join(stage, 'notices', target), await checked(name));
  await writeFile(path.join(stage, 'notices/game-source.txt'),
    'FPS demo: ' + pins.repository + '@' + pins.commit + '\n' +
    'Original barrel art and pure placement functions; original Standard blend setting, new deterministic sign comparison texture. Game and artwork retain their original ownership.\n');
  const assets = ['barrel.egret-model', ...notices.map(([, target]) => 'notices/' + target), 'notices/game-source.txt'];
  await writeFile(path.join(stage, 'index.html'), '<!doctype html><meta charset="utf-8"><title>FPS mixed materials</title><script src="./game.js"></script>\n');
  await writeFile(path.join(stage, 'project.json'), JSON.stringify({
    name: performance?'RSDK FPS fixed-quality continuous route QA':maps?'FPS composable map comparison':shadow?'FPS composable shadow comparison':lighting?'FPS composable lighting comparison':composable?'FPS composable materials comparison':'FPS mixed materials comparison', width: 960, height: 540,
    script: performance?'performance-main.mjs':maps?'composable-maps-main.mjs':shadow?'composable-shadow-main.mjs':lighting?'composable-lighting-main.mjs':composable?'composable-main.mjs':'main.mjs', entry: 'index.html', portableEntry: performance?'performance.mjs':maps?'composable-maps.mjs':shadow?'composable-shadow.mjs':lighting?'composable-lighting.mjs':composable?'composable.mjs':'game.mjs', orientation: 'landscape',
    pages: [], assets, nativeCapabilities: { required: ['assets', 'ui', 'input.touch', 'world3d',
      'world3d.instancing', composable?'world3d.composable':'world3d.mixedMaterials',...(lighting?['world3d.composableLighting']:[]),...(shadow?['world3d.composableShadows']:[]),...(maps&&!performance?['world3d.composablePbrMaps']:[]),'world3d.residentGeometry', 'world3d.streamGeometry',...(performance?['world3d.composablePbrMaps']:[])] }
  }, null, 2) + '\n');
  await rename(stage, destination);
} finally { await rm(stage, { recursive: true, force: true }); }
