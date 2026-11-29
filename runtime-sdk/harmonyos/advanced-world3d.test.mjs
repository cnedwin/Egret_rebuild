// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarmonySession } from './session.mjs';
import { openGame } from './examples/advanced-world3d.mjs';

const packet = value => Buffer.from(value.packet ?? value);
const magic = bytes => bytes.toString('ascii',0,4);
test('portable hosts decline advanced worlds unless the profile is explicitly enabled',async()=>{
  const session=createHarmonySession(openGame);
  try { await assert.rejects(session.ready,/advanced World3D/); }
  finally { await session.close().catch(()=>{}); }
});
test('advanced Harmony worlds retain batched geometry and prepare color/data pages with an effect HUD',async()=>{
  const session=createHarmonySession(openGame,{},undefined,{advancedWorld3D:true});
  try {
    await session.ready;
    assert.deepEqual(session.pages().map(page=>[page.slot,!!page.worldColor,!!page.worldData]),
      [[1,true,false],[2,false,true],[3,false,true]]);
    const first=packet(session.frame(0,5,-1));
    assert.equal(magic(first),'E3D7');
    const count=first.readUInt32LE(168),hudSize=first.readUInt32LE(8);
    assert.ok(count>0&&count<=64);
    assert.equal(first.subarray(-hudSize).toString('ascii',0,4),'EGR6');
    assert.ok(first.readUInt32LE(16)>>>16); // actual extended lighting
    assert.ok(first.length<=2*1024*1024);
    for(let ordinal=0;ordinal<count;ordinal++){
      const batch=Buffer.from(session.worldGeometryBatch(5,0,ordinal));
      assert.equal(magic(batch),'E3G1');assert.ok(batch.length<=2*1024*1024);
    }
    session.pointer('down',1,90,80);session.pointer('up',1,90,80);
    const delta=packet(session.frame(1,5,0));
    assert.equal(magic(delta),'E3D7');
    assert.equal(delta.readUInt32LE(168),0,'camera change reuses all geometry');
    assert.notDeepEqual(delta.subarray(24,88),first.subarray(24,88));
    const replay=Buffer.from(session.recoverWorldFrame(5,1));
    assert.equal(replay.readUInt32LE(160)&1,1);
    assert.equal(replay.readUInt32LE(168),count);
    assert.deepEqual(replay.subarray(176),delta.subarray(176),'recovery preserves current draw, palette, lights and HUD');
    const fresh=packet(session.frame(2,6,-1));
    assert.equal(fresh.readUInt32LE(160)&1,1);
    assert.equal(fresh.readUInt32LE(168),count);
  }finally{await session.close();}
});
