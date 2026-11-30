// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {InstancedMesh3D,Mesh3D,Scene3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,Texture3D} from '@egret/engine/world3d';
import {createEngine} from '@egret/engine';
import {createWorldProjectEncoder} from './world3d-frame.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {defineSharedGame,openSharedGame} from './shared-game.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';

const E3DA=0x41443345;
const E3D9=0x39443345;
const mixedOptions={instancing:true,transparentMaterials:true,residentGeometry:true,streamGeometry:true};
function hud(id) {
  const data=new Uint8Array(24),view=new DataView(data.buffer);
  [0x32524745,id,160,120,0,0].forEach((n,i)=>view.setUint32(i*4,n,true));
  return data;
}
function sceneFixture() {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,6);
  const opaque=new InstancedMesh3D(createBoxGeometry3D(),createStandardMaterial3D(),2);
  opaque.setTransformAt(0,[-1,0,0]);opaque.setTransformAt(1,[1,0,0]);
  const ordinary=new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D()).setPosition(0,-1,0);
  const map=new Texture3D({width:1,height:1,data:new Uint8Array([255,255,255,128])},{flipY:false});
  const glass=createStandardMaterial3D({color:0xffffff,opacity:.5,alphaMode:'blend',map});
  const near=new Mesh3D(createBoxGeometry3D(),glass).setPosition(0,0,2);
  const far=new Mesh3D(createBoxGeometry3D(),glass).setPosition(0,0,-2);
  near.castShadow=far.castShadow=false;
  // Deliberately add the nearer transparent draw first.
  scene.addChild(near);scene.addChild(opaque);scene.addChild(far);scene.addChild(ordinary);
  return {scene,camera,opaque,ordinary,near,far,glass,map,pages:new Map([[map.source,7]])};
}

function packet(data,magic=E3DA) {
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const u=i=>v.getUint32(i,true);
  assert.equal(u(0),magic);
  const count=u(16)&0xffff,aux=u(16)>>>16,at=data.length-u(8)-aux-count*132;
  assert.equal(aux,0);
  const rows=u(176),record=180;
  assert.equal(rows,1);
  assert.equal(u(record+8),2);
  const matrixCount=u(record+20),colorCount=u(record+28);
  return {batches:u(168),flags:u(160),base:u(164),matrixStart:u(record+16),matrixCount,colorCount,
    rowMatrix:matrixCount?v.getFloat32(record+32+12*4,true):undefined,
    draws:Array.from({length:count},(_,i)=>{const o=at+i*132;return {id:u(o),page:u(o+88),flags:u(o+92),group:u(o+128)};})};
}

test('the E3DA mixed stream preserves opaque groups, sorted ordinary transparency, and exact recovery',()=>{
  const f=sceneFixture();
  const world=createPortableWorld3D(()=>f,mixedOptions);
  assert.equal(world.mixedMaterials,true);
  const frame=(id,previous)=>packet(world.encode(hud(id),f.pages,1,previous));
  const first=frame(0,-1);
  assert.equal(first.flags&1,1);
  assert.equal(first.batches,1);
  assert.equal(first.matrixCount,2);
  assert.equal(first.draws.find(d=>d.id===f.opaque.geometry.id).group,f.opaque.id);
  assert.equal(first.draws.find(d=>d.id===f.ordinary.geometry.id).group,0);
  assert.ok(first.draws.slice(0,2).every(d=>(d.flags&4)===0));
  assert.deepEqual(first.draws.slice(2),[f.far,f.near].map(mesh=>({id:mesh.geometry.id,page:7,flags:0x80000004,group:0})));
  f.camera.setPosition(.25,0,6);
  const camera=frame(1,0);
  assert.deepEqual([camera.matrixCount,camera.colorCount,camera.batches],[0,0,0]);
  f.opaque.setTransformAt(1,[1.5,0,0]);f.glass.opacity=.25;f.near.renderOrder=-1;
  const changed=frame(2,1);
  assert.deepEqual([changed.matrixStart,changed.matrixCount,changed.colorCount,changed.batches],[1,1,0,0]);
  assert.deepEqual(changed.draws.slice(2),[f.near,f.far].map(mesh=>({id:mesh.geometry.id,page:7,flags:0x40000004,group:0})));
  f.opaque.setTransformAt(1,[3,0,0]);f.glass.opacity=.9;f.near.renderOrder=0;
  const restored=packet(world.recover(1,2));
  assert.equal(restored.flags&1,1);assert.equal(restored.base,0);
  assert.equal(restored.matrixCount,2);assert.equal(restored.batches,1);
  assert.deepEqual(restored.draws,changed.draws);
  // Both full rows must come from the same immutable captured tick, not the later mutation.
  const full=world.recover(1,2),fullView=new DataView(full.buffer,full.byteOffset,full.byteLength);
  assert.equal(fullView.getFloat32(180+32+(16+12)*4,true),1.5);
  for(let ordinal=0;ordinal<restored.batches;ordinal++) assert.ok(world.geometryBatch(1,2,ordinal).byteLength<=2*1024*1024);
});

test('mixed selection is explicit and does not widen E3D9, transparent instances or advanced profiles',()=>{
  const f=sceneFixture();
  const legacy=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true});
  assert.throws(()=>legacy(f,hud(0),f.pages,1,-1),/unsupported lights or draws/);
  f.near.visible=f.far.visible=false;
  assert.equal(new DataView(legacy(f,hud(0),f.pages,1,-1).buffer).getUint32(0,true),E3D9);
  f.near.visible=f.far.visible=true;
  for(const extra of [{advancedWorld3D:true},{skinning:true},{planarReflection:true},{customFragmentPrograms:[]},{residentGeometry:false},{streamGeometry:false}])
    assert.throws(()=>createPortableWorld3D(()=>f,{...mixedOptions,...extra}),/mixed|instancing|residentGeometry/i);
  const world=createPortableWorld3D(()=>f,mixedOptions);
  f.opaque.material.alphaMode='blend'; f.opaque.material.depthWrite=false;f.opaque.castShadow=false;
  assert.throws(()=>world.encode(hud(0),f.pages,1,-1),/instanced material/);
  f.opaque.material=createStandardMaterial3D();
  f.glass.depthWrite=true;
  assert.throws(()=>world.encode(hud(0),f.pages,1,-1),/transparent Standard/);
  f.glass.depthWrite=false;f.near.castShadow=true;
  assert.throws(()=>world.encode(hud(0),f.pages,1,-1),/transparent Standard/);
  f.near.castShadow=false;f.scene.fog={kind:'exponential',density:.01,color:[0,0,0]};
  assert.throws(()=>world.encode(hud(0),f.pages,1,-1),/lighting|mixed/i);
  const advancedHud=hud(0);new DataView(advancedHud.buffer).setUint32(0,0x33524745,true);
  assert.throws(()=>world.encode(advancedHud,f.pages,1,-1),/EGR2/);
});

test('host flags and emitted packets are independently guarded on start, frame and recovery',async()=>{
  const world={instancing:true,transparentMaterials:true,mixedMaterials:true,encode:()=>hud(0),recover:()=>hud(0),geometryBatch:()=>new Uint8Array(24)};
  const open=async host=>{
    const engine=await createEngine({host});
    return {width:160,height:120,pages:[],world3D:world,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};
  };
  for(const options of [{instancedWorld3D:true,transparentWorld3D:true},{mixedWorld3D:true}]){
    const scene=createPortableScene({},open,'Legacy',options);
    await assert.rejects(scene.start(),/mixed|instancing/i);await scene.close().catch(()=>{});
  }
  const admitted=createPortableScene({},open,'Mixed',{instancedWorld3D:true,mixedWorld3D:true});
  await admitted.start();
  try {
    // A claimed mixed adapter must actually emit the versioned mixed packet.
    assert.throws(()=>admitted.frame(0,1,-1),/mixed/i);
    assert.throws(()=>admitted.recoverWorldFrame(1,0),/mixed/i);
    const bytes=hud(0);new DataView(bytes.buffer).setUint32(0,E3DA,true);
    world.encode=world.recover=()=>bytes;
    assert.equal(new DataView(admitted.frame(1,1,-1)).getUint32(0,true),E3DA);
    assert.equal(new DataView(admitted.recoverWorldFrame(1,1)).getUint32(0,true),E3DA);
    delete world.mixedMaterials;
    assert.throws(()=>admitted.frame(2,1,-1),/mixed/i);
    assert.throws(()=>admitted.recoverWorldFrame(1,2),/mixed/i);
  }finally{await admitted.close();}
  const old=createPortableScene({},open,'Legacy',{instancedWorld3D:true,transparentWorld3D:true});
  delete world.transparentMaterials;
  await old.start();
  try{
    assert.throws(()=>old.frame(3,1,-1),/mixed/i);
    assert.throws(()=>old.recoverWorldFrame(1,3),/mixed/i);
  }finally{await old.close();}
});

test('all native platform adapters negotiate the mixed capability independently',async()=>{
  const profiles={};
  const open=name=>async host=>{
    profiles[name]=host.sharedGameCapabilities;
    return {width:1,height:1,pages:[],capture(){},close(){}};
  };
  const common={projectFrameVersion:()=>6,portableWorldVersion:()=>10,page(){},releasePage(){}};
  const android=(name,options)=>createAndroidPortableProject({width:1,height:1,openGame:open(name)},{...common,...options});
  const a=android('oldAndroid',{worldInstancingVersion:()=>1});
  const b=android('newAndroid',{worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1});
  const bare=android('bareAndroid',{worldMixedMaterialsVersion:()=>1});
  const i=createIosScene({worldInstancingVersion:()=>1},open('oldIos'));
  const j=createIosScene({worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1},open('newIos'));
  const h=createHarmonySession(open('oldHarmony'),{},undefined,{instancedWorld3D:true});
  const k=createHarmonySession(open('newHarmony'),{},undefined,{instancedWorld3D:true,mixedWorld3D:true});
  await Promise.all([a.start(),b.start(),bare.start(),i.start(),j.start(),h.ready,k.ready]);
  try{
    for(const name of ['oldAndroid','bareAndroid','oldIos','oldHarmony'])
      assert.ok(!profiles[name].includes('world3d.mixedMaterials'),name);
    for(const name of ['newAndroid','newIos','newHarmony'])
      assert.ok(profiles[name].includes('world3d.mixedMaterials'),name);
    assert.ok(!profiles.newIos.includes('world3d.transparent'));
    assert.ok(!profiles.newHarmony.includes('world3d.transparent'));
    for(const target of ['android','ios','harmonyos','openharmony-api20']){
      const report=analyzeGameCapabilities({target,required:['world3d','world3d.mixedMaterials'],metafile:{inputs:{}}});
      assert.equal(report.profile.mixedMaterialsVersion,1);assert.equal(report.admitted,true);
    }
  }finally{await Promise.all([a.close(),b.close(),bare.close(),i.close(),j.close(),h.close(),k.close()]);}
});

test('a shared game must declare the separately negotiated mixed adapter capability',async()=>{
  const host={signal:new AbortController().signal,sharedGameCapabilities:['world3d','world3d.instancing','world3d.residentGeometry','world3d.streamGeometry','world3d.mixedMaterials']};
  const create=()=>({world3D:()=>sceneFixture()});
  const option={world3D:{kind:'native',compose:view=>createPortableWorld3D(view,mixedOptions)}};
  const bare=defineSharedGame({width:160,height:120,requires:['world3d'],create});
  await assert.rejects(openSharedGame(bare,host,option),/mixedMaterials/i);
  const declared=defineSharedGame({width:160,height:120,requires:['world3d','world3d.mixedMaterials'],create});
  await assert.rejects(openSharedGame(declared,{...host,sharedGameCapabilities:host.sharedGameCapabilities.filter(id=>id!=='world3d.mixedMaterials')},option),
    {code:'SHARED_GAME_CAPABILITY_MISSING',missing:['world3d.mixedMaterials']});
  const session=await openSharedGame(declared,host,option);
  assert.equal(session.world3D.mixedMaterials,true);await session.close();
});
