// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { parseArgs } from 'node:util';

// Run only the three locally prepared, trusted Portable Touch Square bundles.
// A bare Node VM compares their wire protocol; it does not emulate a vendor GPU.
const {values}=parseArgs({options:Object.fromEntries(
  ['android-game','ios-dir','harmony-scene','game-source'].map(key=>[key,{type:'string'}]))});
for(const key of ['android-game','ios-dir','harmony-scene','game-source']) {
  if(!values[key]) throw Error('Missing --'+key);
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const bridge=()=>({
  now:()=>0,schedule(){},cancel(){},failure(message){throw Error(message);},
  page(){throw Error('Solid-only game published a page');},
  releasePage(){throw Error('Solid-only game released a page');}
});
async function run(context,file) { vm.runInContext(await readFile(file,'utf8'),context); }
const android=vm.createContext({EgretNativePlayer:bridge()});
await run(android,new URL('../android/player/v8/project-bootstrap.js',import.meta.url));
await run(android,values['android-game']);
const a=android.EgretPlayerProject;
await a.start();
const ready=Promise.withResolvers();
const apple={...bridge(),ready(width,height){ready.resolve([width,height]);},fail:ready.reject,
  upload(){throw Error('Solid-only game published an Apple page');}};
const ios=vm.createContext({EgretApple:apple,EgretNativePlayer:apple});
for(const file of ['bootstrap.js','scene.js']) await run(ios,path.join(values['ios-dir'],file));
assert.deepEqual(await ready.promise,[160,120]);
const i=ios.EgretIosScene;
assert.equal(i.publish(),true);
const h=vm.createContext({});
await run(h,values['harmony-scene']);
for(let n=0;n<100&&h.EgretHarmonyStatus?.state==='opening';n++) await Promise.resolve();
assert.equal(h.EgretHarmonyStatus.state,'ready');
assert.equal(h.EgretHarmonyStatus.width,160);
assert.equal(h.EgretHarmonyStatus.height,120);
let packet;
for(let tick=0;tick<=7;tick++) packet=Buffer.from(a.frame(tick*17));
const first=[packet,Buffer.from(i.frame(7)),Buffer.from(h.EgretHarmonyFrame(7))];
assert(first.every(bytes=>bytes.equals(first[0])));
for(const type of ['down','up']) {
  assert.equal(a.input({type,id:0,x:120,y:85}),true);
  assert.equal(i.touch(type,1,120,85,160,120),true);
  assert.equal(h.EgretHarmonyPointer(type,1,120,85),true);
}
const touched=[Buffer.from(a.frame(136)),Buffer.from(i.frame(8)),Buffer.from(h.EgretHarmonyFrame(8))];
assert(touched.every(bytes=>bytes.equals(touched[0])));
assert(!touched[0].equals(first[0]));
a.pause();i.pause();h.EgretHarmonyPause();
assert.equal(a.input({type:'move',id:0,x:10,y:10}),false);
assert.equal(i.touch('move',1,10,10,160,120),false);
assert.equal(h.EgretHarmonyPointer('move',1,10,10),false);
a.resume();i.resume();h.EgretHarmonyResume();
await a.close();await i.close();h.EgretHarmonyClose();
for(let n=0;n<100&&h.EgretHarmonyStatus.state!=='closed';n++) await Promise.resolve();
assert.equal(h.EgretHarmonyStatus.state,'closed');
console.log(JSON.stringify({
  scope:'three separate local bundles in bare Node; not vendor JS VM or device acceptance',
  gameSha256:digest(await readFile(values['game-source'])),initialTick:7,initialPacketBytes:first[0].length,
  initialSha256:digest(first[0]),postTouchTick:8,postTouchSha256:digest(touched[0]),
  allThreeBytesEqual:true,postTouchChanged:true,pauseRejectedOldContact:true,closed:true
},null,2));
