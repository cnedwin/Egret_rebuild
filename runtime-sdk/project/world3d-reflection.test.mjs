// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {encodeReflectionPlan,createWorldReflectionPlanner} from './world3d-reflection.mjs';
import {planWorldLighting} from './world3d-lighting.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {Scene3D,Mesh3D,RenderList3D,PlanarReflection3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createDirectionalLight3D} from '@egret/engine/world3d';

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

function realScene(){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:50,aspect:16/9,near:.1,far:50});
  camera.setPosition(0,3,6).lookAt(0,0,0);camera.layerMask=0xffffffff;
  const mirror=new PlanarReflection3D({width:640,height:360});mirror.toneMapping='none';mirror.interval=3;mirror.layerMask=~2;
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
  data.mirror.target.setSize(320,180);assert.equal(flags(frame(12,second.state).block),1);
  assert.equal(flags(frame(12,second.state,{...data.descriptor,refreshToken:1}).block),1);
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
