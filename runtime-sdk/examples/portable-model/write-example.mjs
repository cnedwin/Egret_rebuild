// SPDX-License-Identifier: Apache-2.0
import { copyFile, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Publish a self-contained project only after all of its declared files exist. */
export async function writeModelExample(destination, {name,game,asset,bytes,scripts=[]}) {
  if (!destination) throw new Error('Usage: prepare.mjs <new-project-directory>');
  const target = path.resolve(destination), parent = path.dirname(target);
  try { await lstat(target); throw new Error('Output must be a new directory'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(parent,{recursive:true});
  const stage = await mkdtemp(path.join(parent,'.egret-model-'));
  try {
    for (const filename of ['main.mjs','index.html',...scripts])
      await copyFile(new URL('../portable-world3d/'+filename,import.meta.url),path.join(stage,filename));
    await copyFile(game,path.join(stage,'game.mjs'));
    await writeFile(path.join(stage,asset),bytes);
    const manifest = {name,width:160,height:120,entry:'index.html',
      script:'main.mjs',portableEntry:'game.mjs',pages:[],assets:[asset]};
    await writeFile(path.join(stage,'project.json'),JSON.stringify(manifest,null,2)+'\n');
    await rename(stage,target);
  } finally { await rm(stage,{recursive:true,force:true}); }
}
