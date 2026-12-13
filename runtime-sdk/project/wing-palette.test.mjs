// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { Attribute3D, Geometry3D, Object3D, Skeleton3D } from '@egret/engine/world3d';
import { createWingPalette } from './wing-palette.mjs';

function rig(ids) {
  const bones=Array.from({length:65},()=>new Object3D());
  const skeleton=new Skeleton3D(bones);
  const geometry=new Geometry3D();
  const joints=new Uint16Array(ids.length*4);
  const weights=new Float32Array(joints.length);
  ids.forEach((id,i)=>{
    joints.set([id,12,64,64],i*4);
    weights.set([.75,.25,0,0],i*4);
  });
  geometry.setAttribute('position',new Attribute3D(new Float32Array(ids.length*3),3));
  geometry.setAttribute('joints',new Attribute3D(joints,4));
  geometry.setAttribute('weights',new Attribute3D(weights,4));
  return {geometry,skeleton};
}

const assign=(node,key,value)=>{node[key]=value;};

test('Wing compacts weighted joints per mesh, preserving every weight, bind matrix and source bone',()=>{
  const palette=createWingPalette();
  const source=rig([64,3,64]), other=rig([64,3,64]);
  source.skeleton.inverseBindMatrices[64*16+12]=9;
  const first={...source};
  palette(first,assign);
  assert.deepEqual([...first.geometry.getAttribute('joints').data],[0,1,0,0,2,1,0,0,0,1,0,0]);
  assert.equal(first.geometry.getAttribute('weights'),source.geometry.getAttribute('weights'));
  assert.equal(source.geometry.getAttribute('joints').data[0],64);
  assert.equal(first.skeleton.bones.length,3);
  assert.equal(first.skeleton.bones[0],source.skeleton.bones[64]);
  assert.equal(first.skeleton.inverseBindMatrices[12],9);
  const second={...source,skeleton:other.skeleton};
  palette(second,assign);
  assert.equal(second.geometry,first.geometry);
  assert.notEqual(second.skeleton,first.skeleton);
  assert.equal(second.skeleton.bones[0],other.skeleton.bones[64]);
  const joints=source.geometry.getAttribute('joints');
  joints.data[0]=59;
  joints.touch();
  const changed={...source};
  palette(changed,assign);
  assert.notEqual(changed.geometry,first.geometry);
  assert.equal(changed.skeleton.bones[0],source.skeleton.bones[59]);
});

test('Wing rejects excess active joints or missing bones without editing the original rig',()=>{
  const palette=createWingPalette();
  const excessive=rig(Array.from({length:57},(_,i)=>i));
  assert.throws(()=>palette(excessive,assign),/56 active joints/);
  assert.equal(excessive.skeleton.bones.length,65);
  assert.throws(()=>palette(rig([65,7,3]),assign),/missing bone/);
});
