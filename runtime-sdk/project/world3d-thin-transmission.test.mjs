// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Mesh3D,InstancedMesh3D,createSphereGeometry3D,createGlassMaterial3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {nativeThinTransmissionRow,encodeThinTransmissionPlan} from './world3d-thin-transmission.mjs';

function glass(){
  const material=createGlassMaterial3D({color:0xffd76a,roughness:.1,opacity:.4});
  material.setEmissive([1,.75,.2]);material.emissiveIntensity=.6;
  const mesh=new Mesh3D(createSphereGeometry3D(),material);mesh.castShadow=false;
  return {mesh,material};
}
const solid=()=>{const material=createStandardMaterial3D();return {material,mesh:new Mesh3D(createSphereGeometry3D(),material)};};

test('original thin dome material is admitted unchanged, independently for main and mirror order',()=>{
  const a=glass(),b=glass(),plain=solid(),water=solid();
  assert.deepEqual(nativeThinTransmissionRow(a),{transmission:1,ior:1.5});
  assert.equal(nativeThinTransmissionRow(plain),undefined);
  const plan=encodeThinTransmissionPlan([plain,water,a,b],1,3,[0,3,2],1,new Set([1]));
  const v=new DataView(plan.bytes.buffer),u=k=>v.getUint32(k,true),f=k=>v.getFloat32(k,true);
  assert.equal(Buffer.from(plan.bytes).subarray(0,4).toString(),'TRN1');
  assert.deepEqual([u(4),u(8),u(12),u(16),u(20),u(24),u(28),f(32),f(36),u(40)],[56,1,1,2,0,2,0,1,1.5,3]);
  assert.deepEqual([...plan.rows.keys()],[2,3]);
  assert.equal(a.material.opacity,.4);assert.equal(a.material.emissiveIntensity,.6);
  assert.equal(encodeThinTransmissionPlan([plain],1,1).bytes,undefined);
});
test('thin lane refuses depth-writing, textured, thick, shadow-casting or arbitrary shader materials',()=>{
  for(const patch of [{thickness:.01},{softness:.1},{depthWrite:true},{depthTest:false},{alphaMode:'opaque'},{side:'double'},{blending:'additive'},
    {map:{}},{normalMap:{}},{metallicRoughnessMap:{}},{emissiveMap:{}},{occlusionMap:{}},{reflectionMap:{}},{shader:{}},
    {metallic:.1},{attenuationDistance:3},{attenuationColor:[.5,1,1]},{ior:3.1},{transmission:2},{transmission:NaN}]){
    const a=glass();if('attenuationColor'in patch)a.material.attenuationColor.set(patch.attenuationColor);else Object.assign(a.material,patch);
    assert.throws(()=>nativeThinTransmissionRow(a),/thin transmission/i,JSON.stringify(patch));
  }
  const a=glass();a.mesh.castShadow=true;assert.throws(()=>nativeThinTransmissionRow(a),/thin transmission/i);
  const b=glass();b.mesh=new InstancedMesh3D(createSphereGeometry3D(),b.material,1);b.mesh.castShadow=false;
  assert.throws(()=>nativeThinTransmissionRow(b),/thin transmission/i);
  assert.throws(()=>encodeThinTransmissionPlan([glass()],1,1),/transparent order/i);
  assert.throws(()=>encodeThinTransmissionPlan([solid(),glass()],1,1,[1],1),/transparent order/i);
  assert.throws(()=>encodeThinTransmissionPlan([solid(),glass()],1,1),/transparent order/i);
});

test('actual E3DB thin-only lane, declared host gate and recovery are independently enforced',async()=>{
  const {createThinOnlyProbe,createThinMirrorProbe,createCombinedThinWaterProbe}=await import('./world3d-thin-transmission-probe.mjs');
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {createPortableScene}=await import('./portable-scene.mjs');
  const {createEngine}=await import('@egret/engine');
  const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableReflection:true,composablePost:true};
  const makeHud=(id,w,h)=>{const b=new Uint8Array(24),v=new DataView(b.buffer);[0x32524745,id,w,h,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return b;};
  function lane(packet,kind){const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-n;
    if(!n)return;for(let at=start+16;at<start+n;){const len=v.getUint32(at+4,true);if(v.getUint32(at,true)===kind)return new Uint8Array(packet.buffer,packet.byteOffset+at+8,len);at+=8+len;}}
  const sceneProbe=createThinOnlyProbe();sceneProbe.step(1);
  assert.throws(()=>createPortableWorld3D(sceneProbe.view,base).encode(makeHud(1,144,96),new Map(),1,-1),/unsupported.*material/i);
  const world=createPortableWorld3D(sceneProbe.view,{...base,composableThinTransmission:true});
  const cfg={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableReflection:true,composablePost:true};
  let current=world;
  const open=async host=>{const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
  const old=createPortableScene({},open,'v19',cfg);await assert.rejects(old.start(),/thin transmission/i);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v20',{...cfg,composableThinTransmission:true});await modern.start();
  let packet;try{packet=new Uint8Array(modern.frame(0,1,-1));assert.equal(new DataView(lane(packet,0x314e5254).buffer,lane(packet,0x314e5254).byteOffset).getUint32(16,true),1);}finally{await modern.close();}
  current={...world,composableThinTransmission:undefined,encode:()=>packet,recover:()=>packet};
  const forged=createPortableScene({},open,'forged',cfg);await forged.start();
  try{assert.throws(()=>forged.frame(0,1,-1),/thin transmission/i);assert.throws(()=>forged.recoverWorldFrame(1,0),/thin transmission/i);}finally{await forged.close();sceneProbe.close();}
  const mirror=createThinMirrorProbe();mirror.step(0);mirror.step(1);
  const mw=createPortableWorld3D(mirror.view,{...base,composableThinTransmission:true});
  const mp=mw.encode(makeHud(1,144,96),new Map(),1,-1),mLane=lane(mp,0x314e5254);
  const data=new DataView(mLane.buffer,mLane.byteOffset,mLane.length);assert.equal(data.getUint32(12,true),1);assert.deepEqual(lane(mw.recover(1,1),0x314e5254),mLane);mirror.close();
  const both=createCombinedThinWaterProbe();both.step(1);
  const bw=createPortableWorld3D(both.view,{...base,composableWater:true,composableThinTransmission:true});
  const bp=bw.encode(makeHud(1,144,96),new Map(),1,-1);
  assert.ok(lane(bp,0x31544157)&&lane(bp,0x314e5254));const recovery=bw.recover(1,1);assert.deepEqual(lane(recovery,0x31544157),lane(bp,0x31544157));assert.deepEqual(lane(recovery,0x314e5254),lane(bp,0x314e5254));both.close();
});

test('TRN1 and WAT1 each work without unrelated effect capabilities',async()=>{
  const {createThinOnlyProbe}=await import('./world3d-thin-transmission-probe.mjs');
  const {createWaterProbeScenario}=await import('./world3d-water-probe.mjs');
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
  const hud=new Uint8Array(24),dv=new DataView(hud.buffer);[0x32524745,1,144,96,0,0].forEach((x,i)=>dv.setUint32(i*4,x,true));
  const thin=createThinOnlyProbe();thin.step(1);
  const glass=createPortableWorld3D(thin.view,{...base,composableThinTransmission:true});
  assert.equal(Buffer.from(glass.encode(hud,new Map(),1,-1)).includes(Buffer.from('TRN1')),true);thin.close();
  const wp=createWaterProbeScenario();wp.step(0);wp.water.material.reflectionMap=undefined;wp.water.material.reflectionStrength=0;
  const water=createPortableWorld3D(()=>({scene:wp.scene,camera:wp.camera}),{...base,composableWater:true});
  assert.equal(Buffer.from(water.encode(hud,new Map(),1,-1)).includes(Buffer.from('WAT1')),true);wp.close();
});

test('actual iOS thin host admits readable main HDR and direct mirror, but refuses direct main',async()=>{
  const {createIosScene}=await import('../ios/scene.mjs');
  const {createThinOnlyProbe,createThinMirrorProbe}=await import('./world3d-thin-transmission-probe.mjs');
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {createEngine}=await import('@egret/engine');
  const options={composableWorld3D:true,composableThinTransmission:true,residentGeometry:true,
    streamGeometry:true,composablePost:true,composableReflection:true};
  const probes=[createThinOnlyProbe(),createThinOnlyProbe({forceHdr:true}),createThinMirrorProbe()];
  const bridge={worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>20};
  for(const [index,probe] of probes.entries()){
    probe.step(0);probe.step(1);
    const selected=createPortableWorld3D(probe.view,options),open=async host=>{
      assert.ok(host.sharedGameCapabilities.includes('world3d.composableThinTransmission'));
      const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:selected,
        capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
    const player=createIosScene(bridge,open);await player.start();
    try{if(!index)assert.throws(()=>player.frame(0,1,-1),/main thin transmission requires a post target/i);
      else assert.ok(Buffer.from(player.frame(0,1,-1)).includes(Buffer.from('TRN1')));}
    finally{await player.close();probe.close();}
  }
});
