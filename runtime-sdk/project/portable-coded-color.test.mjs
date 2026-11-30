// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {Sprite,createEngine} from '@egret/engine';
import {Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
import {captureHost} from '../scene/scene.mjs';
import {codedColorBody} from '../scene/coded-color-frame.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {defineSharedGame,openSharedGame} from './shared-game.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';

const bridge={projectSrgbBlendVersion:()=>1,projectFrameVersion:()=>7,worldInstancingVersion:()=>1,
  worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>1,upload:()=>true,release:()=>true};
const opts={residentGeometry:true,streamGeometry:true,composableWorld3D:true,composableSrgbHud:true};
function inner(bytes,alpha){
  const body=codedColorBody(new Uint8Array(bytes),alpha);
  return new DataView(body.buffer,body.byteOffset,body.byteLength);
}
test('native source-coded blend remains fixed through ordinary loading, real world HUD and same-tick recovery',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),world=new Scene3D(),
    camera=createPerspectiveCamera3D({fov:60,aspect:1,near:.1,far:20});
  const marker=engine.stage.addChild(scope.use(new Sprite()));marker.graphics.beginFill(0xff0000,.5).drawRect(0,0,4,4).endFill();
  let worldReady=false,updates=0,game;
  const scene=createIosScene(bridge,async host=>{
    assert(host.sharedGameCapabilities.includes('ui.srgbBlend'));
    const adapter=createPortableWorld3D(()=>({scene:world,camera}),opts);
    game={width:8,height:8,blendSpace:'srgb',pages:[],
      get world3D(){return worldReady?adapter:undefined;},
      capture(){updates++;return engine.captureSharedFrame({width:8,height:8,clearColor:worldReady?0:0x0000ff,
        clearAlpha:worldReady?0:1,outputAlpha:worldReady?'premultiplied':'opaque'});},
      async close(){scope.dispose();await engine.dispose();}};
    return game;
  });
  const tail=packet=>{const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);return packet.subarray(packet.length-v.getUint32(8,true));};
  try{
    await scene.start();
    assert.equal(inner(scene.frame(1,1,-1),255).getUint32(4,true),1);
    // A game-level blend selection is fixed when opening, not a mutable
    // reinterpretation of a packet awaiting actual world predecessor retry.
    worldReady=true;game.blendSpace='linear';
    const worldPacket=new Uint8Array(scene.frame(2,1,-1));
    assert.equal(Buffer.from(worldPacket.subarray(0,4)).toString(),'E3DB');
    assert.equal(inner(tail(worldPacket),0).getUint32(4,true),2);
    assert.deepEqual(tail(new Uint8Array(scene.recoverWorldFrame(1,2))),tail(worldPacket));
    assert.equal(updates,2);
  }finally{await scene.close();}
});

test('public shared native game requires actual coded blend admission and preserves its adapter flag',async()=>{
  const definition=defineSharedGame({width:8,height:8,blendSpace:'srgb',requires:['ui','ui.srgbBlend','world3d','world3d.composable'],
    create({engine,scope}){
      const world=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,aspect:1,near:.1,far:20});
      engine.stage.addChild(scope.use(new Sprite())).graphics.beginFill(0xff0000,.5).drawRect(0,0,3,3).endFill();
      return {world3D:()=>({scene:world,camera})};
    }});
  assert.throws(()=>defineSharedGame({...definition,requires:['ui','world3d','world3d.composable']}),/ui.srgbBlend/);
  for(const version of [0,1]){
    const scene=createIosScene({...bridge,projectSrgbBlendVersion:()=>version},host=>
      openSharedGame(definition,host,{world3D:{kind:'native',compose:view=>createPortableWorld3D(view,opts)}}));
    try{if(version===0)await assert.rejects(scene.start(),/ui.srgbBlend/);else{
      await scene.start();const packet=new Uint8Array(scene.frame(3,1,-1)),n=new DataView(packet.buffer).getUint32(8,true);
      assert.equal(inner(packet.subarray(packet.length-n),0).getUint32(4,true),3);
    }}finally{await scene.close().catch(()=>{});}
  }
});

test('Android and Harmony admit encoded color only from their actual independent probe',async()=>{
  for(const version of [0,1]){
    let androidSeen,harmonySeen;
    const bare=async(host,record)=>{
      record(host);const engine=await createEngine({host:captureHost()});
      return {width:1,height:1,pages:[],capture:()=>engine.captureSharedFrame({width:1,height:1}),async close(){await engine.dispose();}};
    };
    const android=createAndroidPortableProject({width:1,height:1,openGame:host=>bare(host,v=>androidSeen=v)},
      {projectFrameVersion:()=>7,projectSrgbBlendVersion:()=>version,page:()=>{},releasePage:()=>{}});
    const harmony=createHarmonySession(host=>bare(host,v=>harmonySeen=v),{},undefined,{projectSrgbBlendVersion:version});
    try{await android.start();await harmony.ready;
      assert.equal(androidSeen.sharedGameCapabilities.includes('ui.srgbBlend'),version===1);
      assert.equal(harmonySeen.sharedGameCapabilities.includes('ui.srgbBlend'),version===1);
    }finally{await android.close();await harmony.close();}
  }
});
