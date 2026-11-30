// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene3D,InstancedMesh3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createDirectionalLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createEngine} from '@egret/engine';
const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
const E3DB=0x42443345,WFX1=0x31584657,LIT1=0x3154494c,MAT1=0x3154414d;
const hud=id=>{const h=new Uint8Array(24),v=new DataView(h.buffer);[0x32524745,id,144,96,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return h;};
function fixture(){
 const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
 const source={width:1,height:1,data:new Uint8Array([128,64,32,255])};
 const emission=new Texture3D(source,{flipY:false,colorSpace:'srgb'}),ao=new Texture3D(source,{flipY:false,colorSpace:'linear'});
 const material=createStandardMaterial3D({color:[.6,.6,.6],emissive:[.3,.2,.1],emissiveMap:emission,occlusionMap:ao,occlusionStrength:.5});
 const mesh=new InstancedMesh3D(createPlaneGeometry3D({width:2,height:2}),material,1);mesh.setTransformAt(0,[0,0,0]);scene.addChild(mesh);
 return {scene,camera,material,emission,ao,pages:new Map([[source,7]]),dataPages:new Map([[source,8]])};
}
function auxiliary(packet){
 const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),word=x=>v.getUint32(x,true);
 assert.equal(word(0),E3DB);const len=word(16)>>>16,start=packet.length-word(8)-len;
 assert.equal(word(start),WFX1);assert.equal(word(start+4),len);
 const lanes=new Map();let at=start+16;for(let i=0;i<word(start+8);i++){const kind=word(at),n=word(at+4);lanes.set(kind,packet.slice(at+8,at+8+n));at+=8+n;}
 assert.equal(at,start+len);return {lanes,batches:word(168)};
}
test('v4 uses exact MAT1 table, optional direct lighting, and frozen recovery; legacy map refusal remains',()=>{
 const f=fixture();const options={...base,composablePbrMaps:true};
 assert.throws(()=>createPortableWorld3D(()=>f,{...options,composableWorld3D:false}),/requires.*composable/i);
 assert.throws(()=>createPortableWorld3D(()=>f,{...base,composablePbrMaps:1}),/boolean/i);
 const old=createPortableWorld3D(()=>f,base);assert.throws(()=>old.encode(hud(0),f.pages,1,-1,f.dataPages),/material/i);
 const world=createPortableWorld3D(()=>f,options);assert.equal(world.composablePbrMaps,true);
 const packet=world.encode(hud(0),f.pages,1,-1,f.dataPages),a=auxiliary(packet);assert.deepEqual([...a.lanes.keys()],[MAT1]);
 const record=new DataView(a.lanes.get(MAT1).buffer);assert.equal(record.byteLength,20);assert.deepEqual([0,4,8,12].map(x=>record.getUint32(x,true)),[MAT1,1,7,8]);assert.equal(record.getFloat32(16,true),.5);
 f.material.occlusionStrength=.25;const delta=auxiliary(world.encode(hud(1),f.pages,1,0,f.dataPages));assert.equal(delta.batches,0);
 f.material.occlusionStrength=.9;f.material.emissiveMap=undefined;const restored=auxiliary(world.recover(1,1));assert.deepEqual(restored.lanes.get(MAT1),delta.lanes.get(MAT1));assert.ok(restored.batches>0);
 f.material.emissiveMap=f.emission;f.material.occlusionStrength=1.1;assert.throws(()=>world.encode(hud(2),f.pages,1,1,f.dataPages),/occlusion/i);
 f.material.occlusionStrength=.5;assert.throws(()=>world.encode(hud(2),f.pages,1,1,new Map()),/page/i);
 f.scene.fog={kind:'exponential',density:.05,color:[.1,.2,.3]};const lit=createPortableWorld3D(()=>f,{...options,composableLighting:true});
 assert.deepEqual([...auxiliary(lit.encode(hud(3),f.pages,1,-1,f.dataPages)).lanes.keys()],[LIT1,MAT1]);
 f.material.shading='unlit';assert.throws(()=>lit.encode(hud(4),f.pages,1,3,f.dataPages),/unlit/i);
});
test('old native profile and an adapter without v4 refuse map packets before renderer',async()=>{
 const f=fixture(),world=createPortableWorld3D(()=>f,{...base,composablePbrMaps:true});let current=world,offered;
 const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
 const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableLighting:true,composableShadows:true};
 const old=createPortableScene({},open,'v3',config);await assert.rejects(old.start(),/composable.*maps/i);await old.close().catch(()=>{});
 const modern=createPortableScene({},open,'v4',{...config,composablePbrMaps:true});await modern.start();assert.ok(offered.includes('world3d.composablePbrMaps'));await modern.close();
 const bytes=world.encode(hud(0),f.pages,1,-1,f.dataPages);current={...world,composablePbrMaps:undefined,encode:()=>bytes,recover:()=>bytes};
 const guarded=createPortableScene({},open,'v4',{...config,composablePbrMaps:true});await guarded.start();try{assert.throws(()=>guarded.frame(0,1,-1),/maps.*packet/i);}finally{await guarded.close();}
 for(const target of ['android','ios','harmonyos','openharmony-api20']){const report=analyzeGameCapabilities({target,required:['world3d.composablePbrMaps'],metafile:{inputs:{}}});assert.equal(report.admitted,true);assert.equal(report.profile.composableVersion,7);}
});
