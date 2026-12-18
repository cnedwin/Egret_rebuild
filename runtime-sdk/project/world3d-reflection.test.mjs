// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {encodeReflectionPlan,createWorldReflectionPlanner} from './world3d-reflection.mjs';
import {planWorldLighting} from './world3d-lighting.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createEngine} from '@egret/engine';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {Scene3D,Mesh3D,InstancedMesh3D,HeightField3D,Terrain3D,Texture3D,RenderList3D,PlanarReflection3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createDirectionalLight3D} from '@egret/engine/world3d';

const fixture = () => ({
  frameId:9,targetId:7,targetVersion:3,size:[640,360],contentFrame:9,update:true,shadows:false,
  mainCount:3,drawCount:4,viewProjection:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],eye:[2,-4,8],
  mirrorDraws:[0,3],receivers:[{index:1,strength:0.5,distortion:0.01}]
});

test('REF1 explicitly owns one mirror and references an ordered union of draws',()=>{
  const b=encodeReflectionPlan(fixture()),v=new DataView(b.buffer);
  assert.equal(Buffer.from(b.subarray(0,4)).toString(),'REF1');
  assert.equal(v.getUint32(4,true),148);
  assert.deepEqual(Array.from({length:8},(_,i)=>v.getUint32(8+i*4,true)),[7,3,640,360,9,1,3,2]);
  assert.equal(v.getUint32(40,true),1);
  assert.equal(v.getFloat32(68,true),1);
  assert.deepEqual([112,116,120].map(i=>v.getFloat32(i,true)),[2,-4,8]);
  assert.deepEqual([128,132,136].map(i=>v.getUint32(i,true)),[0,3,1]);
  assert.equal(v.getFloat32(140,true),0.5);
  assert.equal(v.getFloat32(144,true),Math.fround(0.01));
  const reuse=encodeReflectionPlan({...fixture(),frameId:10,contentFrame:9,update:false,shadows:true});
  assert.equal(new DataView(reuse.buffer).getUint32(28,true),2);
});

test('reflection rejects invalid targets, unsupported feedback and ambiguous draw ownership',()=>{
  for(const patch of [
    {size:[2049,360]}, {size:[0,1]}, {targetId:0}, {frameId:10},
    {contentFrame:8}, {update:false}, {mirrorDraws:[0,0,3]},
    {mirrorDraws:[0,1,3]}, {mirrorDraws:[0]}, {mirrorDraws:[4]},
    {receivers:[{index:3,strength:0.5,distortion:0.01}]},
    {receivers:[{index:1,strength:NaN,distortion:0.01}]},
    {receivers:[{index:1,strength:0.5,distortion:0.26}]},
    {viewProjection:[...fixture().viewProjection.slice(0,15),Infinity]},
    {receivers:[{index:1,strength:1,distortion:0},{index:1,strength:1,distortion:0}]}
  ]) assert.throws(()=>encodeReflectionPlan({...fixture(),...patch}),/reflection/i);
});

function realScene(interval=3){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:50,aspect:16/9,near:.1,far:50});
  camera.setPosition(0,3,6).lookAt(0,0,0);camera.layerMask=0xffffffff;
  const mirror=new PlanarReflection3D({width:640,height:360});mirror.toneMapping='none';mirror.layerMask=~2;
  if(interval!==null)mirror.interval=interval;
  const groundMaterial=createStandardMaterial3D();groundMaterial.reflectionMap=mirror.texture;
  groundMaterial.reflectionStrength=.36;groundMaterial.reflectionDistortion=.008;
  const ground=new Mesh3D(createBoxGeometry3D(4,.1,4),groundMaterial);ground.setPosition(0,-.06,0);scene.addChild(ground);
  const geometry=createBoxGeometry3D(.5,.5,.5),material=createStandardMaterial3D();
  function object(name,x,y,z,layer=1){const mesh=new Mesh3D(geometry,material);mesh.name=name;mesh.setPosition(x,y,z);mesh.layers=layer;scene.addChild(mesh);return mesh;}
  const shared=object('shared',0,.8,0),only=object('mirror-only',0,4,1.5),excluded=object('excluded',1,1,0,2),below=object('below',0,-2,0);
  const sun=createDirectionalLight3D();sun.castShadow=true;sun.setPosition(5,6,4);scene.addChild(sun);
  const list=new RenderList3D();list.autoInstanceThreshold=0;
  function main(){list.build(scene,camera);return {...planWorldLighting(scene,list,{mapSize:256},true),list};}
  return {scene,camera,mirror,ground,groundMaterial,shared,only,excluded,below,main,descriptor:{mirror,plane:[0,1,0,0],hidden:[ground]}};
}

test('real reflection list reuses main visible draws and appends mirror-only geometry without changing main shadow policy',()=>{
  const data=realScene(),plan=createWorldReflectionPlanner(),main=data.main();
  const next=plan({scene:data.scene,camera:data.camera,descriptor:data.descriptor,main,frameId:10});
  assert.ok(next.block);const v=new DataView(next.block.buffer);assert.equal(v.getUint32(32,true),main.items.length);
  assert.ok(next.items.some(item=>item.mesh===data.only),'a reflected-only object belongs to the same geometry union');
  const mirrorCount=v.getUint32(36,true),mirrorIndices=Array.from({length:mirrorCount},(_,i)=>v.getUint32(128+4*i,true));
  const reflected=mirrorIndices.map(index=>next.items[index].mesh);
  assert.ok(reflected.includes(data.shared));assert.ok(reflected.includes(data.only));
  assert.ok(!reflected.includes(data.ground));assert.ok(!reflected.includes(data.excluded));assert.ok(!reflected.includes(data.below));
  const extra=next.items.findIndex((item,index)=>item.mesh===data.only&&index>=main.items.length);assert.ok(extra>=main.items.length);
  const flagStart=128+new DataView(next.lighting.buffer).getUint32(4,true)*28;
  assert.equal(next.lighting[flagStart+extra]&9,0,'mirror-only draw is neither a main shadow caster nor main shadow-only');
  for(let i=0;i<main.items.length;i++)assert.equal(next.lighting[flagStart+i],main.bytes[flagStart+i]);
});

test('mirror cadence uses only acknowledged prior state, refreshes on invalidation, and recovery retains original tick',()=>{
  const data=realScene(),plan=createWorldReflectionPlanner();
  const frame=(frameId,prior,descriptor=data.descriptor)=>plan({scene:data.scene,camera:data.camera,descriptor,main:data.main(),frameId,prior});
  const flags=bytes=>new DataView(bytes.buffer).getUint32(28,true)&1;
  const content=bytes=>new DataView(bytes.buffer).getUint32(24,true);
  let first=frame(10);assert.equal(flags(first.block),1);
  let second=frame(11,first.state);assert.equal(flags(second.block),0);assert.equal(content(second.block),10);
  let third=frame(12,second.state);assert.equal(flags(third.block),0);
  assert.equal(flags(frame(13,third.state).block),1);
  assert.equal(flags(second.refreshBlock),1);assert.equal(content(second.refreshBlock),11);
  assert.equal(flags(frame(12,second.refreshState).block),0);assert.equal(content(frame(12,second.refreshState).block),11);
  assert.equal(flags(frame(11,undefined).block),1,'unacknowledged source never authorizes texture reuse');
  assert.equal(flags(frame(12,second.state,{...data.descriptor,refreshToken:1}).block),1);
  data.mirror.invalidate();
  const invalidated=frame(12,second.state);
  assert.equal(flags(invalidated.block),1);
  data.mirror.target.setSize(320,180);assert.equal(flags(frame(13,invalidated.state).block),1);
  data.groundMaterial.reflectionStrength=0;assert.equal(frame(13,third.state).block,undefined);
  data.groundMaterial.reflectionStrength=.36;assert.equal(flags(frame(14,undefined).block),1);
  assert.throws(()=>frame(15,undefined,{...data.descriptor,hidden:[]}),/hidden|receiver/);
});

test('E3D8 submits one geometry union on every reflection frame and refreshes REF1 on recovery even at equal length',()=>{
  const data=realScene();let descriptor=data.descriptor;
  const world=createPortableWorld3D(()=>({scene:data.scene,camera:data.camera,shadows:{mapSize:256},reflection:descriptor}),{
    advancedWorld3D:true,residentGeometry:true,streamGeometry:true,planarReflection:true});
  assert.equal(world.requiredPortableWorldVersion,10);
  const hud=new Uint8Array(24),view=new DataView(hud.buffer);view.setUint32(0,0x32524745,true);view.setUint32(8,960,true);view.setUint32(12,540,true);
  const frame=(id,ack,epoch=5)=>{view.setUint32(4,id,true);return world.encode(hud,new Map(),epoch,ack);};
  function inspect(bytes){
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),length=v.getUint32(16,true)>>>16,aux=bytes.length-v.getUint32(8,true)-length;
    assert.equal(v.getUint32(0,true),0x38443345);assert.equal(v.getUint32(aux,true),0x31584657);
    const blocks=new Map();for(let i=aux+16;i<aux+length;){const kind=v.getUint32(i,true),n=v.getUint32(i+4,true);blocks.set(kind,bytes.slice(i+8,i+8+n));i+=8+n;}
    const block=blocks.get(0x31464552);return {v,blocks,ref:block&&new DataView(block.buffer)};
  }
  const first=inspect(frame(0,-1));assert.equal(first.ref.getUint32(28,true)&1,1);assert.equal(first.ref.getUint32(24,true),0);
  assert.ok(first.v.getUint32(168,true)>0);
  const second=inspect(frame(1,0));assert.equal(second.ref.getUint32(28,true)&1,0);assert.equal(second.ref.getUint32(24,true),0);
  assert.equal(second.v.getUint32(168,true),0,'unchanged mirror and ordinary geometry remain resident');
  assert.equal(second.blocks.get(0x31464552).length,first.blocks.get(0x31464552).length);
  const reset=inspect(world.recover(5,1));assert.equal(reset.ref.getUint32(28,true)&1,1);assert.equal(reset.ref.getUint32(24,true),1);
  assert.equal(reset.v.getUint32(160,true)&1,1);assert.ok(reset.v.getUint32(168,true)>0);
  const third=inspect(frame(2,1));assert.equal(third.ref.getUint32(28,true)&1,0);assert.equal(third.ref.getUint32(24,true),1);
  data.groundMaterial.reflectionStrength=0;descriptor=undefined;assert.equal(inspect(frame(3,2)).ref,undefined);
  data.groundMaterial.reflectionStrength=.36;descriptor=data.descriptor;assert.equal(inspect(frame(4,3)).ref.getUint32(28,true)&1,1);
  assert.equal(inspect(frame(5,4,6)).ref.getUint32(28,true)&1,1);
  assert.throws(()=>createPortableWorld3D(()=>data,{planarReflection:true}),/advancedWorld3D/);
});


test('E3DB v6 admits ordered transparent mirror draws and refreshes the same REF1 with MAT1 intact',()=>{
  const data=realScene();data.mirror.interval=4;
  data.groundMaterial.emissiveMap=new Texture3D({width:1,height:1,data:new Uint8Array([128,128,128,255])},{flipY:false,colorSpace:'srgb'});
  data.groundMaterial.emissive.set([.1,.1,.1]);
  const geometry=createBoxGeometry3D(.3,.3,.3),instance=new InstancedMesh3D(geometry,createStandardMaterial3D(),1);
  instance.setTransformAt(0,[1,1,0]);instance.frustumCulled=false;data.scene.addChild(instance);
  const transparent=new Mesh3D(geometry,createStandardMaterial3D({alphaMode:'blend',opacity:.5,depthWrite:false}));transparent.castShadow=false;transparent.frustumCulled=false;
  transparent.setPosition(0,1,0);data.scene.addChild(transparent);
  const options={composableWorld3D:true,composableLighting:true,composableShadows:true,composablePbrMaps:true,residentGeometry:true,streamGeometry:true,skinning:true};
  const make=opt=>createPortableWorld3D(()=>({scene:data.scene,camera:data.camera,shadows:{mapSize:256},reflection:data.descriptor}),opt);
  const hud=new Uint8Array(24),h=new DataView(hud.buffer);[0x32524745,0,960,540,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));
  const pages=new Map([[data.groundMaterial.emissiveMap.source,1]]);
  assert.throws(()=>make(options).encode(hud,pages,5,-1),/reflection.*opt.in/i);
  const world=make({...options,composableReflection:true});assert.equal(world.composableReflection,true);
  function packet(id,ack){h.setUint32(4,id,true);return world.encode(hud,pages,5,ack);}
  function inspect(bytes){const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),len=v.getUint32(16,true)>>>16,aux=bytes.length-v.getUint32(8,true)-len,blocks=new Map();assert.equal(v.getUint32(0,true),0x42443345);assert.equal(v.getUint32(aux,true),0x31584657);for(let i=aux+16;i<aux+len;){const kind=v.getUint32(i,true),n=v.getUint32(i+4,true);blocks.set(kind,new DataView(bytes.buffer,bytes.byteOffset+i+8,n));i+=8+n;}return {v,blocks,ref:blocks.get(0x31464552),mat:blocks.get(0x3154414d),drawStart:aux-(v.getUint32(16,true)&65535)*132};}
  const first=inspect(packet(1,0));assert.deepEqual([...first.blocks.keys()],[0x3154494c,0x31464552,0x3154414d]);assert.equal(first.ref.getUint32(28,true)&1,1);
  assert.equal(first.mat.getUint32(4,true),first.v.getUint32(16,true)&65535);
  const mirror=Array.from({length:first.ref.getUint32(36,true)},(_,i)=>first.ref.getUint32(128+4*i,true));
  assert.ok(mirror.some(i=>first.v.getUint32(first.drawStart+132*i+128,true)===instance.id));
  const blend=mirror.map(i=>Boolean(first.v.getUint32(first.drawStart+132*i+92,true)&4));assert.equal(blend.at(-1),true);assert.equal(blend.indexOf(true),blend.findLastIndex(x=>!x)+1);
  assert.ok(mirror.some(i=>i>=first.ref.getUint32(32,true)),'mirror-only records share resident union');
  const second=inspect(packet(2,1));assert.equal(second.ref.getUint32(28,true)&1,0);assert.equal(second.ref.getUint32(24,true),1);assert.equal(second.v.getUint32(168,true),0);
  const reset=inspect(world.recover(5,2));assert.equal(reset.ref.getUint32(28,true)&1,1);assert.equal(reset.ref.getUint32(24,true),2);assert.equal(reset.mat.getUint32(4,true),second.mat.getUint32(4,true));assert.ok(reset.v.getUint32(168,true)>0);
  const third=inspect(packet(3,2));assert.equal(third.ref.getUint32(24,true),2);
  data.groundMaterial.reflectionStrength=0;assert.equal(inspect(packet(4,3)).ref,undefined);
  data.groundMaterial.reflectionStrength=.36;assert.equal(inspect(packet(5,4)).ref.getUint32(28,true)&1,1);
});


test('an E3DB v6 mirror leaves out an instanced mesh whose count draws no instance, as the main view does',()=>{
  for(const [written,drawn] of [[1,true],[3,true],[.5,false],[0,false],[-1,false],[NaN,false]]){
    const data=realScene();
    const instance=new InstancedMesh3D(createBoxGeometry3D(.3,.3,.3),createStandardMaterial3D(),1);
    instance.setTransformAt(0,[1,1,0]);instance.frustumCulled=false;instance.count=written;data.scene.addChild(instance);
    const world=createPortableWorld3D(()=>({scene:data.scene,camera:data.camera,shadows:{mapSize:256},reflection:data.descriptor}),
      {composableWorld3D:true,composableLighting:true,composableShadows:true,composablePbrMaps:true,residentGeometry:true,
        streamGeometry:true,skinning:true,composableReflection:true});
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);[0x32524745,1,960,540,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));
    const bytes=world.encode(hud,new Map(),5,-1),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const draws=v.getUint32(16,true)&65535,aux=bytes.length-v.getUint32(8,true)-(v.getUint32(16,true)>>>16);
    const named=Array.from({length:draws},(_,i)=>v.getUint32(aux-132*draws+132*i+128,true));
    assert.equal(named.includes(instance.id),drawn,String(written));
    assert.ok(Object.is(instance.count,written));
  }
});

test('v6 reflection requires its own native and adapter admission, not just a forged REF1 block',async()=>{
  const data=realScene();const base={composableWorld3D:true,composableLighting:true,composableShadows:true,residentGeometry:true,streamGeometry:true};
  const world=createPortableWorld3D(()=>({scene:data.scene,camera:data.camera,shadows:{mapSize:256},reflection:data.descriptor}),{...base,composableReflection:true});let current=world,offered;
  const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableLighting:true,composableShadows:true};
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:960,height:540,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:960,height:540,clearAlpha:0}),close:()=>engine.dispose()};};
  const old=createPortableScene({},open,'v5',config);await assert.rejects(old.start(),/composable.*reflection/i);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v6',{...config,composableReflection:true});await modern.start();assert.ok(offered.includes('world3d.composableReflection'));await modern.close();
  const hud=new Uint8Array(24),h=new DataView(hud.buffer);[0x32524745,0,960,540,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));const packet=world.encode(hud,new Map(),1,-1);
  current={...world,composableReflection:undefined,encode:()=>packet,recover:()=>packet};const forged=createPortableScene({},open,'v6',{...config,composableReflection:true});await forged.start();
  try{assert.throws(()=>forged.frame(0,1,-1),/reflection.*packet/i);}finally{await forged.close();}
  for(const target of ['android','ios','harmonyos','openharmony-api20']){const report=analyzeGameCapabilities({target,required:['world3d.composableReflection'],metafile:{inputs:{}}});assert.equal(report.admitted,true);assert.ok(report.profile.composableVersion>=6);}
});

for(const platform of ['android','ios'])test(platform+' adapts standalone REF1 cadence without changing the target or authored interval',async()=>{
  const {scene,camera,mirror,descriptor,ground,shared}=realScene(null);
  const width=640,height=360,android=platform==='android';
  // At low quality the reflected camera is far enough to choose a coarser
  // chunk. The main camera still needs the full-resolution geometry.
  const field=new HeightField3D({columns:9,rows:9,width:1,depth:1});
  const terrain=new Terrain3D(field,shared.material,{chunkCells:8,levels:3,lodDistance:10,skirtDepth:0});
  terrain.setPosition(0,1.5,0);
  scene.addChild(terrain);
  const chunk=terrain.getChildAt(0);
  chunk.frustumCulled=false;
  camera.updateViewMatrices();
  terrain.lodBias=1;terrain.update(camera);
  const coarse=chunk.geometry.id;
  terrain.lodBias=0;terrain.update(camera);
  const full=chunk.geometry.id;
  assert.notEqual(coarse,full);
  const world=createPortableWorld3D(()=>({scene,camera,reflection:descriptor}),{
    residentGeometry:true,streamGeometry:true,composableWorld3D:true,composableReflection:true});
  async function openGame(host){
    const engine=await createEngine({host});
    return {width,height,pages:[],world3D:world,
      capture:()=>engine.captureSharedFrame({width,height,clearAlpha:0}),close:()=>engine.dispose()};
  }
  let ms=1000,index=0,lastPacket;
  const bridge={projectFrameVersion:()=>8,portableWorldVersion:()=>10,worldInstancingVersion:()=>1,
    worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>20,now:()=>ms};
  const session=android?createAndroidPortableProject({width,height,openGame},bridge):createIosScene(bridge,openGame);
  function read(packet){
    const v=new DataView(packet),word=offset=>v.getUint32(offset,true);
    const aux=packet.byteLength-word(8)-(word(16)>>>16);
    assert.equal(word(0),0x42443345);
    assert.equal(word(aux),0x31584657);
    assert.equal(word(aux+16),0x31464552);
    const ref=aux+24;
    assert.equal(word(ref+8),mirror.target.id);
    assert.deepEqual([word(ref+16),word(ref+20)],[width,height]);
    return {update:word(ref+28)&1,content:word(ref+24)};
  }
  function checkTerrain(expected){
    const v=new DataView(lastPacket),word=offset=>v.getUint32(offset,true);
    const aux=lastPacket.byteLength-word(8)-(word(16)>>>16),ref=aux+24;
    const start=aux-(word(16)&65535)*132;
    const id=i=>word(start+i*132);
    const main=Array.from({length:word(ref+32)},(_,i)=>id(i));
    const reflected=Array.from({length:word(ref+36)},(_,i)=>id(word(ref+128+i*4)));
    assert.ok(main.includes(full)&&!main.includes(coarse));
    assert.ok(reflected.includes(expected));
    assert.equal(chunk.geometry.id,full);
    assert.deepEqual(terrain.chunkLevels,[0]);
  }
  function next(delta=50,previous=index-1){
    ms+=delta;
    lastPacket=session.frame(android?ms:index,1,previous);
    const frame=read(lastPacket);
    index++;
    return frame;
  }
  const sequence=(count,delta)=>Array.from({length:count},()=>next(delta).update);
  try{
    await session.start();
    if(!android)assert.ok(session.publish());
    assert.deepEqual(sequence(41),Array(41).fill(1));
    checkTerrain(full);
    assert.deepEqual(sequence(4),[0,1,0,1]);
    sequence(36);
    assert.deepEqual(sequence(4),[0,0,0,1]);
    checkTerrain(coarse);
    shared.setPosition(.1,.8,0);
    assert.deepEqual(sequence(2),[1,0],'moving content refreshes immediately');
    shared.material.touch();
    assert.deepEqual(sequence(2),[1,0]);
    ground.setScale(10,.1,10);
    assert.deepEqual(sequence(2),[1,1],'a dominant receiver stays current');
    ground.setScale(1);
    assert.deepEqual(sequence(2),[1,0]);
    camera.setPosition(.0001,3,6);
    assert.equal(next().update,1);
    camera.fov++;
    assert.equal(next().update,1);
    assert.equal(next().update,0);
    assert.deepEqual(read(session.recoverWorldFrame(1,index-1)),{update:1,content:index-1});
    assert.deepEqual(next(),{update:0,content:index-2});
    mirror.invalidate();
    assert.equal(next().update,1);
    assert.equal(next().update,0);
    descriptor.refreshToken=1;
    assert.equal(next().update,1);
    assert.equal(next().update,0);
    sequence(1250,1000/60);
    assert.deepEqual(sequence(4,1000/60),[1,1,1,1]);
    checkTerrain(full);
    assert.equal(next(50,-1).update,1);
    assert.deepEqual(sequence(84).slice(-4),[0,0,0,1]);
    const positions=shared.geometry.getAttribute('position');
    positions.data[0]*=.5;
    positions.touch();
    assert.deepEqual(sequence(2),[1,0],'stream motion refreshes without changing the geometry layout');
    assert.equal(mirror.interval,1);
    mirror.interval=1;
    assert.deepEqual(sequence(5),[1,1,1,1,1]);
    mirror.interval=3;
    assert.equal(next().update,1);
    camera.setPosition(.1,3,6);
    assert.deepEqual(sequence(3),[0,0,1]);
  }finally{
    await session.close();
    mirror.dispose();
    terrain.dispose();
    for(const mesh of [ground,shared]){mesh.geometry.dispose();mesh.material.dispose();}
  }
});
