// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHarmonySession} from './session.mjs';
import {openGame} from './examples/advanced-2d.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

test('Harmony captures EGR3–6 and EGR2, replaces/releases atlas pages and republishes after recovery',async()=>{
  let game;
  const session=createHarmonySession(async host=>game=await openGame(host));
  await session.ready;
  try{
    assert.equal(session.pages()[0].slot,1);
    const versions=['EGR3','EGR4','EGR5','EGR6','EGR2'];
    const operations=[[],[['release',1],['upload',1]],[['release',1]],[],[['upload',1]]];
    function capture(tick,expected){
      const output=session.frame(tick,1,tick-1);
      const packet=Buffer.from(output.packet??output);
      assert.equal(packet.subarray(0,4).toString(),versions[expected]);
      assert.equal(packet[16],255);
      assert.ok(packet.byteLength<=2*1024*1024);
      assert.deepEqual((output.pages??[]).map(page=>[page.release?'release':'upload',page.slot]),operations[expected]);
      const frame=game.capture(tick), bindings=new Map(game.currentPages().map(page=>[page.source,page.slot]));
      assert.deepEqual(packet,Buffer.from(encodeProjectFrame(frame,tick,bindings)));
      return packet;
    }
    function touch(id){
      assert.equal(session.pointer('down',id,60,40),true);
      assert.equal(session.pointer('up',id,60,40),true);
    }
    capture(0,0);
    touch(2);
    const mesh=capture(1,1);
    const moving=Buffer.from(session.frame(25,1,24));
    assert.notDeepEqual(moving.subarray(8),mesh.subarray(8));
    const held=game.currentPages()[0];
    assert.equal(session.pointer('down',3,60,40),true);
    session.pause();
    assert.throws(()=>session.frame(25,1,24),/unavailable/);
    session.resume();
    assert.equal(session.pointer('up',3,60,40),false);
    assert.deepEqual(Buffer.from(session.pages()[0].data),Buffer.from(held.pixels()));
    assert.deepEqual(Buffer.from(session.frame(25,2,-1)),moving);
    touch(4);capture(26,2);
    touch(5);capture(27,3);
    touch(6);capture(28,4);
    assert.deepEqual(Buffer.from(session.pages()[0].data),Buffer.from(game.currentPages()[0].pixels()));
  }finally{await session.close();}
  assert.throws(()=>session.pages(),/unavailable/);
});

test('Harmony still rejects a translucent standalone target',async()=>{
  const session=createHarmonySession(async host=>{
    const game=await openGame(host);
    return {...game,capture:()=>({...game.capture(0),clearAlpha:0,outputAlpha:'premultiplied'})};
  });
  await session.ready;
  try{assert.throws(()=>session.frame(0),/opaque/);}
  finally{await session.close();}
});

test('a phone tells the game how much it keeps of pictures, when it is short of memory and which page was refused',async()=>{
  const MiB=1024*1024,heard=[];
  let memory='unset';
  const open=async host=>{
    memory=host.textureMemory;
    return {width:8,height:8,pages:[],capture(){},close(){},
      memoryPressure:level=>heard.push(level),pageRefused:page=>(heard.push(page.slot),true)};
  };
  const session=createHarmonySession(open,{},undefined,{textureBudget:112*MiB,textureLimit:256*MiB});
  session.memoryPressure('critical');
  await session.ready;
  assert.deepEqual([memory.managed,memory.budget,memory.limit],[true,112*MiB,256*MiB]);
  session.memoryPressure('critical');
  session.memoryPressure('low');
  assert.equal(session.textureRefused(3),false,'the game has no such page');
  assert.deepEqual(heard,['critical','moderate']);
  await session.close();
  session.memoryPressure('critical');
  assert.equal(session.textureRefused(3),false);
  assert.equal(heard.length,2);
  const older=createHarmonySession(open);
  await older.ready;
  assert.equal(memory,undefined);
  await older.close();
});
