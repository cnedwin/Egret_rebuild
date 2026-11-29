// SPDX-License-Identifier: Apache-2.0
// Execute the packaged game through the same asset and frame boundary used by
// the Stage host. This is a Node VM check, not JSVM, GLES or phone evidence.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

if (process.argv.length !== 3) throw Error('Usage: node check-portable.mjs <prepared HarmonyOS project>');
const raw = path.resolve(process.argv[2],'entry/src/main/resources/rawfile');
const source = await readFile(path.join(raw,'scene.js'),'utf8');
const storage = new Map();
const context = vm.createContext({EgretHarmonySave:{
  read: key => storage.get(key) ?? null,
  write(key,value) { storage.set(key,value); return true; },
  remove(key) { storage.delete(key); return true; }
}});
vm.runInContext(source,context,{timeout:10000});
let clock = 0, files = 0, readBytes = 0;
async function flush() {
  for (const {id,resource} of context.EgretHarmonyReadRequests(8)) {
    assert.match(resource,/^asset-[a-f0-9]{64}(-[0-9]+)?\.data$/);
    const bytes = await readFile(path.join(raw,resource));
    files++;
    readBytes += bytes.length;
    context.EgretHarmonyReadResult(id,Uint8Array.from(bytes).buffer);
  }
  await new Promise(resolve => setImmediate(resolve));
}
while (context.EgretHarmonyStatus.state === 'opening' && clock < 48000) {
  context.EgretHarmonyTick(clock += 16);
  await flush();
}
assert.equal(context.EgretHarmonyStatus.state,'ready',context.EgretHarmonyStatus.message);
assert.deepEqual([context.EgretHarmonyStatus.width, context.EgretHarmonyStatus.height],[960,540]);
const pages = context.EgretHarmonyPages();
const bytes = pages.reduce((total,page) => total + page.data.byteLength,0);
assert.ok(pages.length >= 36 && bytes < 64*1024*1024);
assert.equal(new Set(pages.map(page => page.slot)).size,pages.length);
let tick = 0;
const frames = new Set();
let maxFrameBytes = 0;
function draw() {
  context.EgretHarmonyTick(clock += 16);
  const value = context.EgretHarmonyFrame(tick++,1,-1);
  const packet = Buffer.from(value.packet ?? value);
  const magic = packet.toString('ascii',0,4);
  assert.match(magic,/^EGR[2-6]$/);
  assert.ok(packet.length < 2*1024*1024,'actual frame exceeds the native limit');
  frames.add(magic);
  maxFrameBytes = Math.max(maxFrameBytes,packet.length);
  // Frame identity is transfer bookkeeping, not a visual change.
  packet.writeUInt32LE(0,4);
  return createHash('sha256').update(packet).digest('hex');
}
function touch(type,id,x,y) { assert.ok(context.EgretHarmonyPointer(type,id,x,y)); }
function tap(id,x,y) { touch('down',id,x,y); touch('up',id,x,y); }
const title = draw();
tap(1,480,160); // The actual game menu's Start control.
const playing = draw();
assert.notEqual(playing,title);
touch('down',2,148,474); // Walk right, retaining the original rule inputs.
const moving = [];
for (let i=0;i<150;i++) moving.push(draw());
touch('up',2,148,474);
assert.ok(new Set(moving).size > 20);
tap(3,805,460); // Strike.
for (let i=0;i<30;i++) draw();
tap(4,890,40); // The pause menu remains a real captured stage view.
const paused = draw();
context.EgretHarmonyPause();
assert.equal(context.EgretHarmonyPointer('move',2,148,470),false);
assert.throws(() => context.EgretHarmonyFrame(tick,1,-1),/unavailable/);
context.EgretHarmonyResume();
assert.equal(context.EgretHarmonyPages().length,pages.length);
assert.equal(draw(),paused);
assert.ok(frames.has('EGR4') || frames.has('EGR5') || frames.has('EGR6'),'expect indexed Spine mesh commands');
await context.EgretHarmonyClose();
assert.equal(context.EgretHarmonyStatus.state,'closed',context.EgretHarmonyStatus.message);
console.log(JSON.stringify({host:'bare Node VM',frames:tick,formats:[...frames],maxFrameBytes,
  readParts:files,readBytes,texturePages:pages.length,textureBytes:bytes,
  title,playing,paused,closed:true},null,2));
