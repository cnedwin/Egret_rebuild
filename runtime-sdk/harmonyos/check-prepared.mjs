// SPDX-License-Identifier: Apache-2.0
// Run the real packaged game in a bare JS context, not a DOM. This validates the
// host protocol but does not substitute for JSVM, EGL, ArkTS or physical pixels.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { createScene, PAGE } from '../scene/scene.mjs';
import { encodeProjectFrame } from '../scene/project-frame.mjs';

const { values } = parseArgs({ options: { project: { type: 'string' }, target: { type: 'string' }, atlas: { type: 'boolean' }, world3d: { type: 'boolean' }, skin: { type: 'boolean' }, model: { type: 'boolean' }, duel: { type: 'boolean' }, encounters: { type: 'boolean' }, 'advanced-2d': { type: 'boolean' }, 'advanced-world3d': { type: 'boolean' } } });
if (!values.project || [values.atlas,values.world3d,values.skin,values.model,values.duel,values.encounters,values['advanced-2d'],values['advanced-world3d']].filter(Boolean).length > 1) throw Error('Supply --project <prepared-project-directory> [--atlas | --world3d | --skin | --model | --duel | --encounters | --advanced-2d | --advanced-world3d]');
if (values.target) {
  assert.ok(['harmonyos', 'openharmony-api20'].includes(values.target), 'Unknown package target');
  const projectRequire = createRequire(path.resolve(values.project, 'package.json'));
  const loadConfig = async file => {
    const source = await readFile(path.resolve(values.project, file), 'utf8');
    try { return JSON.parse(source); } catch { return projectRequire('json5').parse(source); }
  };
  const product = (await loadConfig('build-profile.json5')).app.products.find(entry => entry.name === 'default');
  assert.ok(product, 'Missing default product');
  const module = (await loadConfig('entry/src/main/module.json5')).module;
  if (values.target === 'openharmony-api20') {
    assert.deepEqual([product.runtimeOS, product.compileSdkVersion, product.compatibleSdkVersion], ['OpenHarmony', 20, 12]);
    assert.deepEqual(module.deviceTypes, ['default']);
    assert.deepEqual((await loadConfig('package.json')).devDependencies,
      { '@ohos/hvigor': '5.8.9', '@ohos/hvigor-ohos-plugin': '5.8.9', json5: '2.2.3' });
  } else {
    assert.deepEqual([product.runtimeOS, product.compatibleSdkVersion], ['HarmonyOS', '5.0.0(12)']);
    assert.deepEqual(module.deviceTypes, ['phone', 'tablet']);
  }
}
const raw = path.resolve(values.project, 'entry/src/main/resources/rawfile');
const source = await readFile(path.join(raw, 'scene.js'), 'utf8');
function openSession() {
  const context = vm.createContext({});
  vm.runInContext(source, context, { timeout: 10000 });
  return context;
}
const context = openSession();
const files = [];
const streams = new Map();
for (let tick = 0; tick < (values.duel || values.encounters ? 512 : 20) && context.EgretHarmonyStatus.state === 'opening'; tick++) {
  context.EgretHarmonyTick(tick * 16);
  for (const { id, resource } of context.EgretHarmonyReadRequests(8)) {
    assert.match(resource, /^asset-[a-f0-9]{64}(-[0-9]+)?\.data$/);
    const data = await readFile(path.join(raw, resource));
    files.push(data.length);
    if (values.model) {
      if (!streams.has(id)) streams.set(id, []);
      streams.get(id).push({resource, bytes:data.length});
    }
    context.EgretHarmonyReadResult(id, Uint8Array.from(data).buffer);
  }
  await Promise.resolve();
  await new Promise(resolve => setImmediate(resolve));
}
assert.equal(context.EgretHarmonyStatus.state, 'ready', context.EgretHarmonyStatus.message);
const frames = [];
let pageBytes = 0;
let resident, advanced2D;
const hash = value => createHash('sha256').update(Buffer.from(value)).digest('hex');
if (values['advanced-world3d']) {
  assert.match(await readFile(path.resolve(values.project,'entry/src/main/cpp/RuntimeProfile.h'),'utf8'),
    /^#define EGRET_HARMONY_ADVANCED_WORLD3D 1$/m);
  const pages = context.EgretHarmonyPages();
  assert.deepEqual(Array.from(pages,p=>[p.slot,!!p.worldColor,!!p.worldData]),
    [[1,true,false],[2,false,true],[3,false,true]]);
  pageBytes=Array.from(pages).reduce((total,page)=>total+page.data.byteLength,0);
  const submit=(tick,epoch,previous)=>{
    const packet=Buffer.from(context.EgretHarmonyFrame(tick,epoch,previous));
    assert.equal(packet.toString('ascii',0,4),'E3D7');
    assert.ok(packet.length<=2*1024*1024);
    assert.ok(packet.readUInt32LE(16)>>>16);
    const hud=packet.subarray(-packet.readUInt32LE(8));
    assert.equal(hud.toString('ascii',0,4),'EGR6');
    assert.equal(hud[16],0);
    return packet;
  };
  const first=submit(0,1,-1);
  const sizes=Array.from({length:first.readUInt32LE(168)},(_,ordinal)=>{
    const batch=Buffer.from(context.EgretHarmonyWorldGeometryBatch(1,0,ordinal));
    assert.deepEqual([batch.toString('ascii',0,4),batch.readUInt32LE(4),batch.readUInt32LE(8),batch.readUInt32LE(12)],
      ['E3G1',0,ordinal,first.readUInt32LE(168)]);
    assert.ok(batch.length<=2*1024*1024);
    return batch.length;
  });
  assert.ok(sizes.length);
  assert.equal(context.EgretHarmonyPointer('down',1,90,80),true);
  assert.equal(context.EgretHarmonyPointer('up',1,90,80),true);
  const moved=submit(1,1,0);
  assert.equal(moved.readUInt32LE(168),0);
  assert.notDeepEqual(moved.subarray(24,88),first.subarray(24,88));
  const recover=Buffer.from(context.EgretHarmonyRecoverWorldFrame(1,1));
  assert.equal(recover.readUInt32LE(160)&1,1);
  assert.equal(recover.readUInt32LE(168),sizes.length);
  assert.deepEqual(recover.subarray(176),moved.subarray(176));
  context.EgretHarmonyPause();
  context.EgretHarmonyResume();
  assert.deepEqual(submit(1,2,-1),recover);
  frames.push(hash(first),hash(moved),hash(recover));
  resident={frames:3,geometryBatchBytes:sizes,cameraMoveGeometryBytes:0,
    frameBytes:[first.length,moved.length,recover.length]};
} else if (values.encounters) {
  const stage = context.EgretHarmonyPages();
  assert.deepEqual(Array.from(stage, p => p.slot),[1,200,201,202,208,209,210,216,217,218]);
  pageBytes = Array.from(stage).reduce((sum, p) => sum + p.data.byteLength, 0);
  const tap = (x, y) => {
    assert.ok(context.EgretHarmonyPointer('down', 1, x, y));
    assert.ok(context.EgretHarmonyPointer('up', 1, x, y));
  };
  const changes = [], newGeometry = [];
  for (let tick = 0; tick <= 2454; ++tick) {
    if (tick === 1) tap(576, 398);
    if (tick === 1061) {
      tap(192, 398);
      tap(192, 398);
      // Drain the real packaged shield group without advancing the combat clock.
      let quiet = 0;
      for (let slice = 0; slice < 512 && quiet < 4; ++slice) {
        const jobs = context.EgretHarmonyReadRequests(8);
        quiet = jobs.length ? 0 : quiet + 1;
        for (const {id,resource} of jobs) {
          const data = await readFile(path.join(raw, resource));
          files.push(data.length);
          context.EgretHarmonyReadResult(id, Uint8Array.from(data).buffer);
        }
        await new Promise(resolve => setImmediate(resolve));
      }
    }
    if (tick === 2454) tap(384, 26);
    const output = context.EgretHarmonyFrame(tick, 1, tick - 1);
    if (output.pages) changes.push([tick, Array.from(output.pages, p => p.release ? -p.slot : p.slot)]);
    const draw = Buffer.from(output.packet ?? output);
    assert.equal(draw.toString('ascii',0,4),'E3D7');
    assert.ok(draw.length <= 2 * 1024 * 1024);
    const count = draw.readUInt32LE(168);
    if (count) newGeometry.push(tick);
    for (let ordinal=0; ordinal<count; ++ordinal) {
      const batch = Buffer.from(context.EgretHarmonyWorldGeometryBatch(1,tick,ordinal));
      assert.ok(batch.length <= 2 * 1024 * 1024);
      assert.deepEqual([batch.toString('ascii',0,4),batch.readUInt32LE(4),batch.readUInt32LE(8),batch.readUInt32LE(12)],
        ['E3G1',tick,ordinal,count]);
    }
    if ([0,1060,1124,2408,2454].includes(tick)) frames.push(hash(draw));
  }
  assert.deepEqual(changes,[[1061,[224,225,226]],[2454,[-224,-225,-226]]]);
  assert.ok(newGeometry.some(tick => tick >= 1061 && tick <= 1124));
  assert.equal(context.EgretHarmonyPages().length,10);
  resident = {frames:2455,changes,newGeometry};
} else if (values.duel) {
  const pages = context.EgretHarmonyPages();
  assert.deepEqual([...pages].map(p => [p.slot, !!p.worldColor, !!p.worldData]), [
    [1,false,false], [200,true,false], [201,false,true], [202,false,true],
    [204,true,false], [205,false,true], [206,false,true]
  ]);
  pageBytes = [...pages].reduce((sum,p) => sum + p.data.byteLength,0);
  const wireLimit = 2 * 1024 * 1024;
  function submission(tick, packet, epoch) {
    assert.equal(packet.toString('ascii',0,4),'E3D7');
    assert.equal(packet.readUInt32LE(4),tick);
    assert.ok(packet.length <= wireLimit);
    const sizes = [];
    for (let i = 0, count = packet.readUInt32LE(168); i < count; ++i) {
      const batch = Buffer.from(context.EgretHarmonyWorldGeometryBatch(epoch,tick,i));
      assert.equal(batch.toString('ascii',0,4),'E3G1');
      assert.deepEqual([batch.readUInt32LE(4),batch.readUInt32LE(8),batch.readUInt32LE(12)], [tick,i,count]);
      assert.ok(batch.length <= wireLimit);
      sizes.push(batch.length);
    }
    return sizes;
  }
  const uploads = [];
  for (let tick = 0; tick <= 303; ++tick) {
    if (tick === 1) assert.equal(context.EgretHarmonyPointer('down',1,576,398),true);
    const packet = Buffer.from(context.EgretHarmonyFrame(tick,1,tick-1));
    const batches = submission(tick,packet,1);
    if (batches.length) uploads.push({tick,batches});
    if ([0,101,258,303].includes(tick)) frames.push(hash(packet));
  }
  assert.deepEqual(uploads.map(event => [event.tick,event.batches.length]), [[0,2]]);
  assert.ok(uploads[0].batches.reduce((a,b) => a+b,0) > wireLimit);
  const last = Buffer.from(context.EgretHarmonyRecoverWorldFrame(1,303));
  const reloaded = submission(303,last,1);
  assert.equal(last.readUInt32LE(160),3);
  context.EgretHarmonyPause();
  context.EgretHarmonyResume();
  const fresh = Buffer.from(context.EgretHarmonyFrame(303,2,-1));
  assert.deepEqual(fresh,last);
  assert.deepEqual(submission(303,fresh,2),reloaded);
  resident = {frames:304,uploads,recoveryBatchBytes:reloaded};
} else if (values.world3d || values.skin || values.model) {
  if (values.model) {
    const manifest = JSON.parse(await readFile(path.join(raw, 'assets.json'), 'utf8'));
    const {resource, bytes} = manifest['gate.egret-model'];
    assert.equal(bytes, 413028);
    const expected = Array.from({length:Math.ceil(bytes / 65536)}, (_, part) => ({
      resource: resource.slice(0, -5) + '-' + part + '.data',
      bytes: Math.min(65536, bytes - part * 65536)
    }));
    // Cancel after two delivered parts. The reopened stream must have a new ID
    // and request every part from zero before the game can publish its texture.
    assert.deepEqual([...streams.values()], [expected.slice(0, 2), expected]);
  } else {
    assert.deepEqual(files.toSorted((a,b) => a-b), values.skin ? [2468] : [256,908]);
  }
  const pages = context.EgretHarmonyPages();
  assert.equal(pages.length, 1);
  const page = pages[0];
  assert.deepEqual([page.slot, page.width, page.height, page.worldColor], [1,8,8,true]);
  pageBytes = page.data.byteLength;
  const capture = () => {
    const packet = Buffer.from(context.EgretHarmonyFrame(7));
    assert.equal(packet.toString('ascii', 0, 4), values.skin ? 'E3D5' : 'E3D2');
    assert.equal(packet.readUInt32LE(12), values.skin ? 2 : 1);
    assert.equal(packet.readUInt32LE(16), 2); // Front textured mesh and rear panel.
    if (values.model) {
      assert.equal(packet.readUInt32LE(164), 9409);
      assert.equal(packet.readUInt32LE(168), 55296);
    }
    const hud = packet.subarray(-packet.readUInt32LE(8));
    assert.equal(hud.toString('ascii', 0, 4), 'EGR2');
    assert.equal(hud[16], 0);
    return packet;
  };
  const before = capture();
  assert.equal(context.EgretHarmonyPointer('down', 1, 80, 60), true);
  const moved = capture();
  assert.notDeepEqual(moved, before);
  if (values.skin) {
    const drawStart = before.length - before.readUInt32LE(8) - 2 * 128;
    const poseStart = drawStart - before.readUInt32LE(160);
    assert.equal(before.readUInt32LE(poseStart), 2);
    assert.equal(before.readUInt32LE(drawStart + 104), 1);
    assert.equal(before.readUInt32LE(drawStart + 128 + 104), 0);
    const tipY = poseStart + 4 + 64 + 13 * 4; // Translation Y of the second bone.
    assert.equal(before.readFloatLE(tipY), 0);
    assert.equal(moved.readFloatLE(tipY), Math.fround(0.6));
    const neutralized = Buffer.from(moved);
    neutralized.writeFloatLE(0, tipY);
    assert.deepEqual(neutralized, before); // Geometry, material, HUD and all other pose data.
  }
  context.EgretHarmonyPause();
  assert.throws(capture, /unavailable/);
  context.EgretHarmonyResume();
  assert.deepEqual(capture(), moved);
  assert.equal(hash(context.EgretHarmonyPages()[0].data), hash(page.data));
  frames.push(hash(before), hash(moved));
  if (values.skin) {
    const frame = (id, epoch, previous) => Buffer.from(context.EgretHarmonyFrame(id, epoch, previous));
    const tap = (x,y) => {
      assert.equal(context.EgretHarmonyPointer('down', 1, x, y), true);
      assert.equal(context.EgretHarmonyPointer('up', 1, x, y), true);
    };
    const start = frame(100, 3, -1);
    assert.equal(start.toString('ascii',0,4), 'E3D5');
    const packets = [start];
    for (const [id, x, y, definitions] of [[101,145,10,0],[102,80,60,0],[103,145,108,1]]) {
      tap(x,y);
      const delta = frame(id,3,id-1);
      assert.equal(delta.toString('ascii',0,4), 'E3D6');
      assert.equal(delta.readUInt32LE(160),id-1);
      assert.equal(delta.readUInt32LE(12),definitions);
      packets.push(delta);
    }
    const recovery = Buffer.from(context.EgretHarmonyRecoverWorldFrame(3,103));
    context.EgretHarmonyPause();
    context.EgretHarmonyResume();
    assert.deepEqual(frame(103,4,-1),recovery);
    const sizes = packets.map(packet => packet.length);
    assert.deepEqual(sizes,[1416,644,644,952]);
    resident = {packetBytes:sizes, geometryDefinitions:packets.map(p=>p.readUInt32LE(12)), recoveryBytes:recovery.length};
  }
} else if (values['advanced-2d']) {
  const initial = context.EgretHarmonyPages();
  assert.equal(initial.length,1);
  assert.equal(initial[0].slot,1);
  const originalBytes = Buffer.from(initial[0].data);
  const versions = ['EGR3','EGR4','EGR5','EGR6','EGR2'];
  const ticks = [0,1,26,27,28];
  const expectedChanges = [[],[-1,1],[-1],[],[1]];
  const packetBytes = [];
  const changes = [];
  function frame(index, epoch, previous) {
    return context.EgretHarmonyFrame(index,epoch,previous);
  }
  function tap(id) {
    assert.equal(context.EgretHarmonyPointer('down',id,60,40),true);
    assert.equal(context.EgretHarmonyPointer('up',id,60,40),true);
  }
  for (const [i,tick] of ticks.entries()) {
    if (i) tap(i);
    const output = frame(tick,1,tick-1);
    const packet = Buffer.from(output.packet ?? output);
    assert.equal(packet.toString('ascii',0,4),versions[i]);
    assert.equal(packet[16],255);
    assert.ok(packet.length <= 2*1024*1024);
    const operations = Array.from(output.pages ?? [],p=>p.release ? -p.slot : p.slot);
    assert.deepEqual(operations,expectedChanges[i]);
    changes.push(operations);
    packetBytes.push(packet.length);
    frames.push(hash(packet));
    if (i === 1) {
      const animated = Buffer.from(frame(25,1,24));
      assert.notDeepEqual(animated.subarray(8),packet.subarray(8));
      assert.equal(context.EgretHarmonyPointer('down',6,60,40),true);
      context.EgretHarmonyPause();
      assert.throws(()=>frame(25,1,24),/unavailable/);
      context.EgretHarmonyResume();
      assert.equal(context.EgretHarmonyPointer('up',6,60,40),false);
      const restored = context.EgretHarmonyPages();
      assert.equal(restored.length,1);
      assert.notDeepEqual(Buffer.from(restored[0].data),originalBytes);
      assert.deepEqual(Buffer.from(frame(25,2,-1)),animated);
    }
  }
  assert.deepEqual(Buffer.from(context.EgretHarmonyPages()[0].data),originalBytes);
  pageBytes = originalBytes.length;
  advanced2D = {versions,packetBytes,changes};
} else if (values.atlas) {
  const scene = await createScene();
  try {
    const pages = context.EgretHarmonyPages();
    assert.equal(pages.length, 1);
    assert.deepEqual([pages[0].slot, pages[0].width, pages[0].height], [PAGE.id, PAGE.width, PAGE.height]);
    assert.deepEqual(Buffer.from(pages[0].data), Buffer.from(scene.pageBytes()));
    assert.equal(hash(context.EgretHarmonyPages()[0].data), hash(pages[0].data));
    pageBytes = pages[0].data.byteLength;
    for (const tick of [0, 7, 59, 60]) {
      const bytes = Buffer.from(context.EgretHarmonyFrame(tick));
      assert.deepEqual(bytes, Buffer.from(encodeProjectFrame(scene.capture(tick), tick, new Map([[scene.page, PAGE.id]]))));
      frames.push(hash(bytes));
    }
  } finally { await scene.close(); }
} else {
  assert.equal(context.EgretHarmonyPages().length, 0);
  const capture = () => Buffer.from(new Uint8Array(context.EgretHarmonyFrame(7)));
  const before = capture();
  assert.equal(context.EgretHarmonyPointer('down', 1, 20, 30), true);
  assert.equal(context.EgretHarmonyPointer('move', 1, 50, 80), true);
  const moved = capture();
  assert.notDeepEqual(moved, before);
  context.EgretHarmonyPause();
  assert.equal(context.EgretHarmonyPointer('move', 1, 140, 120), false);
  assert.throws(() => context.EgretHarmonyFrame(1), /unavailable/);
  context.EgretHarmonyResume();
  assert.equal(context.EgretHarmonyPointer('move', 1, 140, 120), false);
  // Use the same logical tick to exclude ordinary progression and packet sequence from the input comparison.
  assert.deepEqual(capture(), moved);
  frames.push(hash(before), hash(moved));
  for (const frame of [before, moved]) assert.equal(Buffer.from(frame).subarray(0,4).toString(), 'EGR2');
}
const dimensions = [context.EgretHarmonyStatus.width, context.EgretHarmonyStatus.height];
const closed = await context.EgretHarmonyClose();
if (values.encounters) {
  const {lastRound, state, ownership, retiredEquipment} = closed.encounterReceipt;
  assert.equal(closed.releases,1);
  assert.deepEqual([lastRound.tick,lastRound.encounter.phase,lastRound.encounter.result.tick,lastRound.hero.hp],
    [2453,'defeat',2408,0]);
  assert.deepEqual([state.tick,state.hero.hp,ownership.shieldLoads,ownership.shieldReleases,retiredEquipment],
    [0,120,1,1,3]);
}
if (values.duel) {
  assert.equal(closed.releases,1);
  const { tick, heroHp, bladeHp, phase, events, heroJoints, bladeJoints, released } = closed.duelReceipt;
  assert.deepEqual([tick,heroHp,bladeHp,phase,heroJoints,bladeJoints,released],[303,120,0,'victory',47,19,true]);
  assert.deepEqual([...events].map(hit => [hit.tick,hit.after]),
    [[101,71],[128,56],[162,30],[197,17],[224,2],[258,0]]);
}
await new Promise(resolve => setImmediate(resolve));
assert.equal(context.EgretHarmonyStatus.state, 'closed');
assert.equal(context.EgretHarmonyReadRequests(8).length, 0);
assert.throws(() => context.EgretHarmonyFrame(0), /unavailable/);
if (values.model) {
  // An independent launch closes with the second native read actually outstanding.
  const interrupted = openSession();
  const pull = async () => {
    await new Promise(resolve => setImmediate(resolve));
    const requests = interrupted.EgretHarmonyReadRequests(8);
    assert.equal(requests.length, 1);
    const {id, resource} = requests[0];
    return {id, data:Uint8Array.from(await readFile(path.join(raw,resource))).buffer};
  };
  const first = await pull();
  interrupted.EgretHarmonyReadResult(first.id,first.data);
  const second = await pull();
  assert.equal(first.id,second.id);
  interrupted.EgretHarmonyClose();
  interrupted.EgretHarmonyReadResult(second.id,second.data);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(interrupted.EgretHarmonyStatus.state,'error');
  assert.match(interrupted.EgretHarmonyStatus.message,/AbortError/);
  assert.equal(interrupted.EgretHarmonyReadRequests(8).length,0);
  assert.throws(() => interrupted.EgretHarmonyPages(),/unavailable/);
}
console.log(JSON.stringify({ host: 'Node bare JS context', dimensions, files, pageBytes, frames, resident, advanced2D, closed: true }, null, 2));
