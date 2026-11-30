// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene3D,Mesh3D,PlanarReflection3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createPointLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {defineSharedGame} from './shared-game.mjs';
import {createEngine} from '@egret/engine';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
const base={composableWorld3D:true,composableLighting:true,residentGeometry:true,streamGeometry:true};
const settings={...base,composableTiledLights:true};
function hud(id){const a=new Uint8Array(24),v=new DataView(a.buffer);[0x32524745,id,144,96,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));return a;}
function fixture(){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,far:40}).setPosition(0,0,6);
  const mesh=scene.addChild(new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D()));
  const selected=[];for(let i=0;i<8;i++)selected.push(scene.addChild(createPointLight3D({range:.1,intensity:1})).setPosition(0,0,6));
  const extra=scene.addChild(createPointLight3D({range:3,intensity:4,color:[1,.5,0]})).setPosition(0,0,2);
  return {scene,camera,mesh,selected,extra};
}
function blocks(packet){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),count=v.getUint32(16,true)>>>16;
  const start=packet.length-v.getUint32(8,true)-count,b=packet.subarray(start,start+count);
  if(Buffer.from(b.subarray(0,4)).toString()==='LIT1')return new Map([['LIT1',b]]);
  assert.equal(Buffer.from(b.subarray(0,4)).toString(),'WFX1');
  const result=new Map();for(let at=start+16;at<start+count;){const key=Buffer.from(packet.subarray(at,at+4)).toString(),size=v.getUint32(at+4,true);result.set(key,packet.subarray(at+8,at+8+size));at+=8+size;}
  return result;
}
function words(buffer,n){const v=new DataView(buffer.buffer,buffer.byteOffset,buffer.length);return Array.from({length:n},(_,i)=>v.getUint32(i*4,true));}
function floats(buffer,at,n){const v=new DataView(buffer.buffer,buffer.byteOffset,buffer.length);return Array.from({length:n},(_,i)=>v.getFloat32(at+i*4,true));}
test('the ninth point light uses a bounded typed lane and recovery preserves its actual tick',()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,settings);
  assert.throws(()=>createPortableWorld3D(()=>f,base).encode(hud(0),new Map(),1,-1),/unsupported lights/i);
  assert.throws(()=>createPortableWorld3D(()=>f,{...settings,composableLighting:false}),/requires.*Lighting/i);
  const a=blocks(world.encode(hud(0),new Map(),1,-1));
  assert.equal(words(a.get('LIT1'),2)[1],8);
  assert.deepEqual(words(a.get('TIL1'),5).slice(1),[1,0,0,0]);
  assert.deepEqual(floats(a.get('TIL1'),20,7),[0,0,2,3,4,2,0]);
  f.extra.intensity=8;const b=blocks(world.encode(hud(1),new Map(),1,0));
  f.extra.intensity=16;assert.deepEqual(blocks(world.recover(1,1)).get('TIL1'),b.get('TIL1'));
  for(const p of f.selected)p.visible=false;
  const small=blocks(world.encode(hud(2),new Map(),1,1));assert.equal(small.has('TIL1'),false);assert.equal(words(small.get('LIT1'),2)[1],1);
  for(const p of f.selected)p.visible=true;f.extra.range=1e-46;
  assert.throws(()=>world.encode(hud(3),new Map(),1,2),/range/i);
  f.extra.range=3;f.extra.castShadow=true;
  assert.throws(()=>world.encode(hud(3),new Map(),1,2),/shadow/i);
});
test('reflection point selection can differ from the main view without replaying the geometry',()=>{
  const f=fixture();f.camera.setPosition(0,3,6).lookAt(0,0,0);for(const light of f.selected)light.setPosition(0,3,6);
  const mirror=new PlanarReflection3D({width:128,height:64});mirror.toneMapping='none';
  const material=createStandardMaterial3D();material.reflectionMap=mirror.texture;material.reflectionStrength=.5;
  const ground=f.scene.addChild(new Mesh3D(createBoxGeometry3D(4,.1,4),material)).setPosition(0,-.06,0);
  f.extra.setPosition(0,-3,6);f.extra.range=.1;
  const view=()=>({...f,reflection:{mirror,plane:[0,1,0,0],hidden:[ground]}});
  const world=createPortableWorld3D(view,{...settings,composableReflection:true});
  const result=blocks(world.encode(hud(0),new Map(),1,-1));assert.ok(result.has('REF1'));
  const t=result.get('TIL1');assert.deepEqual(words(t,5).slice(1),[1,1,8,1]);
  assert.deepEqual(floats(t,20,3),[0,-3,6]);
  assert.ok(Array.from({length:8},(_,i)=>floats(t,48+28*i,3)).some(p=>p[1]===-3));
});
test('native host and explicit shared game declaration independently gate TIL1',async()=>{
 const f=fixture(),source=createPortableWorld3D(()=>f,settings);let world=source,offered;
 const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:world,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
 const profiles={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableLighting:true};
 const old=createPortableScene({},open,'v9',profiles);await assert.rejects(old.start(),/tiled/i);assert.ok(!offered.includes('world3d.composableTiledLights'));await old.close().catch(()=>{});
 const newer=createPortableScene({},open,'v10',{...profiles,composableTiledLights:true});await newer.start();assert.ok(offered.includes('world3d.composableTiledLights'));newer.frame(0,1,-1);await newer.close();
 const packet=source.encode(hud(0),new Map(),1,-1);world={...source,composableTiledLights:undefined,encode:()=>packet,recover:()=>packet};
 const forged=createPortableScene({},open,'v10',{...profiles,composableTiledLights:true});await forged.start();try{assert.throws(()=>forged.frame(0,1,-1),/tiled.*packet/i);assert.throws(()=>forged.recoverWorldFrame(1,0),/tiled.*packet/i);}finally{await forged.close();}
 assert.throws(()=>defineSharedGame({width:1,height:1,requires:['world3d','world3d.composable','world3d.composableTiledLights'],create(){return {};}}),/requires.*Lighting/i);
 for(const target of ['android','ios','harmonyos','openharmony-api20'])assert.ok(analyzeGameCapabilities({target,required:['world3d.composableTiledLights'],metafile:{inputs:{}}}).admitted);
});
