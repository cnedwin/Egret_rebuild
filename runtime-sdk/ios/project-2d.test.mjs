// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Bitmap,copyImageData2DPixels,createAssetRef,createAssetType,createEngine,createImageData2D,createTexture,isTexture,Sprite} from '@egret/engine';
import {createIosScene} from './scene.mjs';
import {createPortableScene} from '../project/portable-scene.mjs';
import {writeIndependentAdvancedCorpora,writeIndependentLayerCorpora} from './check-metal-project.mjs';
import {writeReflectionFixtures} from './reflection-metal-fixtures.mjs';

test('Metal layer corpora preserve independently captured packets with the same local filenames',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'egret-metal-layer-corpora-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  await writeIndependentLayerCorpora(dir);
  const staticBake=readFileSync(join(dir,'static-layers','bake-a1.bin'));
  const worldBake=readFileSync(join(dir,'layered-world','bake-a1.bin'));
  // LBK1 wraps a compact EGR2 frame. The original image is one textured
  // quad (slot 1); the mixed-world bake is two independent solid quads.
  for(const packet of [staticBake,worldBake]){
    assert.equal(packet.toString('ascii',0,4),'LBK1');
    assert.equal(packet.toString('ascii',24,28),'EGR2');
  }
  assert.equal(staticBake.readUInt32LE(44),1);
  assert.equal(staticBake[48],1);
  assert.equal(worldBake.readUInt32LE(44),2);
  assert.equal(worldBake[48],0);
  for(const name of ['bake-a1.bin','bake-a2.bin','restore-a2.bin'])
    assert.notDeepEqual(readFileSync(join(dir,'static-layers',name)),readFileSync(join(dir,'layered-world',name)));
  for(const [corpus,manifest] of [
    ['static-layers','native-static-layers.json'],
    ['layered-world','native-layered-world-hud.json'],
    ['layered-tint','native-layered-tint-integration.json'],
    ['coded-color','native-coded-ui.json'],
  ]) {
    const input=JSON.parse(readFileSync(join(dir,corpus,manifest),'utf8'));
    assert.ok(input.operations?.length||input.cases?.length);
    for(const operation of input.operations??input.cases)
      if(operation.file)assert.ok(readFileSync(join(dir,corpus,operation.file)).length);
  }
});

test('advanced Metal world corpora cannot overwrite the original mirror recovery',t=>{
  const dir=mkdtempSync(join(tmpdir(),'egret-metal-world-corpora-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeReflectionFixtures(dir);
  const files=['mirror-reuse.bin','mirror-reuse.recover.bin','mirror-reuse.recover.batch0'];
  const original=files.map(name=>readFileSync(join(dir,name)));
  writeIndependentAdvancedCorpora(dir);
  for(const [i,name] of files.entries()){
    assert.deepEqual(readFileSync(join(dir,name)),original[i]);
    assert.notDeepEqual(readFileSync(join(dir,'fog-sky',name)),original[i]);
  }
  for(const [corpus,manifest,key] of [
    ['fog-sky','world-fog-sky-composable.json','cases'],
    ['metal-hooks','world-metal-hooks.json','profiles'],
    ['metal-water','metal-native-water.json','cases'],
    ['metal-water','metal-water-sky.json','cases'],
    ['metal-thin','metal-thin-transmission.json','profiles'],
  ])assert.ok(JSON.parse(readFileSync(join(dir,corpus,manifest),'utf8'))[key].length);
});

async function openEffect(host) {
  const engine=await createEngine({host}), scope=engine.createScope();
  const sprite=engine.stage.addChild(scope.use(new Sprite()));
  sprite.graphics.beginFill(0xff4010).drawRect(4,4,18,16).endFill();
  sprite.renderEffect={blurRadius:2};
  return {
    width:32,height:32,pages:[],
    capture:()=>engine.captureSharedFrame({width:32,height:32,clearColor:0,clearAlpha:1,outputAlpha:'opaque'}),
    async close(){try{scope.dispose();}finally{await engine.dispose();}}
  };
}

test('the advanced native receiver accepts a real EGR6 capture while the baseline receiver preserves its capability boundary',async()=>{
  const ios=createPortableScene({},openEffect,'iOS',{advanced2D:true});
  const baseline=createPortableScene({},openEffect,'baseline');
  try {
    await ios.start(); await baseline.start();
    assert.equal(Buffer.from(ios.frame(0)).subarray(0,4).toString(),'EGR6');
    assert.throws(()=>baseline.frame(0),/normal EGR2/);
  } finally {await Promise.all([ios.close(),baseline.close()]);}
});

test('a 2D slot of a player that takes the new page first keeps its page across a refusal and retries the same capture',async()=>{
  const page=(source,value)=>({source,slot:1,width:1,height:1,pixels:()=>Uint8Array.of(value,0,0,255)});
  const previous=page({},1),next=page({},2);
  let current=[previous], epoch=0, refused=true, captures=0;
  const signals=[];
  const scene=createPortableScene({
    upload(slot,width,height,data){
      const value=new Uint8Array(data)[0];signals.push(['upload',value]);
      if(value===2&&refused)return false;
      epoch=value;return true;
    },
    release(slot){signals.push(['release',slot]);epoch=0;return true;}
  },async host=>{
    const game=await openEffect(host);
    return {...game,currentPages:()=>current,capture:index=>{captures++;return game.capture(index);}};
  },'iOS',{advanced2D:true});
  try {
    await scene.start();
    assert.equal(scene.publish(),true);
    current=[next];
    assert.throws(()=>scene.frame(2),/atlas publication refused/);
    assert.equal(epoch,1);
    refused=false;
    assert.equal(Buffer.from(scene.frame(2)).subarray(0,4).toString(),'EGR6');
    assert.equal(epoch,2);assert.equal(captures,1);
    assert.deepEqual(signals,[['upload',1],['upload',2],['upload',2]]);
  } finally {await scene.close();}
});

test('a new scene of an iOS game may take all of the room that the pages of the old one had',async()=>{
  // As Metal counts them: a page takes its room while another one is in its slot.
  const pages=new Map(),room=10,held=()=>[...pages.values()].reduce((sum,bytes)=>sum+bytes,0);
  const page=(slot,width)=>({source:{},slot,width,height:1,pixels:()=>new Uint8Array(width*4).fill(255)});
  let current=[page(1,1),page(2,4),page(3,5)];
  const scene=createIosScene({
    upload(slot,width,height){
      if(held()+width*height>room)return false;
      pages.set(slot,width*height);return true;
    },
    release:slot=>pages.delete(slot)
  },async host=>({...await openEffect(host),currentPages:()=>current}));
  try {
    await scene.start();
    assert.equal(scene.publish(),true);
    current=[page(1,6),page(2,1),page(4,1)];
    scene.frame(1);
    assert.deepEqual([...pages],[[1,6],[2,1],[4,1]]);
    current=[page(1,3),page(2,7)];
    scene.frame(2);
    assert.deepEqual([...pages],[[1,3],[2,7]]);
    assert.equal(held(),room);
  } finally {await scene.close();}
});

async function openAlphaMask(host) {
  const engine=await createEngine({host}),scope=engine.createScope();
  try {
    const source=createImageData2D({width:2,height:1,pixels:Uint8Array.of(200,0,0,255,0,255,0,64)});
    const type=createAssetType('ios-native-alpha-mask',isTexture);
    engine.assets.register(type,{load:()=>createTexture(source),dispose:texture=>texture.dispose()});
    const lease=scope.use(await engine.assets.acquire(createAssetRef(type,'mask')));
    const mask=scope.use(new Bitmap(lease)),sprite=engine.stage.addChild(scope.use(new Sprite()));
    sprite.graphics.beginFill(0xffffff).drawRect(2,2,4,4).endFill();
    sprite.renderEffect={alphaMask:mask,maskRect:{x:2,y:2,width:4,height:4}};
    return {width:8,height:8,pages:[{source,width:2,height:1,slot:1,pixels:()=>copyImageData2DPixels(source)}],
      capture:()=>engine.captureSharedFrame({width:8,height:8,clearColor:0,clearAlpha:1,outputAlpha:'opaque'}),
      async close(){try{scope.dispose();}finally{await engine.dispose();}}};
  } catch(error){scope.dispose();await engine.dispose();throw error;}
}

test('iOS alpha mask is independently negotiated from EGR6 and keeps legacy hosts strict',async()=>{
  for(const [version,supported] of [[undefined,false],[0,false],[1.5,false],[1,true]]){
    let available;
    const bridge={upload:()=>true,release:()=>true,...(version!==undefined&&{projectMaskVersion:()=>version})};
    const game=createIosScene(bridge,host=>{
      available=host.sharedGameCapabilities.includes('ui.alphaMask');
      return openAlphaMask(host);
    });
    await game.start();
    try{
      assert.equal(available,supported);
      assert.equal(game.publish(),true);
      if(!supported)assert.throws(()=>game.frame(0),/mask/i);
      else {
        const packet=Buffer.from(game.frame(0));
        assert.equal(packet.toString('ascii',0,4),'EGR6');
        assert.equal(packet.readUInt32LE(28)&8,8);
      }
    }finally{await game.close();}
  }
});
