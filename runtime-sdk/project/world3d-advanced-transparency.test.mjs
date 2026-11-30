// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {InstancedMesh3D,Mesh3D,Scene3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {defineSharedGame} from './shared-game.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createEngine} from '@egret/engine';

const E3DB=0x42443345;
const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
const settings={...base,composableAdvancedTransparency:true};
function hud(id) {
  const data=new Uint8Array(24),v=new DataView(data.buffer);
  [0x32524745,id,160,120,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));
  return data;
}
function fixture() {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,6);
  const geometry=createBoxGeometry3D(),opaque=scene.addChild(new Mesh3D(geometry,createStandardMaterial3D()));
  const material=createUnlitMaterial3D({alphaMode:'blend',blending:'normal',depthWrite:true,opacity:.75});
  const spark=scene.addChild(new InstancedMesh3D(geometry,material,3,4));
  spark.castShadow=false;spark.renderOrder=10;
  for(let i=0;i<3;i++){
    spark.setTransformAt(i,[i-1,0,1]);
    spark.setColorAt(i,3,.25,.5,i/2);
  }
  const normal=scene.addChild(new Mesh3D(geometry,createUnlitMaterial3D({alphaMode:'blend',depthWrite:false,opacity:.5})));
  normal.castShadow=false;normal.renderOrder=20;
  return {scene,camera,spark,opaque,normal,geometry,material};
}
function inspect(data) {
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength),word=o=>v.getUint32(o,true);
  assert.equal(word(0),E3DB);
  const instances=[];
  let at=180;
  for(let n=0;n<word(176);n++){
    const h=Array.from({length:8},(_,i)=>word(at+4*i));
    const [id,geometry,count,flags,matrixStart,matrixCount,colorStart,colorCount]=h;
    at+=32+matrixCount*64;
    const colors=Array.from({length:colorCount*4},(_,i)=>v.getFloat32(at+4*i,true));at+=colorCount*16;
    instances.push({id,geometry,count,flags,matrixStart,matrixCount,colorStart,colorCount,colors});
  }
  assert.equal(at,176+word(172));
  const count=word(16)&0xffff,drawAt=data.length-word(8)-(word(16)>>>16)-count*132;
  const draws=Array.from({length:count},(_,i)=>({flags:word(drawAt+i*132+92)&0xff,group:word(drawAt+i*132+128)}));
  return {instances,draws,batches:word(168),base:word(164)};
}
test('advanced blend groups keep HDR rows, normal/additive order and explicit depth writes across opacity transitions',()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,settings);
  assert.throws(()=>createPortableWorld3D(()=>f,base).encode(hud(0),new Map(),1,-1),/instanc|alpha|particl/i);
  f.material.color.set([1.5,2,4]);
  const initial=inspect(world.encode(hud(0),new Map(),1,-1));
  assert.deepEqual(initial.draws.map(d=>d.group),[0,f.spark.id,0]);
  assert.deepEqual(initial.draws.map(d=>d.flags),[0,4|16|64|128,4|16|64]);
  assert.equal(initial.instances[0].flags,5);
  assert.deepEqual(initial.instances[0].colors.slice(0,4),[3,.25,.5,0]);
  f.spark.setColorAt(1,6,.25,.5,.25);f.material.blending='additive';f.material.depthWrite=false;
  const delta=inspect(world.encode(hud(1),new Map(),1,0));
  assert.equal(delta.batches,0);assert.deepEqual([delta.instances[0].matrixCount,delta.instances[0].colorStart,delta.instances[0].colorCount],[0,1,1]);
  assert.deepEqual(delta.instances[0].colors,[6,.25,.5,.25]);assert.equal(delta.draws[1].flags,4|16|32|64);
  f.spark.setColorAt(1,16,.25,.5,0);
  const recovered=inspect(world.recover(1,1));assert.equal(recovered.instances[0].colors[4],6);assert.deepEqual(recovered.draws,delta.draws);
  f.material.alphaMode='opaque';f.material.blending='normal';f.material.depthWrite=true;f.material.opacity=.99;
  assert.throws(()=>world.encode(hud(2),new Map(),1,1),/color|alpha/i);
  f.material.color.set([1,.25,.5]);for(let i=0;i<3;i++)f.spark.setColorAt(i,1,.25,.5,1);
  const opaque=inspect(world.encode(hud(2),new Map(),1,1));assert.equal(opaque.instances[0].flags,1);
  assert.ok(opaque.draws.some(d=>d.group===f.spark.id&&d.flags===16));
});
test('v9 range/opt-in validation and v5 normalization remain strict',()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,settings);
  assert.throws(()=>createPortableWorld3D(()=>f,{...settings,composableWorld3D:false}),/composable/i);
  f.spark.setColorAt(0,17,0,0,.2);assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/color/i);
  f.spark.setColorAt(0,4,0,0,.2);f.spark.castShadow=true;assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/shadow/i);
  f.spark.castShadow=false;f.material.color.set([17,0,0]);assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/material parameters/i);
  f.material.color.set([1,1,1]);f.material.blending='additive';f.material.depthWrite=false;
  assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableParticles:true}).encode(hud(0),new Map(),1,-1),/color/i);
});
test('host negotiates v9 and independently refuses forged advanced row/draw flags',async()=>{
  const f=fixture(),packetWorld=createPortableWorld3D(()=>f,settings);let currentWorld=packetWorld,offered;
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:160,height:120,pages:[],world3D:currentWorld,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};};
  const profiles={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableParticles:true};
  const old=createPortableScene({},open,'v8',profiles);await assert.rejects(old.start(),/advanced transparency/i);assert.ok(!offered.includes('world3d.composableAdvancedTransparency'));await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v9',{...profiles,composableAdvancedTransparency:true});await modern.start();assert.ok(offered.includes('world3d.composableAdvancedTransparency'));modern.frame(0,1,-1);await modern.close();
  const packet=packetWorld.encode(hud(0),new Map(),1,-1);currentWorld={...packetWorld,composableAdvancedTransparency:undefined,encode:()=>packet,recover:()=>packet};
  const guard=createPortableScene({},open,'v9',{...profiles,composableAdvancedTransparency:true});await guard.start();try{assert.throws(()=>guard.frame(0,1,-1),/advanced transparency.*packet/i);assert.throws(()=>guard.recoverWorldFrame(1,0),/advanced transparency.*packet/i);}finally{await guard.close();}
  // No instance lane: the ordinary draw marker must independently enforce opt-in.
  f.spark.visible=false;const drawOnly=packetWorld.encode(hud(0),new Map(),1,-1);
  assert.equal(inspect(drawOnly).instances.length,0);
  currentWorld={...packetWorld,composableAdvancedTransparency:undefined,encode:()=>drawOnly,recover:()=>drawOnly};
  const oldGuard=createPortableScene({},open,'v8',profiles);await oldGuard.start();
  try{assert.throws(()=>oldGuard.frame(0,1,-1),/advanced transparency.*packet/i);}finally{await oldGuard.close();}
  assert.throws(()=>defineSharedGame({width:1,height:1,requires:['world3d','world3d.composableAdvancedTransparency'],create(){return {};}}),/requires.*composable/i);
  for(const target of ['android','ios','harmonyos','openharmony-api20']){const report=analyzeGameCapabilities({target,required:['world3d.composableAdvancedTransparency'],metafile:{inputs:{}}});assert.equal(report.admitted,true,target);assert.equal(report.profile.composableVersion,9);}
});
