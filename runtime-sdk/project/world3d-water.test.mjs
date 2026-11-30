// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene3D,Water3D,Mesh3D,createBoxGeometry3D,createStandardMaterial3D,createPerspectiveCamera3D,createCustomShader3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createEngine} from '@egret/engine';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';
import {createFogSkyProbeScenario} from './world3d-fog-sky-probe.mjs';

const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableReflection:true};
function hud(id){const b=new Uint8Array(24),v=new DataView(b.buffer);[0x32524745,id,320,192,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));return b;}
function blocks(packet){const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-n;
  const out=new Map();if(!n)return out;assert.equal(v.getUint32(start,true),0x31584657);for(let at=start+16;at<start+n;){const k=v.getUint32(at,true),s=v.getUint32(at+4,true);out.set(k,packet.slice(at+8,at+8+s));at+=8+s;}return out;}
function setup(){const scene=new Scene3D(),camera=createPerspectiveCamera3D({near:.3,far:80});camera.setPosition(0,3,6).lookAt(0,0,0);
 const bottom=new Mesh3D(createBoxGeometry3D({width:8,height:.1,depth:8}),createStandardMaterial3D()).setPosition(0,-.25,0);bottom.castShadow=false;scene.addChild(bottom);
 const water=new Water3D({width:6,depth:6,segments:4,color:0x3f9fb8,deepColor:0x1f5f7a,amplitude:.06,wavelength:7,clarity:.7,reflectionSize:64});water.material.reflectionDistortion=.02;water.reflection.interval=3;water.reflection.shadows=false;scene.addChild(water);water.time=2.25;
 return {scene,camera,water,current:()=>({scene,camera,reflection:{mirror:water.reflection,plane:[0,1,0,0],hidden:[water]}})};}

test('typed water packet preserves the built-in wave, transmission, depth and inherited mirror settings',()=>{
 const {scene,water,current}=setup();const old=createPortableWorld3D(current,base);assert.throws(()=>old.encode(hud(0),new Map(),1,-1));
 const native=createPortableWorld3D(current,{...base,composableWater:true});assert.equal(native.composableWater,true);
 const first=native.encode(hud(0),new Map(),1,-1),lane=blocks(first).get(0x31544157);assert(lane,'typed WAT1 block');const v=new DataView(lane.buffer);assert.equal(v.getUint32(8,true),1);assert.equal(v.getUint32(12,true),1);assert.equal(v.getUint32(16,true),1);assert.equal(v.getFloat32(24,true),1);assert.equal(v.getUint32(160,true),1);assert.equal(v.getFloat32(164,true),Math.fround(.7));assert.equal(v.getFloat32(168,true),Math.fround(1.33));assert.equal(v.getFloat32(172,true),.5);assert.equal(v.getFloat32(176,true),6);assert.equal(v.getFloat32(180,true),1);assert.equal(v.getFloat32(196,true),2.25);
 water.time=3.5;assert.deepEqual(blocks(native.recover(1,0)).get(0x31544157),lane);const next=native.encode(hud(1),new Map(),1,0);assert.equal(new DataView(blocks(next).get(0x31544157).buffer).getFloat32(196,true),3.5);
 assert.equal(new DataView(blocks(next).get(0x31464552).buffer).getUint32(28,true)&1,0);water.reflection.toneMapping='none';const changed=native.encode(hud(2),new Map(),1,1);assert.equal(new DataView(blocks(changed).get(0x31464552).buffer).getUint32(28,true)&1,1);water.reflection.dispose();
});

test('generic custom source or malformed water uniforms never gain scene resources from a water key',()=>{
 const {water,current}=setup();const native=createPortableWorld3D(current,{...base,composableWater:true});water.material.shader.uniforms[2]=0;
 assert.throws(()=>native.encode(hud(0),new Map(),1,-1),/water/i);water.material.shader.uniforms[2]=7;
 water.material.shader=createCustomShader3D({key:'world3d-water',glsl:'vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}'});
 assert.throws(()=>native.encode(hud(0),new Map(),1,-1),/water|unsupported Standard/i);water.reflection.dispose();
});

test('water, linear fog and shared cube sky retain their ordered lanes in one recovery frame',()=>{
 const {scene,water,camera,current}=setup();const skies=createFogSkyProbeScenario();const cube=skies.scene.environment;
 scene.environment=scene.background=cube;scene.fog={kind:'linear',near:1,far:16,color:[.07,.21,.5]};
 const registry=createNativeWorldPageRegistry();registry.capture(scene);
 const native=createPortableWorld3D(current,{...base,composableLighting:true,composableIbl:true,composableLinearFog:true,composableSkyCube:true,composableWater:true});
 const pages=registry.capture(scene),colorPages=new Map(),dataPages=new Map();
 for(const page of pages)(page.worldData?dataPages:colorPages).set(page.source,page.slot);
 const first=native.encode(hud(0),colorPages,1,-1,dataPages);
 const lane=blocks(first);
 assert.deepEqual([...lane.keys()].slice(-4),[0x314c4249,0x32474f46,0x31594b53,0x31544157]);
 const recovery=blocks(native.recover(1,0));
 for(const kind of [0x314c4249,0x32474f46,0x31594b53,0x31544157])assert.deepEqual(recovery.get(kind),lane.get(kind));
 registry.dispose();water.reflection.dispose();skies.close();
});

test('actual iOS water host requires explicit readable post target, rejects direct LDR before native submission',async()=>{
  const {water,current}=setup();
  const options={...base,composableWater:true,composablePost:true};
  const direct=createPortableWorld3D(current,options),hdr=createPortableWorld3D(()=>({...current(),post:{}}),options);
  const bridge={worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>19};
  let selected=direct;
  const open=async host=>{
    assert.ok(host.sharedGameCapabilities.includes('world3d.composableWater'));
    const engine=await createEngine({host});
    return {width:320,height:192,pages:[],world3D:selected,
      capture:()=>engine.captureSharedFrame({width:320,height:192,clearAlpha:0}),
      close:()=>engine.dispose()};
  };
  const refused=createIosScene(bridge,open);
  await refused.start();assert.throws(()=>refused.frame(0,1,-1),/water requires a post target/i);await refused.close();
  selected=hdr;const player=createIosScene(bridge,open);await player.start();
  try{assert.ok(blocks(new Uint8Array(player.frame(0,1,-1))).has(0x31544157));}
  finally{await player.close();water.reflection.dispose();}
});
