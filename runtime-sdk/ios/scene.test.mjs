// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {PAGE, createScene} from '../scene/scene.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';
import {openGame} from './fixture-game.mjs';
import {createIosScene} from './scene.mjs';
import {openGame as openMovingSquare} from './examples/moving-square.mjs';

test('JSC entry emits the same captured EGR2 frames and republishes the same page after renderer loss', async () => {
  const uploads = [];
  const published = createIosScene({now:() => 0, upload(id, width, height, buffer) {
    uploads.push({id, width, height, bytes:Buffer.from(buffer)});
    return true;
  }},openGame);
  const reference = await createScene();
  try {
    await Promise.all([published.start(), published.start()]);
    const pages = new Map([[reference.page,PAGE.id]]);
    for (const index of [0,7,59,60]) {
      const packet = new Uint8Array(published.frame(index));
      assert.equal(Buffer.from(packet.subarray(0,4)).toString(),'EGR2');
      assert.deepEqual(packet,encodeProjectFrame(reference.capture(index),index,pages));
    }
    assert.equal(published.publish(),true);
    assert.equal(published.publish(),true);
    assert.deepEqual(uploads[0],{id:1,width:32,height:8,bytes:Buffer.from(reference.pageBytes())});
    assert.deepEqual(uploads[1],uploads[0]);
  } finally {
    assert.deepEqual(await Promise.all([published.close(),published.close()]),[{releases:1},{releases:1}]);
    await reference.close();
  }
  assert.throws(() => published.frame(0),/unavailable/);
  await assert.rejects(published.start(),/closed/);
});

test('close during opening waits for the real atlas owner and retires it once', async () => {
  const game = createIosScene({now:() => 0, upload() { throw Error('Late upload'); }},openGame);
  const opening = game.start();
  const closing = game.close();
  assert.throws(() => game.publish(),/unavailable/);
  await opening;
  assert.deepEqual(await closing,{releases:1});
  assert.deepEqual(await game.close(),{releases:1});
  assert.throws(() => game.frame(0),/unavailable/);
});

test('invalid customer entries close their owner before exposing pages or frames',async () => {
  let closed = 0;
  const page = {slot:1,width:1,height:1,source:{},pixels:()=>new Uint8Array(4)};
  const game = createIosScene({upload() { throw Error('Unexpected GPU write'); }},async () => ({
    width:80,height:60,pages:[page,{...page,source:{}}],capture() {},close() { closed++; }
  }));
  await assert.rejects(game.start(),/Invalid iOS atlas page/);
  assert.equal(closed,1);
  assert.throws(()=>game.publish(),/unavailable/);
  await assert.rejects(game.close(),/Invalid iOS atlas page/);
  assert.equal(closed,1);
});

test('iOS routes independent contacts in logical stage coordinates and cancels their lifetimes', async () => {
  const events = [], lifecycle = [];
  const game = createIosScene({upload() { throw Error('Unexpected upload'); }}, async () => ({
    width:160,height:120,pages:[],capture() { throw Error('Unexpected capture'); },
    input(event) { events.push(event); },
    pause() { lifecycle.push('pause'); },
    resume() { lifecycle.push('resume'); },
    close() { lifecycle.push('close'); }
  }));
  assert.equal(game.touch('down',1,50,25,200,100),false);
  await game.start();
  assert.equal(game.touch('down',1,50,25,200,100),true);
  assert.equal(game.touch('down',1,50,25,200,100),false);
  assert.equal(game.touch('down',2,150,50,200,100),true);
  assert.equal(game.touch('move',1,-25,75,200,100),true);
  assert.equal(game.touch('up',2,150,50,200,100),true);
  game.pause();
  game.pause();
  assert.equal(game.touch('up',1,10,10,200,100),false);
  assert.equal(game.touch('down',3,100,50,200,100),false);
  game.resume();
  game.resume();
  assert.equal(game.touch('move',1,10,10,200,100),false);
  assert.equal(game.touch('down',3,100,50,200,100),true);
  game.cancelTouches();
  assert.equal(game.touch('up',3,100,50,200,100),false);
  assert.equal(game.touch('down',4,50,50,200,100),true);
  await game.close();
  assert.equal(game.touch('down',5,50,50,200,100),false);
  assert.deepEqual(events,[
    {type:'down',id:1,x:40,y:30,dx:0,dy:0},
    {type:'down',id:2,x:120,y:60,dx:0,dy:0},
    {type:'move',id:1,x:-20,y:90,dx:-60,dy:60},
    {type:'up',id:2,x:120,y:60,dx:0,dy:0},
    {type:'cancel',id:1,x:-20,y:90,dx:0,dy:0},
    {type:'down',id:3,x:80,y:60,dx:0,dy:0},
    {type:'cancel',id:3,x:80,y:60,dx:0,dy:0},
    {type:'down',id:4,x:40,y:60,dx:0,dy:0},
    {type:'cancel',id:4,x:40,y:60,dx:0,dy:0}
  ]);
  assert.deepEqual(lifecycle,['pause','resume','close']);
});

test('iOS touch admission rejects malformed coordinates, outside starts and excess contacts without disturbing existing contacts', async () => {
  const events = [];
  const game = createIosScene({},async () => ({
    width:80,height:60,pages:[],capture() {},input(event) { events.push(event); },close() {}
  }));
  await game.start();
  for (const args of [
    ['down',0,1,1,80,60],['down',1.5,1,1,80,60],['down',1,NaN,1,80,60],
    ['down',1,1,1,0,60],['down',1,-1,1,80,60],['down',1,80,1,80,60],
    ['other',1,1,1,80,60],['move',1,1,1,80,60]
  ]) assert.equal(game.touch(...args),false);
  for (let id=1;id<=10;id++) assert.equal(game.touch('down',id,1,1,80,60),true);
  assert.equal(game.touch('down',11,1,1,80,60),false);
  assert.equal(game.touch('cancel',1,99,99,80,60),true);
  assert.equal(game.touch('down',11,1,1,80,60),true);
  game.cancelTouches();
  assert.equal(events.filter(event => event.type==='down').length,11);
  assert.equal(events.filter(event => event.type==='cancel').length,11);
  assert.equal(events[10].x,1);
  await game.close();
});

test('iOS suspension during asynchronous scene opening transfers to the game before input',async () => {
  const pending=Promise.withResolvers(), observed=[];
  const game=createIosScene({},() => pending.promise);
  const opening=game.start();
  game.pause();
  pending.resolve({
    width:80,height:60,pages:[],capture() {},input(event) { observed.push(event.type); },
    pause() { observed.push('paused'); },resume() { observed.push('resumed'); },close() {}
  });
  await opening;
  assert.equal(game.touch('down',1,1,1,80,60),false);
  game.resume();
  assert.equal(game.touch('down',1,1,1,80,60),true);
  await game.close();
  assert.deepEqual(observed,['paused','resumed','down','cancel']);
});

test('iOS app-private saves use the shared player storage contract and reject after scene close',async () => {
  const writes=new Map();
  let storage;
  const bridge={
    saveRead(key) { return JSON.stringify({value:writes.get(key) ?? null}); },
    saveWrite(key,value) { writes.set(key,value); return true; },
    saveRemove(key) { writes.delete(key); return true; }
  };
  const game=createIosScene(bridge,async host => {
    storage=host.storage;
    return {width:80,height:60,pages:[],capture() {},close() {}};
  });
  await game.start();
  const key='../角色';
  assert.equal(storage.getItem(key),null);
  storage.setItem(key,'白鹭😀');
  assert.equal(storage.getItem(key),'白鹭😀');
  storage.removeItem(key);
  assert.equal(storage.getItem(key),null);
  assert.throws(() => storage.setItem('', 'x'),RangeError);
  assert.throws(() => storage.setItem('slot','\ud800'),TypeError);
  assert.throws(() => storage.setItem('slot','白'.repeat(400000)),RangeError);
  const closing=game.close();
  assert.throws(() => storage.getItem(key),{name:'AbortError'});
  await closing;
});

test('iOS viewport cancellation detaches every contact before callbacks and close still retires the game',async () => {
  let game, failures=0, retired=0;
  game=createIosScene({},async () => ({
    width:80,height:60,pages:[],capture(){},
    input(event) {
      if (event.type==='cancel') {
        assert.equal(game.touch('down',11,1,1,80,60),false);
        failures++;
        if (event.id===1) throw Error('first callback');
      }
    },
    close(){retired++;}
  }));
  await game.start();
  game.touch('down',1,1,1,80,60);
  game.touch('down',2,1,1,80,60);
  assert.throws(() => game.cancelTouches(), AggregateError);
  assert.equal(failures,2);
  assert.equal(game.touch('up',2,1,1,80,60),false);
  game.touch('down',1,1,1,80,60);
  await assert.rejects(game.close(),AggregateError);
  assert.equal(retired,1);
});

test('a suspended opening whose pause hook fails still retires the candidate game',async () => {
  const pending=Promise.withResolvers();
  let retired=0;
  const game=createIosScene({},() => pending.promise);
  const opening=game.start();
  game.pause();
  pending.resolve({width:80,height:60,pages:[],capture(){},
    pause(){throw Error('pause failed');},close(){retired++;}});
  await assert.rejects(opening,/pause failed/);
  await assert.rejects(game.close(),/pause failed/);
  assert.equal(retired,1);
});

test('moving square reads its saved position before creating an engine owner',async () => {
  const failure=Error('save refused');
  const host=new Proxy({storage:{getItem(){throw failure;}}},{
    get(target,key) {
      if (key==='storage') return target.storage;
      throw Error('Engine host accessed before reading the save: '+String(key));
    }
  });
  await assert.rejects(openMovingSquare(host),error => error===failure);
});

// The new frame profile requires its own host negotiation. A legacy E3DA host
// must not receive composable packets simply because it supports instances.
test('iOS exposes composable World3D only after the native capability handshake',async () => {
  const bridge={worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1};
  for(const [version,expect] of [[undefined,false],[0,false],[1.5,false],[1,true],[2,true]]) {
    let caps;
    const scene=createIosScene({...bridge,...(version!==undefined && {worldComposableVersion:()=>version})},
      async host => {
        caps=host.sharedGameCapabilities;
        return {width:80,height:60,pages:[],capture(){},close(){}};
      });
    await scene.start();
    assert.equal(caps.includes('world3d.composable'),expect,'native composable revision '+version);
    await scene.close();
  }
  for(const legacy of [{worldInstancingVersion:()=>0},{worldMixedMaterialsVersion:()=>0}]) {
    let caps;
    const scene=createIosScene({...bridge,...legacy,worldComposableVersion:()=>1},async host=>{
      caps=host.sharedGameCapabilities;
      return {width:80,height:60,pages:[],capture(){},close(){}};
    });
    await scene.start();
    assert.equal(caps.includes('world3d.composable'),false);
    await scene.close();
  }
});

test('iOS PBR map admission requires the independent composable revision four',async()=>{
  for(const [version,instanced,mixed,admitted] of [[3,1,1,false],[4,1,1,true],[4.5,1,1,false],[4,1,0,false],[4,0,1,false]]) {
    let caps;
    const scene=createIosScene({worldInstancingVersion:()=>instanced,
      worldMixedMaterialsVersion:()=>mixed,worldComposableVersion:()=>version},async host=>{
      caps=host.sharedGameCapabilities;
      return {width:80,height:60,pages:[],capture(){},close(){}};
    });
    await scene.start();
    assert.equal(caps.includes('world3d.composablePbrMaps'),admitted);
    await scene.close();
  }
});

test('iOS linear fog and shared cube sky require independent composable revisions 17 and 18',async()=>{
  for(const [version,instanced,mixed,fog,sky] of [[16,1,1,false,false],[17,1,1,true,false],[18,1,1,true,true],[18.5,1,1,false,false],[18,0,1,false,false],[18,1,0,false,false]]) {
    let caps;
    const scene=createIosScene({worldInstancingVersion:()=>instanced,
      worldMixedMaterialsVersion:()=>mixed,worldComposableVersion:()=>version},async host=>{
      caps=host.sharedGameCapabilities;
      return {width:80,height:60,pages:[],capture(){},close(){}};
    });
    await scene.start();
    assert.equal(caps.includes('world3d.composableLinearFog'),fog);
    assert.equal(caps.includes('world3d.composableSkyCube'),sky);
    await scene.close();
  }
});
