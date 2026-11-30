// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeWorldPost } from './world3d-post.mjs';

test('PST1 is an explicit bounded scene-linear post contract',()=>{
  const bytes=encodeWorldPost({exposure:1.1,bloom:{threshold:1.42,knee:.36,intensity:.18,levels:6},
    fxaa:true,vignette:.35,brightness:1,contrast:1.13,saturation:.94});
  const v=new DataView(bytes.buffer);
  assert.equal(bytes.length,48);assert.equal(Buffer.from(bytes.subarray(0,4)).toString(),'PST1');
  assert.deepEqual([v.getUint32(4,true),v.getUint32(8,true),v.getUint32(12,true)],[3,6,0]);
  assert.deepEqual(Array.from({length:8},(_,i)=>v.getFloat32(16+i*4,true)),
    [1.1,1.42,.36,.18,.35,1,1.13,.94].map(Math.fround));
  const plain=new DataView(encodeWorldPost({}).buffer);
  assert.deepEqual([plain.getUint32(4,true),plain.getUint32(8,true)],[0,0]);
  assert.deepEqual(Array.from({length:8},(_,i)=>plain.getFloat32(16+i*4,true)),[1,0,0,0,0,1,1,1]);
});
test('post options reject unknowns, unbounded levels and non-finite controls',()=>{
  for(const value of [
    {exposure:Infinity},{contrast:2.1},{vignette:-.1},{fxaa:'yes'},{gamma:2.2},
    {bloom:{levels:7}},{bloom:{levels:0}},{bloom:{threshold:-1}},
    {bloom:{knee:8}},{bloom:{knee:1.1}},{bloom:{intensity:9}},{bloom:{unknown:1}},
    {brightness:NaN},{saturation:-1},{bloom:null}
  ])assert.throws(()=>encodeWorldPost(value),/Native World3D post/);
});

// The actual resident adapter composes post state alongside the existing frame
// and captures recovery bytes rather than re-reading mutable effect settings.
test('resident E3DB post lane opt-in and exact recovery',async()=>{
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {Scene3D,Mesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D}=await import('@egret/engine/world3d');
  const scene=new Scene3D(); scene.background=[.1,.2,.3];
  const camera=createPerspectiveCamera3D({aspect:1.5});camera.setPosition(0,0,4).lookAt(0,0,0);
  scene.addChild(new Mesh3D(createBoxGeometry3D(),createUnlitMaterial3D({color:[1,.5,0]})));
  let post={exposure:1.25,bloom:{levels:3}};
  const options={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
  const callback=()=>({scene,camera,post});
  const hud=new Uint8Array(24),h=new DataView(hud.buffer);
  [0x32524745,1,144,96,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));
  assert.throws(()=>createPortableWorld3D(callback,options).encode(hud,new Map(),1,0),/post opt-in/);
  const world=createPortableWorld3D(callback,{...options,composablePost:true});
  const packet=world.encode(hud,new Map(),1,0);
  const lane=bytes=>{
    let v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const offset=bytes.length-v.getUint32(8,true)-(v.getUint32(16,true)>>>16);
    assert.equal(v.getUint32(offset,true),0x31584657);
    assert.equal(v.getUint32(offset+16,true),0x31545350);
    return bytes.slice(offset+24,offset+72);
  };
  assert.deepEqual(lane(packet),encodeWorldPost(post));
  h.setUint32(4,2,true);post={exposure:2};
  const second=world.encode(hud,new Map(),1,1);post={exposure:.5};
  assert.deepEqual(lane(world.recover(1,2)),lane(second));
  assert.equal(new DataView(second.buffer).getUint32(168,true),0);
});

test('post capability must be independently negotiated and declared by the adapter',async()=>{
  const {createEngine}=await import('@egret/engine');
  const {createPortableScene}=await import('./portable-scene.mjs');
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {Scene3D,Mesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D}=await import('@egret/engine/world3d');
  const scene=new Scene3D();scene.background=[0,0,0];
  const camera=createPerspectiveCamera3D();camera.setPosition(0,0,4).lookAt(0,0,0);
  scene.addChild(new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D()));
  const world=createPortableWorld3D(()=>({scene,camera,post:{}}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composablePost:true});
  let current=world,offered;
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});
    return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
  const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const old=createPortableScene({},open,'v6',config);
  await assert.rejects(old.start(),/composable post/i);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v7',{...config,composablePost:true});
  await modern.start();assert.ok(offered.includes('world3d.composablePost'));await modern.close();
  const hud=new Uint8Array(24),v=new DataView(hud.buffer);[0x32524745,0,144,96,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));
  const packet=world.encode(hud,new Map(),1,-1);
  current={...world,composablePost:undefined,encode:()=>packet,recover:()=>packet};
  const forged=createPortableScene({},open,'v7',{...config,composablePost:true});await forged.start();
  try{assert.throws(()=>forged.frame(0,1,-1),/post packet/);}finally{await forged.close();}
});
