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
