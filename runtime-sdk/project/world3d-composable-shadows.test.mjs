// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {InstancedMesh3D,Mesh3D,Scene3D,Texture3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createDirectionalLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {defineSharedGame} from './shared-game.mjs';
import {createEngine} from '@egret/engine';

function fixture(){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6),geometry=createBoxGeometry3D();
  const texture=new Texture3D({width:1,height:1,data:new Uint8Array([255,255,255,128])},{flipY:false});
  const masked=new InstancedMesh3D(geometry,createStandardMaterial3D({map:texture,alphaMode:'mask'}),2);
  masked.setTransformAt(0,[-1,0,0]);masked.setTransformAt(1,[1,0,0]);masked.castShadow=true;masked.receiveShadow=true;
  const offscreen=new Mesh3D(geometry,createStandardMaterial3D()).setPosition(8,0,0);offscreen.castShadow=true;
  const receiver=new Mesh3D(geometry,createStandardMaterial3D({alphaMode:'blend',opacity:.5})).setPosition(0,0,-1);receiver.castShadow=false;receiver.receiveShadow=true;
  scene.addChild(masked);scene.addChild(offscreen);scene.addChild(receiver);
  const sun=createDirectionalLight3D({intensity:1});sun.setPosition(0,0,20).lookAt(0,0,0);sun.castShadow=true;sun.shadow.extent=16;sun.shadow.far=40;
  scene.addChild(sun);scene.fog={kind:'exponential',density:.01,color:[.1,.2,.3]};
  return {scene,camera,shadows:{mapSize:128},pages:new Map([[texture.source,1]]),masked,offscreen,receiver,sun};
}
const base={composableWorld3D:true,composableLighting:true,residentGeometry:true,streamGeometry:true};
const hud=id=>{const h=new Uint8Array(24),v=new DataView(h.buffer);[0x32524745,id,160,120,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return h;};
function rows(packet){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),word=offset=>v.getUint32(offset,true);
  const size=word(16)>>>16,count=word(16)&65535,start=packet.length-word(8)-size,drawAt=start-count*132;
  const policies=Array.from({length:count},(_,i)=>({group:word(drawAt+132*i+128),flags:word(drawAt+132*i+92),policy:packet[start+128+word(start+4)*28+i]}));
  return {size:word(start+8),policies,batches:word(168),lane:packet.slice(start,start+size)};
}

test('v3 composes masked instances, fog, ordinary and shadow-only draws without replaying geometry',()=>{
  const f=fixture(),old=createPortableWorld3D(()=>f,base);
  assert.throws(()=>old.encode(hud(0),f.pages,1,-1),/shadow/i);
  assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableLighting:false,composableShadows:true}),/requires.*lighting/i);
  assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableShadows:1}),/boolean/i);
  const world=createPortableWorld3D(()=>f,{...base,composableShadows:true});
  assert.equal(world.composableShadows,true);
  const first=rows(world.encode(hud(0),f.pages,1,-1));assert.equal(first.size,128);
  assert.ok(first.policies.some(row=>row.group && (row.flags&8) && (row.policy&1)));
  assert.ok(first.policies.some(row=>(row.flags&4) && (row.policy&2) && !(row.policy&9)));
  assert.ok(first.policies.some(row=>(row.policy&9)===9));
  const delta=rows(world.encode(hud(1),f.pages,1,0));assert.equal(delta.batches,0);
  f.masked.material.alphaCutoff=.75;const recovery=rows(world.recover(1,1));
  assert.deepEqual(recovery.lane,delta.lane);assert.ok(recovery.batches>0);
  f.sun.shadow.radius=65;assert.throws(()=>world.encode(hud(2),f.pages,1,1),/radius/i);
  f.sun.shadow.radius=1;
  f.shadows.mapSize=129;assert.throws(()=>world.encode(hud(2),f.pages,1,1),/shadow/i);
});

test('v2 host or an adapter without v3 cannot pass a forged shadow packet',async()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,{...base,composableShadows:true});
  let offered,current=world;
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:160,height:120,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};};
  const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableLighting:true};
  const old=createPortableScene({},open,'v2',config);await assert.rejects(old.start(),/composable shadow/i);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v3',{...config,composableShadows:true});await modern.start();
  assert.ok(offered.includes('world3d.composableShadows'));await modern.close();
  const malicious=world.encode(hud(0),f.pages,1,-1);current={...world,composableShadows:undefined,encode:()=>malicious,recover:()=>malicious};
  const guarded=createPortableScene({},open,'v3',{...config,composableShadows:true});await guarded.start();
  try{assert.throws(()=>guarded.frame(0,1,-1),/shadow.*packet/i);}finally{await guarded.close();}
  assert.throws(()=>defineSharedGame({width:1,height:1,requires:['world3d','world3d.composable','world3d.composableShadows'],create(){return {};}}),/requires.*lighting/i);
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableShadows'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);assert.equal(report.profile.composableVersion,7);
  }
});
