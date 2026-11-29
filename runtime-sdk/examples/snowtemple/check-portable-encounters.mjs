// SPDX-License-Identifier: Apache-2.0
// Run against the local, authenticated private project. No game art is needed in the SDK repository.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {workspaceModules} from '../../../tools/pack-single-file.mjs';

const [projectArg,bundler]=process.argv.slice(2);
if (!projectArg || !bundler) throw Error('Usage: node check-portable-encounters.mjs <prepared project> <esbuild directory>');
const project=path.resolve(projectArg),root=fileURLToPath(new URL('../../../',import.meta.url));
const modules=workspaceModules(root),esbuild=createRequire(import.meta.url)(path.resolve(bundler));
const bundle=await esbuild.build({entryPoints:[path.join(project,'game.mjs')],write:false,bundle:true,platform:'node',format:'esm',
  plugins:[{name:'native-game-workspace',setup(build) {
    build.onResolve({filter:/^@egret\/native-world3d$/},()=>({path:path.join(root,'runtime-sdk/project/portable-world3d.mjs')}));
    build.onResolve({filter:/^(@egret\/|#)/},({path:name})=>({path:modules.get(name)}));
  }}]});
const temporary=await mkdtemp(path.join(tmpdir(),'egret-yard-check-'));
let openGame;
try {
  const script=path.join(temporary,'game.mjs');
  await writeFile(script,bundle.outputFiles[0].contents);
  ({openGame}=await import(pathToFileURL(script).href));
  const saveCheck = fileURLToPath(new URL('./check-yard-save.mjs', import.meta.url));
  for (const mode of ['write', 'compare', 'abort', 'continue', 'single', 'stand', 'restart', 'fresh', 'qa-route', 'qa-route', 'long-write', 'long-resume', 'tampered', 'damaged', 'future', 'huge']) {
    execFileSync(process.execPath, [saveCheck, mode, script, project, temporary], {stdio:'inherit'});
  }
} finally { await rm(temporary,{recursive:true,force:true}); }
const reads=[];
let blockShield=false,waiting,release,failShield=false;
const assets={
  async readBytes(name,signal) {
    reads.push(name);
    signal?.throwIfAborted();
    return new Uint8Array(await readFile(path.join(project,name)));
  },
  async *readChunks(name,signal) {
    reads.push(name);
    const data=await readFile(path.join(project,name));
    for (let offset=0;offset<data.length;offset+=65536) {
      if (offset===65536 && name==='shield-low.egret-model') {
        if (failShield) { failShield=false; throw Error('fixture interrupted the shield read'); }
        if (blockShield) { waiting=true; await new Promise(resolve=>{release=resolve}); waiting=false; }
      }
      signal?.throwIfAborted();
      yield new Uint8Array(data.subarray(offset,offset+65536));
    }
  }
};
const game=await openGame({assets,surface:{},storage:{},close:async()=>{},setTimeout(fn,ms) {
  const timer=setTimeout(fn,ms); return ()=>clearTimeout(timer);
}});
let frame=0;
function action(x,y) {
  for (const type of ['down','up']) game.input({type,id:1,x,y});
}
function until(check,limit) {
  for(let i=0;i<limit&&!check(game.checkpoint());i++) game.capture(frame++);
  assert(check(game.checkpoint()),JSON.stringify(game.checkpoint()));
}
async function settled(check) {
  for(let i=0;i<1000&&!check();i++) await new Promise(resolve=>setTimeout(resolve,2));
  assert(check());
}
function reachChoice(){action(576,398);until(s=>s.phase==='choice',1100);assert.equal(game.checkpoint().tick,1060);}
const first=game.currentPages();
assert.equal(first.length,10);
assert(!reads.includes('shield-low.egret-model'));
reachChoice();
blockShield=true;action(192,398);
await settled(()=>waiting);
for(let i=0;i<4;i++)game.capture(frame++);
assert.equal(game.checkpoint().tick,1060);
action(384,26);
assert.equal(game.checkpoint().tick,0);
blockShield=false;release();await settled(()=>!waiting);
assert.equal(game.currentPages(),first,'cancel must not publish any second-party content');
reachChoice();
failShield=true;action(192,398);
await settled(()=>Boolean(game.checkpoint().loadError));
assert.equal(game.currentPages(),first);
blockShield=true;action(192,398);action(192,398);
await settled(()=>waiting);game.pause();
blockShield=false;release();
// Wait for the actual model and all three weapon reads, with the host still suspended.
await settled(()=>game.checkpoint().stagedShield);
assert.equal(game.checkpoint().tick,1060);
assert.equal(game.checkpoint().phase,'choice');
assert.equal(game.checkpoint().shieldLoads,0);
assert.equal(game.currentPages(),first);
game.resume();
await settled(()=>!game.checkpoint().loading);
assert.equal(game.checkpoint().tick,1061);
assert.equal(game.currentPages().length,13);
until(s=>s.party===1,70);
assert.equal(game.checkpoint().tick,1124);
until(s=>s.phase==='defeat',1800);
const defeated=game.checkpoint();
assert.equal(defeated.tick,2453);
assert.equal(defeated.heroHp,0);
assert(defeated.retiredActors>0,'completed falls release their private instances');
action(384,26);
assert.equal(game.currentPages().length,10);
assert.deepEqual(game.currentPages(),first,'shared page handles survive restart');
assert.equal(game.checkpoint().retiredEquipment,3);
assert.equal(game.checkpoint().shieldLoads,1);
assert.equal(game.checkpoint().shieldReleases,1);
reachChoice();
blockShield=true;action(192,398);
await settled(()=>waiting);
const closing=game.close();
blockShield=false;release();
const {encounterReceipt:r}=await closing;
assert.equal(r.released,true);
assert.equal(r.lastRound.encounter.result.tick,2408);
assert.deepEqual(r.lastRound.encounter.boons,['parryBreath']);
assert.equal(r.lastRound.encounter.damage.find(e=>e.party===1).tick,1132);
assert.equal(r.lastRound.encounter.arrivals[0].after.roster.filter(f=>f.party===1).length,4);
assert.equal(r.lastRound.encounter.arrivals[0].after.roster.filter(f=>f.party===0&&f.state==='dead').length,3);
console.log(JSON.stringify({passed:true,phase:defeated.phase,tick:defeated.tick,retiredActors:defeated.retiredActors,
  sharedPages:first.length,shieldPages:3,retiredEquipment:r.retiredEquipment,shieldReleases:r.shieldReleases}));
