// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {InstancedMesh3D,Mesh3D,Scene3D,Texture3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createUnlitMaterial3D,createDirectionalLight3D,createPointLight3D,createCustomShader3D} from '@egret/engine/world3d';
import {createPortableWorld3D,loadPortableGlb,prepareNativeWorldPrograms} from './portable-world3d.mjs';
import {makePennantGlb} from '../examples/portable-skin/source.mjs';
import {preparePortableGlb} from './prepare-portable-glb.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createEngine} from '@egret/engine';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createComposableGlslRegistry} from './world3d-glsl-hooks.mjs';

const E3DB=0x42443345;
const options={composableWorld3D:true,instancing:true,transparentMaterials:true,residentGeometry:true,streamGeometry:true};
const mode={mask:8,unlit:16,additive:32,blend:4};
test('native program preparation is an independently negotiated host action',async()=>{
  const missing={sharedGameCapabilities:[],host:{call(){throw Error('must not call old host');}}};
  await assert.rejects(prepareNativeWorldPrograms(missing),/prewarm/);
  const calls=[],signal=new AbortController().signal;
  const host={sharedGameCapabilities:['world3d.nativeProgramPrewarm'],host:{async call(action,data,received){calls.push([action,data,received]);return {preparedPrograms:8};}}};
  assert.deepEqual(await prepareNativeWorldPrograms(host,undefined,{signal}),{preparedPrograms:8});
  assert.deepEqual(calls,[['egret.prepareWorldPrograms',{catalog:''},signal]]);
  const fixture=[{shader:createCustomShader3D({key:'warm-test',glsl:'vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}'}),variants:[0]}];
  const inherited=Object.getOwnPropertyDescriptor(Uint8Array.prototype,'toBase64');
  try{
    Object.defineProperty(Uint8Array.prototype,'toBase64',{value:undefined,configurable:true});
    await prepareNativeWorldPrograms(host,fixture);
    assert.deepEqual(new Uint8Array(Buffer.from(calls.at(-1)[1].catalog,'base64')),createComposableGlslRegistry(fixture).catalog());
  }finally{if(inherited)Object.defineProperty(Uint8Array.prototype,'toBase64',inherited);else delete Uint8Array.prototype.toBase64;}
  host.host.call=async()=>({preparedPrograms:0});await assert.rejects(prepareNativeWorldPrograms(host),/Invalid native program preparation/);
});
function hud(id,magic=0x32524745) {
  const data=new Uint8Array(24),v=new DataView(data.buffer);
  [magic,id,160,120,0,0].forEach((word,index)=>v.setUint32(4*index,word,true));
  return data;
}
function fixture() {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,6);
  const instances=new InstancedMesh3D(createBoxGeometry3D(),createStandardMaterial3D(),2);
  instances.setTransformAt(0,[-1,0,0]);instances.setTransformAt(1,[1,0,0]);
  const map=new Texture3D({width:1,height:1,data:new Uint8Array([255,255,255,64])},{flipY:false});
  const cutout=new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D({map,alphaMode:'mask',alphaCutoff:.5})).setPosition(0,-1,0);
  const unlit=new Mesh3D(createBoxGeometry3D(),createUnlitMaterial3D()).setPosition(0,1,0);
  const normal=new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D({alphaMode:'blend',opacity:.5})).setPosition(0,0,-2);
  const add=new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D({alphaMode:'blend',opacity:.25,blending:'additive'})).setPosition(0,0,2);
  normal.castShadow=add.castShadow=false;
  for(const object of [add,instances,cutout,normal,unlit]) scene.addChild(object);
  return {scene,camera,instances,cutout,unlit,normal,add,pages:new Map([[map.source,7]])};
}
function frame(data) {
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength),u=at=>v.getUint32(at,true);
  assert.equal(u(0),E3DB);
  const count=u(16)&0xffff,aux=u(16)>>>16,at=data.length-u(8)-aux-count*132;
  assert.equal(aux,0);
  return {groups:u(176),base:u(164),batches:u(168),draws:Array.from({length:count},(_,i)=>{
    const p=at+i*132;return {id:u(p),flags:u(p+92),group:u(p+128)};
  })};
}
test('composable stream preserves cutout, unlit, additive, alpha blend and instance lanes in one immutable tick',()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,options);
  assert.equal(world.composableWorld3D,true);
  const encode=(id,prior)=>frame(world.encode(hud(id),f.pages,1,prior));
  const first=encode(0,-1),draw=id=>first.draws.find(x=>x.id===id);
  assert.equal(first.groups,1);
  assert.equal(draw(f.instances.geometry.id).group,f.instances.id);
  assert.equal(draw(f.cutout.geometry.id).flags>>>0,0x80000008);
  assert.equal(draw(f.unlit.geometry.id).flags,mode.unlit);
  assert.equal(draw(f.normal.geometry.id).flags>>>0,0x80000004);
  assert.equal(draw(f.add.geometry.id).flags>>>0,0x40000024);
  assert.deepEqual(first.draws.slice(-2).map(x=>x.id),[f.normal.geometry.id,f.add.geometry.id]);
  const second=encode(1,0);
  assert.equal(second.batches,0);
  f.cutout.material.alphaCutoff=.9;
  assert.deepEqual(frame(world.recover(1,1)).draws,second.draws);
  assert.equal(frame(world.recover(1,1)).batches,1);
});
test('composable host admission is explicit and source capabilities do not disguise legacy engines',async()=>{
  const world={composableWorld3D:true,instancing:true,transparentMaterials:true,encode:()=>hud(0),recover:()=>hud(0),geometryBatch:()=>new Uint8Array(24)};
  const open=async host=>{
    const engine=await createEngine({host});
    return {width:160,height:120,pages:[],world3D:world,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};
  };
  const old=createPortableScene({},open,'Old',{advanced2D:true,instancedWorld3D:true,mixedWorld3D:true});
  await assert.rejects(old.start(),/composable/i);await old.close().catch(()=>{});
  const admitted=createPortableScene({},open,'New',{advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true});
  await admitted.start();
  try{
    assert.throws(()=>admitted.frame(0,1,-1),/composable/i);
    // A signature alone cannot bypass the new bounded instance/draw scan.
    const malformed=hud(0);new DataView(malformed.buffer).setUint32(0,E3DB,true);world.encode=()=>malformed;
    assert.throws(()=>admitted.frame(0,1,-1),/invalid.*instance packet/i);
    const empty=createPortableWorld3D(()=>({scene:new Scene3D(),camera:createPerspectiveCamera3D()}),options);
    const bytes=empty.encode(hud(0),new Map(),1,-1);world.encode=world.recover=()=>bytes;
    assert.equal(new DataView(admitted.frame(0,1,-1)).getUint32(0,true),E3DB);
    assert.equal(new DataView(admitted.recoverWorldFrame(1,0)).getUint32(0,true),E3DB);
  }finally{await admitted.close();}
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composable'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);
  }
});
test('legacy mixed profiles still reject extended modes, and E3DB refuses ambiguous alpha combinations',()=>{
  const f=fixture();
  const old=createPortableWorld3D(()=>f,{...options,composableWorld3D:false});
  assert.throws(()=>old.encode(hud(0,0x32524745),f.pages,1,-1),/unsupported|material/);
  const world=createPortableWorld3D(()=>f,options);
  f.cutout.material.opacity=.5;
  assert.throws(()=>world.encode(hud(0),f.pages,1,-1),/material|mask/);
  f.cutout.material.opacity=1;
  f.add.material.alphaMode='opaque';f.add.material.depthWrite=true;f.add.material.opacity=1;
  assert.throws(()=>world.encode(hud(0),f.pages,1,-1),/material|additive/);
});

test('composable frames fold ordinary opaque instances without changing legacy draws',()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
  const geometry=createBoxGeometry3D(),material=createStandardMaterial3D();
  for(let i=0;i<8;i++) scene.addChild(new Mesh3D(geometry,material).setPosition((i%4-1.5)*.6,(Math.floor(i/4)-.5)*.6,0));
  const view=()=>({scene,camera});
  const world=createPortableWorld3D(view,options);
  const first=frame(world.encode(hud(0),new Map(),1,-1));
  assert.equal(first.groups,1);assert.equal(first.draws.length,1);assert.notEqual(first.draws[0].group,0);
  const second=frame(world.encode(hud(1),new Map(),1,0));
  assert.equal(second.draws[0].group,first.draws[0].group);assert.equal(second.batches,0);
  const legacy=createPortableWorld3D(view,{...options,composableWorld3D:false});
  const old=legacy.encode(hud(0,0x32524745),new Map(),1,-1);
  assert.equal(new DataView(old.buffer).getUint32(16,true)&0xffff,8);
});

test('ordinary bone palettes and retained instance geometry can coexist, without skinned instance groups',async()=>{
  const packed=preparePortableGlb(makePennantGlb());
  const asset=await loadPortableGlb({async *readChunks(){yield packed;}},'pennant.egret-model');
  try {
    const f=fixture();f.scene.addChild(asset.scene);
    for(const page of asset.pages)f.pages.set(page.source,page.slot);
    const world=createPortableWorld3D(()=>f,{...options,skinning:true});
    const first=world.encode(hud(0),f.pages,1,-1),v=new DataView(first.buffer);
    const drawCount=v.getUint32(16,true)&0xffff,offset=first.length-v.getUint32(8,true)-drawCount*132;
    const draws=Array.from({length:drawCount},(_,i)=>[v.getUint32(offset+i*132+104,true),v.getUint32(offset+i*132+128,true)]);
    assert.ok(draws.some(([palette,group])=>palette>0 && group===0));assert.ok(draws.some(([palette,group])=>palette===0 && group>0));
    const legacy=createPortableWorld3D(()=>f,options);
    assert.throws(()=>legacy.encode(hud(0),f.pages,1,-1),/explicit profile/);
  }finally {asset.dispose();}
});

test('composable lighting v2 retains bounded fill, point and per-draw fog beside the material lanes',()=>{
  const f=fixture(), scene=f.scene;
  const sun=createDirectionalLight3D({intensity:2});
  const fill=createDirectionalLight3D({color:[.5,.25,.75],intensity:2});
  scene.addChild(sun);scene.addChild(fill);
  scene.addChild(createPointLight3D({color:[1,.5,.25],intensity:4,range:8}).setPosition(2,1,3));
  scene.fog={kind:'exponential',density:.02,color:[.1,.2,.3]};
  f.unlit.material.fog=false;
  const v1=createPortableWorld3D(()=>f,options);
  assert.throws(()=>v1.encode(hud(0),f.pages,1,-1),/lighting/);
  assert.throws(()=>createPortableWorld3D(()=>f,{...options,composableWorld3D:false,composableLighting:true}),/composable/i);
  assert.throws(()=>createPortableWorld3D(()=>f,{...options,composableLighting:1}),/boolean/i);
  const world=createPortableWorld3D(()=>f,{...options,composableLighting:true});
  assert.equal(world.composableLighting,true);
  function lightPacket(data){
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength),word=at=>view.getUint32(at,true);
    assert.equal(word(0),E3DB);
    const size=word(16)>>>16,count=word(16)&0xffff;
    const start=data.length-word(8)-size,drawAt=start-count*132;
    const policies=new Map(Array.from({length:count},(_,i)=>[
      word(drawAt+i*132),view.getUint8(start+156+i)
    ]));
    return {data:data.slice(start,start+size),policies,view:new DataView(data.buffer,data.byteOffset+start,size),batches:word(168)};
  }
  const first=lightPacket(world.encode(hud(0),f.pages,1,-1));
  assert.equal(first.view.getUint32(0,true),0x3154494c);
  assert.equal(first.view.getUint32(4,true),1);
  assert.equal(first.view.getUint32(8,true),0);
  assert.equal(first.view.getFloat32(12,true),Math.fround(.02));
  assert.deepEqual([116,120,124].map(at=>first.view.getFloat32(at,true)),[1,.5,1.5]);
  assert.deepEqual([128,132,136,140,144,148,152].map(at=>first.view.getFloat32(at,true)),[2,1,3,8,4,2,1]);
  assert.equal(first.policies.get(f.instances.geometry.id),4);
  assert.equal(first.policies.get(f.unlit.geometry.id),0);
  const delta=lightPacket(world.encode(hud(1),f.pages,1,0));
  assert.equal(delta.batches,0);
  scene.fog.density=.4;fill.intensity=1;
  const recovered=lightPacket(world.recover(1,1));
  assert.deepEqual(recovered.data,delta.data);
  assert.ok(recovered.batches>0);
  sun.castShadow=true;f.instances.castShadow=true;f.shadows={mapSize:1024};
  assert.throws(()=>world.encode(hud(2),f.pages,1,1),/shadow/i);
});

test('composable v1 and v2 host negotiation does not silently advertise or accept lighting',async()=>{
  const f=fixture();
  f.scene.fog={kind:'exponential',density:.02,color:[.1,.2,.3]};
  const world=createPortableWorld3D(()=>f,{...options,composableLighting:true});
  let offered,currentWorld=world;
  const open=async host=>{
    offered=host.sharedGameCapabilities;
    const engine=await createEngine({host});
    return {width:160,height:120,pages:[],world3D:currentWorld,capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};
  };
  const profiles={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const old=createPortableScene({},open,'V1',profiles);
  await assert.rejects(old.start(),/composable lighting/i);
  assert.ok(!offered.includes('world3d.composableLighting'));
  await old.close().catch(()=>{});
  const v2=createPortableScene({},open,'V2',{...profiles,composableLighting:true});
  await v2.start();
  assert.ok(offered.includes('world3d.composableLighting'));
  await v2.close();
  // Header-only negotiation must refuse an actual encoded LIT1 packet when
  // the adapter did not select that lane, even if the host supports v2.
  const packet=world.encode(hud(0),f.pages,1,-1);
  currentWorld={...world,composableLighting:undefined,encode:()=>packet,recover:()=>packet};
  const guard=createPortableScene({},open,'V2',{...profiles,composableLighting:true});
  await guard.start();
  try{
    assert.throws(()=>guard.frame(0,1,-1),/composable lighting packet/i);
    assert.throws(()=>guard.recoverWorldFrame(1,0),/composable lighting packet/i);
  }finally{await guard.close();}
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableLighting'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);
    assert.ok(report.profile.composableVersion>=3);
  }
});
