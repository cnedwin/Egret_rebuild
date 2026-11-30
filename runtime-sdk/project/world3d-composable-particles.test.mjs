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
const settings={...base,composableParticles:true};
function hud(id) {
  const data=new Uint8Array(24),v=new DataView(data.buffer);
  [0x32524745,id,160,120,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));
  return data;
}
function fixture() {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,6);
  const geometry=createBoxGeometry3D(),opaque=scene.addChild(new Mesh3D(geometry,createStandardMaterial3D()));
  const material=createUnlitMaterial3D({alphaMode:'blend',blending:'additive',depthWrite:false,opacity:.75});
  const spark=scene.addChild(new InstancedMesh3D(geometry,material,3,4));
  spark.castShadow=false;spark.renderOrder=10;
  for(let i=0;i<3;i++){
    spark.setTransformAt(i,[i-1,0,1]);
    spark.setColorAt(i,1,.25,.5,i/2);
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
test('additive particles preserve normalized alpha, ordered draws, independent color delta and full recovery',()=>{
  const f=fixture(),view=()=>f;
  const old=createPortableWorld3D(view,base);
  assert.throws(()=>old.encode(hud(0),new Map(),1,-1),/instanc|alpha|particl/i);
  const world=createPortableWorld3D(view,settings);
  const initial=inspect(world.encode(hud(0),new Map(),1,-1));
  assert.equal(initial.instances.length,1);
  assert.equal(initial.instances[0].flags,3);
  assert.deepEqual(initial.instances[0].colors.filter((_,i)=>i%4===3),[0,.5,1]);
  assert.deepEqual(initial.draws.map(d=>d.group),[0,f.spark.id,0]);
  assert.deepEqual(initial.draws.map(d=>d.flags),[0,4|16|32,4|16]);
  f.spark.setColorAt(1,1,.25,.5,.25);
  const delta=inspect(world.encode(hud(1),new Map(),1,0));
  assert.equal(delta.batches,0);
  assert.deepEqual([delta.instances[0].matrixCount,delta.instances[0].colorStart,delta.instances[0].colorCount],[0,1,1]);
  assert.deepEqual(delta.instances[0].colors,[1,.25,.5,.25]);
  f.spark.setColorAt(1,1,.25,.5,0);
  const restored=inspect(world.recover(1,1));
  assert.deepEqual(restored.instances[0].colors.filter((_,i)=>i%4===3),[0,.25,1]);
  assert.deepEqual(restored.draws,delta.draws);
  assert.ok(restored.batches>0);
});
test('ordinary alpha-group, opaque fractional alpha, shadow-casting and unnegotiated particles refuse',()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,settings);
  assert.throws(()=>createPortableWorld3D(()=>f,{...settings,composableWorld3D:false}),/composable/i);
  f.material.blending='normal';
  assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/instanc|alpha|particl/i);
  f.material.blending='additive';f.spark.castShadow=true;
  assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/shadow/i);
  f.spark.castShadow=false;f.material.depthWrite=true;
  assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/depth/i);
  f.material.depthWrite=false;
  world.encode(hud(0),new Map(),1,-1);
  f.material.alphaMode='opaque';f.material.blending='normal';f.material.depthWrite=true;f.material.opacity=1;
  assert.throws(()=>world.encode(hud(1),new Map(),1,0),/alpha/i);
  for(let i=0;i<3;i++)f.spark.setColorAt(i,1,.25,.5,1);
  const opaque=inspect(world.encode(hud(1),new Map(),1,0));
  assert.equal(opaque.instances[0].flags,1);
});
test('separate v5 capability admission guards real packets, not only declared adapter flags',async()=>{
  const f=fixture(),packetWorld=createPortableWorld3D(()=>f,settings);
  let currentWorld=packetWorld,offered;
  const open=async host=>{
    offered=host.sharedGameCapabilities;
    const engine=await createEngine({host});
    return {width:160,height:120,pages:[],world3D:currentWorld,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};
  };
  const profiles={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const old=createPortableScene({},open,'v4',profiles);
  await assert.rejects(old.start(),/particles/i);assert.ok(!offered.includes('world3d.composableParticles'));await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v5',{...profiles,composableParticles:true});
  await modern.start();assert.ok(offered.includes('world3d.composableParticles'));
  assert.equal(new DataView(modern.frame(0,1,-1)).getUint32(0,true),E3DB);
  await modern.close();
  const packet=packetWorld.encode(hud(0),new Map(),1,-1);
  currentWorld={...packetWorld,composableParticles:undefined,encode:()=>packet,recover:()=>packet};
  const guard=createPortableScene({},open,'v5',{...profiles,composableParticles:true});
  await guard.start();
  try{
    assert.throws(()=>guard.frame(0,1,-1),/particle.*packet/i);
    assert.throws(()=>guard.recoverWorldFrame(1,0),/particle.*packet/i);
  }finally{await guard.close();}
  assert.throws(()=>defineSharedGame({width:1,height:1,requires:['world3d','world3d.composableParticles'],create(){return {};}}),/requires.*composable/i);
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableParticles'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);assert.equal(report.profile.composableVersion,5);
  }
});
