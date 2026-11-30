// SPDX-License-Identifier: Apache-2.0
// Prepare a bounded instanced scene from Rally's pinned original model and
// placement implementation. This is a comparison scene, not a full racing port.
import {createHash} from 'node:crypto';
import {copyFile,lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {preparePortableGlbFile} from '../../project/prepare-portable-glb.mjs';
import {decodeJpeg} from '../snowtemple/decode-game-texture.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),pins=JSON.parse(await readFile(new URL('../rally/source.json',import.meta.url),'utf8'));
const [input,out]=process.argv.slice(2);
if(!input||!out||process.argv.length!==4)throw Error('Usage: node prepare.mjs <pinned Rally directory> <new project>');
const source=path.resolve(input),destination=path.resolve(out);
try{await lstat(destination);throw Error('Use a new output directory');}catch(error){if(error.code!=='ENOENT')throw error;}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function checked(name){
  const bytes=await readFile(path.join(source,name));
  if(hash(bytes)!==pins.files[name])throw Error('Rally original source mismatch: '+name);
  return bytes;
}
function before(text,marker){const i=text.indexOf(marker);if(i<0)throw Error('Missing original source marker: '+marker);return text.slice(0,i);}
function between(text,start,end){const i=text.indexOf(start);if(i<0)throw Error('Missing original source marker: '+start);return before(text.slice(i),end);}
await mkdir(path.dirname(destination),{recursive:true});
const stage=await mkdtemp(path.join(path.dirname(destination),'.rally-instanced-'));
try {
  const original=(await checked('src/track-models.mjs')).toString('utf8');
  // Retain the original static model and batch placement functions; omit only
  // the browser URL loader, which is not a native host service.
  const fit=before(original,'const DIRECTORY')+
    between(original,'const ORIGIN','/** An empty or partially')+original.slice(original.indexOf('function fit(bounds'));
  if(!fit.includes('export function createTrackModelBatch'))throw Error('Original instancing adapter missing');
  await writeFile(path.join(stage,'track-models.mjs'),fit);
  const model='panda-kart.glb';
  await writeFile(path.join(stage,model),await checked('assets/track-models/'+model));
  await preparePortableGlbFile(path.join(stage,model),path.join(stage,'panda-kart.egret-model'),{decodeJpeg});
  // Native source exports only the prepared immutable model; the input GLB is not duplicated in the installed package.
  await rm(path.join(stage,model));
  for(const file of ['game.mjs','main.mjs'])await copyFile(path.join(here,file),path.join(stage,file));
  await mkdir(path.join(stage,'notices'));
  for(const [name,file] of [['assets/track-models/README.md','models.md'],['README.md','rally.md'],['vendor/LICENSE','engine.LICENSE']])
    await writeFile(path.join(stage,'notices',file),await checked(name));
  const assets=['panda-kart.egret-model','notices/models.md','notices/rally.md','notices/engine.LICENSE','notices/game-source.txt'];
  await writeFile(path.join(stage,'notices/game-source.txt'),
    'Jinxiu Rally: '+pins.repository+'@'+pins.commit+'\nOriginal model and static placement functions; bounded instanced/plain scene comparison. Game and artwork retain their original ownership.\n');
  await writeFile(path.join(stage,'index.html'),'<!doctype html><meta charset="utf-8"><title>Rally instances</title><script src="./game.js"></script>\n');
  await writeFile(path.join(stage,'project.json'),JSON.stringify({name:'Rally instance comparison',width:960,height:540,
    script:'main.mjs',entry:'index.html',portableEntry:'game.mjs',orientation:'landscape',pages:[],assets,
    nativeCapabilities:{required:['assets','ui','input.touch','world3d','world3d.instancing','world3d.residentGeometry','world3d.streamGeometry']}},null,2)+'\n');
  await rename(stage,destination);
} finally { await rm(stage,{recursive:true,force:true}); }
