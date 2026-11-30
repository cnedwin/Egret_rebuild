// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene3D,Mesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createGradientCubeTexture3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';
const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableLighting:true,composableIbl:true};
const hud=id=>{const b=new Uint8Array(24),v=new DataView(b.buffer);[0x32524745,id,144,96,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return b;};
function lane(packet,kind){const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,at=packet.length-v.getUint32(8,true)-n;if(n===0)return undefined;if(v.getUint32(at,true)!==0x31584657)return undefined;for(let i=at+16;i<at+n;){const length=v.getUint32(i+4,true);if(v.getUint32(i,true)===kind)return new DataView(packet.buffer,packet.byteOffset+i+8,length);i+=8+length;}}
function fixture(){const scene=new Scene3D(),camera=createPerspectiveCamera3D({near:.3,far:1600,aspect:1.5}).setPosition(0,0,6),material=createStandardMaterial3D();scene.addChild(new Mesh3D(createBoxGeometry3D(),material));const sky=createGradientCubeTexture3D([55,106,174],[204,226,224],[129,141,119],64);scene.environment=sky;scene.environmentIntensity=.53;const registry=createNativeWorldPageRegistry(),pages=()=>new Map(registry.capture(scene).map(p=>[p.source,p.slot]));return {scene,camera,material,sky,registry,pages};}
const FOG=0x32474f46,SKY=0x31594b53,IBL=0x314c4249,LIT=0x3154494c;
test('original Rally linear fog and shared sky use independently admitted exact immutable lanes',()=>{const f=fixture();const m=f.pages();f.scene.background=f.sky;f.scene.fog={kind:'linear',near:220,far:1320,color:[.477,.624,.68]};
 assert.throws(()=>createPortableWorld3D(()=>f,base).encode(hud(0),m,1,-1),/background/i);
 assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableSkyCube:true}).encode(hud(0),m,1,-1),/linear fog/i);
 const w=createPortableWorld3D(()=>f,{...base,composableSkyCube:true,composableLinearFog:true});assert.equal(w.composableSkyCube,true);assert.equal(w.composableLinearFog,true);
 const p=w.encode(hud(0),m,1,-1),fog=lane(p,FOG),sky=lane(p,SKY),lit=lane(p,LIT),ibl=lane(p,IBL);
 assert.equal(fog.byteLength,20);assert.deepEqual([fog.getFloat32(8,true),fog.getFloat32(12,true),fog.getUint32(16,true)],[220,1320,0]);assert.equal(lit.getFloat32(12,true),0);assert.deepEqual([lit.getFloat32(16,true),lit.getFloat32(20,true),lit.getFloat32(24,true)],f.scene.fog.color.map(Math.fround));assert.equal(lit.getUint8(128)&4,4);
 assert.equal(sky.byteLength,16);assert.equal(sky.getFloat32(8,true),1);assert.equal(sky.getUint32(12,true),0);assert.equal(ibl.getUint32(8,true),f.sky.id);assert.equal(f.registry.pages.length,6);
 f.scene.backgroundIntensity=.5;f.scene.fog.near=320;const recovery=w.recover(1,0);assert.equal(lane(recovery,FOG).getFloat32(8,true),220);assert.equal(lane(recovery,SKY).getFloat32(8,true),1);
 const delta=w.encode(hud(1),m,1,0);assert.equal(new DataView(delta.buffer).getUint32(168,true),0);assert.equal(lane(delta,FOG).getFloat32(8,true),320);assert.equal(lane(delta,SKY).getFloat32(8,true),.5);
 f.scene.background=[0,0,0];f.scene.fog={kind:'exponential',density:.01,color:[.477,.624,.68]};const legacy=w.encode(hud(2),m,1,1);assert.equal(lane(legacy,FOG),undefined);assert.equal(lane(legacy,SKY),undefined);f.registry.dispose();});
test('fog and sky refuse forged inputs and do not broaden standalone or different cube settings',()=>{const f=fixture(),m=f.pages();assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableLinearFog:true,composableLighting:false}),/lighting/i);assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableSkyCube:true,composableIbl:false}),/IBL/i);const w=createPortableWorld3D(()=>f,{...base,composableSkyCube:true,composableLinearFog:true});
 for(const [near,far] of [[-1,5],[4,4],[10,1],[0,Infinity],[NaN,4]]){f.scene.fog={kind:'linear',near,far,color:[1,1,1]};assert.throws(()=>w.encode(hud(1),m,2,-1),/linear fog/i);}
 f.scene.fog=undefined;f.scene.background=f.sky;for(const bad of [-1,NaN,17]){f.scene.backgroundIntensity=bad;assert.throws(()=>w.encode(hud(1),m,2,-1),/sky/i);}f.scene.backgroundIntensity=1;f.scene.environment=undefined;assert.throws(()=>w.encode(hud(1),m,2,-1),/shared.*cube|background/i);f.registry.dispose();});
