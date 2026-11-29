// SPDX-License-Identifier: Apache-2.0
// An external prepared project need not install its own copy of the SDK.
// Bundle its actual modules against the workspace's built, public kit entry.
import {mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {readFullSourceLock} from './full-source-lock.mjs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

import {fingerprintFile} from '../../../tools/lib/file-identity.mjs';

// The original test player imports its own rule modules. Authenticate that
// closure even when this standalone check runs without a diagnostic project.
export async function loadCheckedBot(source,project) {
  const owner=await realpath(source);
  const sourceLock=project&&path.join(project,'source-lock.json');
  if (sourceLock&&existsSync(sourceLock)) fingerprintFile(await realpath(project),'source-lock.json');
  const {pins}=await readFullSourceLock(sourceLock&&existsSync(sourceLock)?sourceLock:undefined);
  const inputs=[...Object.entries(pins.playtest),...Object.entries(pins.files).filter(([name])=>name.startsWith('src/rules/'))];
  for (const [name,expected] of inputs) {
    if (fingerprintFile(owner,name).sha256!==expected) throw Error('Pinned SnowTemple verification input differs: '+name);
  }
  return import(pathToFileURL(path.join(owner,'test/bot.mjs')));
}

export async function loadCheckedGame(project,bundler) {
  if (!bundler) throw Error('Supply the pinned esbuild module directory as the third argument');
  const esbuild=createRequire(import.meta.url)(path.resolve(bundler));
  if (esbuild.version!=='0.28.2') throw Error('Expected esbuild 0.28.2');
  const sources=[
    "export {createFullGame} from './full-game.mjs';",
    "export {runKey,packRun,unpackRun,createRun} from './full-game-save.mjs';",
    "export {fullHud} from './full-game-hud.mjs';",
    "export {createFullControls,movePad,aimPad,combatButtons} from './full-controls.mjs';",
    "export {step} from './original/rules/game.mjs';"
  ];
  const modules=new Map(['@egret/engine/kit','@egret/runtime/input']
    .map(name=>[name,fileURLToPath(import.meta.resolve(name))]));
  const bundle=await esbuild.build({stdin:{contents:sources.join('\n'),resolveDir:path.resolve(project)},
    write:false,bundle:true,platform:'node',format:'esm',plugins:[{name:'public-game-kit',setup(builder){
      builder.onResolve({filter:/^@egret\//},({path:name})=>modules.has(name)?{path:modules.get(name)}:undefined);
    }}]});
  const temp=await mkdtemp(path.join(tmpdir(),'egret-full-game-check-'));
  try {
    const file=path.join(temp,'game.mjs');
    await writeFile(file,bundle.outputFiles[0].contents);
    return await import(pathToFileURL(file));
  } finally {await rm(temp,{recursive:true,force:true});}
}
