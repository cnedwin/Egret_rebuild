// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {InstancedMesh3D,Scene3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {createEngine} from '@egret/engine';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {defineSharedGame} from './shared-game.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';

const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
const large={...base,composableLargeInstances:true};
function hud(id){
  const data=new Uint8Array(24),v=new DataView(data.buffer);
  [0x32524745,id,160,120,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));return data;
}
function fixture(){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,6);
  const geometry=createBoxGeometry3D(),material=createStandardMaterial3D();
  const add=count=>scene.addChild(new InstancedMesh3D(geometry,material,count,4));
  return {scene,camera,add};
}
function inspect(packet){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),word=o=>v.getUint32(o,true);
  const tagged=word(176),groups=[];let at=180;
  for(let i=0;i<(tagged&0x3fffffff);i++){
    const row=Array.from({length:8},(_,n)=>word(at+n*4));groups.push(row);at+=32+row[5]*64+row[7]*16;
  }
  assert.equal(at,176+word(172));return {tagged,groups,batches:word(168),bytes:packet.byteLength};
}
test('v12 large instance rows remain opt-in, bounded, incremental and fully recoverable',()=>{
  const f=fixture(),grass=f.add(15100),world=createPortableWorld3D(()=>f,large),legacy=createPortableWorld3D(()=>f,base);
  assert.throws(()=>legacy.encode(hud(0),new Map(),1,-1),/bounded active range/);
  assert.throws(()=>createPortableWorld3D(()=>f,{composableLargeInstances:true}),/composableWorld3D/);
  assert.equal(world.composableLargeInstances,true);
  const original=inspect(world.encode(hud(0),new Map(),1,-1));
  assert.equal(original.tagged,0x80000001);assert.equal(original.groups[0][2],15100);
  assert.ok(original.bytes<=2*1024*1024);
  grass.setTransformAt(15099,[.25,0,0]);
  const delta=inspect(world.encode(hud(1),new Map(),1,0));
  assert.equal(delta.batches,0);assert.equal(delta.tagged,0x80000001);
  assert.deepEqual(delta.groups[0].slice(4,6),[15099,1]);
  assert.ok(delta.bytes<4096);
  grass.setTransformAt(15099,[.5,0,0]);
  const recovered=inspect(world.recover(1,1));assert.equal(recovered.tagged,0x80000001);
  assert.deepEqual(recovered.groups[0].slice(4,6),[0,15100]);
  assert.ok(recovered.bytes<=2*1024*1024);
  f.add(9477);
  assert.throws(()=>world.encode(hud(2),new Map(),1,1),/row budget/);
  const costly=fixture(),a=costly.add(16384),b=costly.add(8192);
  a.setColorAt(0,1,1,1,1);b.setColorAt(0,1,1,1,1);
  const longHud=new Uint8Array(200000);longHud.set(hud(0));
  assert.throws(()=>createPortableWorld3D(()=>costly,large).encode(longHud,new Map(),1,-1),/packet exceeds frame budget/);
  const over=fixture();over.add(16385);
  assert.throws(()=>createPortableWorld3D(()=>over,large).encode(hud(0),new Map(),1,-1),/bounded active range/);
});
test('v12 host and explicit adapter opt-in guard forged large sidecars',async()=>{
  const f=fixture();f.add(15100);
  const adapter=createPortableWorld3D(()=>f,large),packet=adapter.encode(hud(0),new Map(),1,-1);
  let view=adapter,offered;
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:160,height:120,pages:[],world3D:view,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};};
  const profile={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const older=createPortableScene({},open,'v11',profile);
  await assert.rejects(older.start(),/large instance/i);await older.close().catch(()=>{});
  const host=createPortableScene({},open,'v12',{...profile,composableLargeInstances:true});
  await host.start();assert.ok(offered.includes('world3d.composableLargeInstances'));host.frame(0,1,-1);await host.close();
  view={...adapter,composableLargeInstances:undefined,encode:()=>packet,recover:()=>packet};
  const guard=createPortableScene({},open,'forged',{...profile,composableLargeInstances:true});
  await guard.start();try{assert.throws(()=>guard.frame(0,1,-1),/large instance.*packet/i);assert.throws(()=>guard.recoverWorldFrame(1,0),/large instance.*packet/i);}finally{await guard.close();}
  assert.throws(()=>defineSharedGame({width:1,height:1,requires:['world3d','world3d.composableLargeInstances'],create(){return {};}}),/requires.*composable/i);
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableLargeInstances'],metafile:{inputs:{}}});
    assert.ok(report.admitted,target);assert.ok(report.profile.composableVersion>=12);
  }
});

test('v12 HDR opaque instance rows need independent opt-in and retain alpha one',()=>{
  const f=fixture(),reed=f.add(15100),hdr={...large,composableHdrInstances:true};
  reed.setColorAt(15099,1.3087695,.7,.9,1);
  assert.throws(()=>createPortableWorld3D(()=>f,large).encode(hud(0),new Map(),1,-1),/color/i);
  const adapter=createPortableWorld3D(()=>f,hdr);
  assert.equal(adapter.composableHdrInstances,true);
  const original=adapter.encode(hud(0),new Map(),1,-1);
  assert.equal(inspect(original).tagged,0xc0000001);
  assert.ok(Math.abs(new DataView(original.buffer).getFloat32(212+15100*64+15099*16,true)-1.3087695)<1e-6);
  reed.setColorAt(15099,16,.7,.9,1);
  const delta=inspect(adapter.encode(hud(1),new Map(),1,0));
  assert.deepEqual(delta.groups[0].slice(6,8),[15099,1]);assert.equal(delta.batches,0);
  reed.setColorAt(15099,16,.7,.9,.999);
  assert.throws(()=>adapter.encode(hud(2),new Map(),1,1),/color/i);
  reed.setColorAt(15099,16.01,.7,.9,1);
  assert.throws(()=>adapter.encode(hud(2),new Map(),1,1),/color/i);
});

test('HDR instance negotiation is independent from the large-row profile',async()=>{
  const f=fixture(),grass=f.add(2);grass.setColorAt(0,1.5,.8,.7,1);
  const adapter=createPortableWorld3D(()=>f,{...base,composableHdrInstances:true});
  const packet=adapter.encode(hud(0),new Map(),1,-1);assert.equal(inspect(packet).tagged,0x40000001);
  let view=adapter;
  const open=async host=>{const engine=await createEngine({host});return {width:160,height:120,pages:[],world3D:view,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};};
  const profile={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const older=createPortableScene({},open,'v11',{...profile,composableLargeInstances:true});
  await assert.rejects(older.start(),/HDR instance/i);await older.close().catch(()=>{});
  view={...adapter,composableHdrInstances:undefined,encode:()=>packet,recover:()=>packet};
  const guard=createPortableScene({},open,'forged',{...profile,composableHdrInstances:true});
  await guard.start();try{assert.throws(()=>guard.frame(0,1,-1),/HDR instance.*packet/i);assert.throws(()=>guard.recoverWorldFrame(1,0),/HDR instance.*packet/i);}finally{await guard.close();}
});
