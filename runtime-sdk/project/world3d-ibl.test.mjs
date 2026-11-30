// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {CubeTexture3D,PlanarReflection3D,Mesh3D,Scene3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';

const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
function hud(id){const data=new Uint8Array(24),v=new DataView(data.buffer);[0x32524745,id,144,96,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return data;}
const face=(r,width=2,height=2)=>({width,height,data:Uint8Array.from({length:width*height*4},(_,i)=>i%4===3?255:r)});
function sceneFixture(){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5}).setPosition(0,0,6);
  const shared=face(30),faces=[shared,face(60),shared,face(90),face(120),face(150)];
  const cube=new CubeTexture3D(faces,{colorSpace:'srgb',mipmaps:true,magFilter:'linear',minFilter:'nearest'});
  scene.environment=cube;scene.environmentIntensity=.8;
  const mat=createStandardMaterial3D({environmentIntensity:2.5}),geometry=createBoxGeometry3D();
  scene.addChild(new Mesh3D(geometry,mat));
  scene.addChild(new Mesh3D(geometry,createUnlitMaterial3D()).setPosition(1.5,0,0));
  return {scene,camera,cube,faces,mat};
}
function lane(data){
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength),bytes=v.getUint32(16,true)>>>16,begin=data.byteLength-v.getUint32(8,true)-bytes;
  for(let at=begin+16;at<begin+bytes;){const kind=v.getUint32(at,true),size=v.getUint32(at+4,true);if(kind===0x314c4249)return new DataView(data.buffer,data.byteOffset+at+8,size);at+=8+size;}
}
test('real CubeTexture creates one bounded IBL lane with per-draw intensities and role-correct live pages',()=>{
  const f=sceneFixture(),registry=createNativeWorldPageRegistry();
  const pages=registry.capture(f.scene),map=new Map(pages.map(p=>[p.source,p.slot]));
  assert.equal(pages.length,5,'duplicate faces reuse the same page identity');
  assert.ok(pages.every(p=>p.worldColor&&!p.worldData));
  assert.throws(()=>createPortableWorld3D(()=>f,base).encode(hud(0),map,1,-1),/environment/i);
  const world=createPortableWorld3D(()=>f,{...base,composableIbl:true});assert.equal(world.composableIbl,true);
  const packet=world.encode(hud(0),map,1,-1),v=lane(packet);
  assert.equal(v.byteLength,60+2*8);
  assert.deepEqual([v.getUint32(0,true),v.getUint32(4,true),v.getUint32(8,true),v.getUint32(12,true),v.getUint32(16,true),v.getUint32(20,true)],[0x314c4249,76,f.cube.id,f.cube.version,2,7]);
  assert.ok(Math.abs(v.getFloat32(24,true)-.8)<1e-6);
  assert.deepEqual(Array.from({length:6},(_,i)=>v.getUint32(28+i*4,true)),f.faces.map(p=>map.get(p)));
  assert.equal(v.getUint32(52,true),2);assert.equal(v.getUint32(56,true),0);
  assert.deepEqual([v.getFloat32(60,true),v.getFloat32(68,true)].sort((a,b)=>a-b),[0,2.5]);
  f.scene.environmentIntensity=1.3;f.mat.environmentIntensity=3;
  const recovery=lane(world.recover(1,0));assert.deepEqual(new Uint8Array(recovery.buffer,recovery.byteOffset,recovery.byteLength),new Uint8Array(v.buffer,v.byteOffset,v.byteLength));
  const delta=world.encode(hud(1),map,1,0),dv=lane(delta);assert.equal(new DataView(delta.buffer).getUint32(168,true),0);
  assert.ok(Math.abs(dv.getFloat32(24,true)-1.3)<1e-6);
  f.scene.environment=undefined;assert.equal(lane(world.encode(hud(2),map,1,1)),undefined);
  assert.equal(registry.capture(f.scene).length,0);
  registry.dispose();
});
test('IBL refuses invalid faces/samplers/role/limits and binds exact page mutations',()=>{
  const f=sceneFixture(),registry=createNativeWorldPageRegistry(),world=createPortableWorld3D(()=>f,{...base,composableIbl:true});
  const map=()=>new Map(registry.capture(f.scene).map(p=>[p.source,p.slot]));
  const m=map(),old=registry.pages;
  f.faces[0].data[0]=31;f.cube.touch();
  const next=registry.capture(f.scene);assert.notEqual(next.find(p=>p.source===f.faces[0]),old.find(p=>p.source===f.faces[0]));
  assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/live page/i);
  f.cube.wrapS='repeat';assert.throws(()=>registry.capture(f.scene),/cube sampler/i);f.cube.wrapS='clamp';
  f.cube.colorSpace='linear';const data=map();assert.ok(registry.pages.every(p=>p.worldData&&!p.worldColor));assert.throws(()=>world.encode(hud(0),new Map(),1,-1,new Map()),/live page/i);
  const good=world.encode(hud(0),m,1,-1,data);assert.equal(lane(good).getUint32(20,true)&1,0);
  f.scene.environmentIntensity=Infinity;assert.throws(()=>world.encode(hud(1),m,1,0,data),/intensity/i);f.scene.environmentIntensity=1;
  f.mat.environmentIntensity=17;assert.throws(()=>world.encode(hud(1),m,1,0,data),/intensity/i);f.mat.environmentIntensity=1;
  f.scene.environment=new CubeTexture3D(Array(6).fill(face(30,2,1)));assert.throws(()=>registry.capture(f.scene),/square/i);
  f.scene.environment=new CubeTexture3D(Array(6).fill(face(30,3,3)));assert.throws(()=>registry.capture(f.scene),/power-of-two/i);
  registry.dispose();
});

test('declared reflector suppresses IBL specular even when its current strength is zero',()=>{
  const f=sceneFixture(),mirror=new PlanarReflection3D({width:64,height:64}),registry=createNativeWorldPageRegistry();
  f.mat.reflectionMap=mirror.texture;f.mat.reflectionStrength=0;
  const pages=new Map(registry.capture(f.scene).map(p=>[p.source,p.slot]));
  const world=createPortableWorld3D(()=>f,{...base,composableIbl:true,composableReflection:true});
  const descriptor=lane(world.encode(hud(0),pages,1,-1));
  const rows=Array.from({length:2},(_,i)=>[descriptor.getFloat32(60+8*i,true),descriptor.getUint32(64+8*i,true)]);
  assert.deepEqual(rows.sort((a,b)=>a[0]-b[0]),[[0,0],[2.5,1]]);
  registry.dispose();mirror.dispose();
});
