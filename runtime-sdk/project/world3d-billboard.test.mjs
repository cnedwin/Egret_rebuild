// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {GpuParticles3D,Mesh3D,InstancedMesh3D,ParticleEmitter3D,createCustomShader3D,createPerspectiveCamera3D,
  createOrthographicCamera3D,createPlaneGeometry3D,createSprite3D,createSpriteMaterial3D,createStandardMaterial3D}
  from '@egret/engine/world3d';
import {BIL1,nativeBillboardRow,nativeBillboardAxes,encodeWorldBillboards} from './world3d-billboard.mjs';

const approx=(actual,expected)=>assert.ok(Math.abs(actual-expected)<2e-6,actual+' != '+expected);
const close=(actual,expected)=>actual.forEach((v,i)=>approx(v,expected[i]));
const item=mesh=>({mesh,material:mesh.material,geometry:mesh.geometry,start:0,count:mesh.geometry.index.count});
const camera=(kind='perspective')=>{
  const result=kind==='perspective'?createPerspectiveCamera3D():createOrthographicCamera3D();
  result.setPosition(0,0,6);result.updateViewMatrices();return result;
};
function read(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),word=at=>v.getUint32(at,true);
  assert.equal(word(0),BIL1);assert.equal(word(4),bytes.length);
  const count=word(8);
  assert.equal(bytes.length,88+12*count);
  return {flags:word(12),main:Array.from({length:9},(_,i)=>v.getFloat32(16+4*i,true)),
    mirror:Array.from({length:9},(_,i)=>v.getFloat32(52+4*i,true)),
    rows:Array.from({length:count},(_,i)=>[word(88+12*i),v.getFloat32(92+12*i,true),word(96+12*i)])};
}

test('absence keeps old packets unchanged; independent rigid camera axes include roll and mirror projection kind',()=>{
  const cameraMain=camera(),cameraMirror=camera('orthographic');
  const ordinary=new Mesh3D(createPlaneGeometry3D({width:1,height:1}),createStandardMaterial3D());
  assert.equal(nativeBillboardRow(item(ordinary)),undefined);
  assert.equal(encodeWorldBillboards([item(ordinary)],undefined),undefined);
  assert.deepEqual(Array.from(nativeBillboardAxes(cameraMain)),[1,0,0,0,1,0,0,0,1]);
  cameraMain.setRotation(0,0,Math.PI/2);cameraMain.updateViewMatrices();
  close(Array.from(nativeBillboardAxes(cameraMain)),[0,1,0,-1,0,0,0,0,1]);
  cameraMirror.setPosition(4,2,3).lookAt(0,0,0);cameraMirror.updateViewMatrices();
  const sprite=createSprite3D({rotation:Math.PI/4,sizeAttenuation:false});
  // This is an independently admitted billboard lane, not a rewrite of the
  // shared geometry or the model/instance table on camera motion.
  const original=item(sprite),geometry=original.geometry,material=original.material;
  assert.deepEqual(nativeBillboardRow(original),{rotation:Math.fround(Math.PI/4),flags:0});
  const one=read(encodeWorldBillboards([item(ordinary),original],cameraMain));
  assert.equal(one.flags,0);assert.deepEqual(one.mirror,Array(9).fill(0));
  assert.deepEqual(one.rows,[[1,Math.fround(Math.PI/4),0]]);
  const two=read(encodeWorldBillboards([item(ordinary),original],cameraMain,cameraMirror));
  assert.equal(two.flags,1);close(two.main,one.main);close(two.mirror,Array.from(nativeBillboardAxes(cameraMirror)));
  assert.notDeepEqual(two.main,two.mirror);
  assert.equal(original.geometry,geometry);assert.equal(original.material,material);
});

test('ordinary rigid and CPU-instanced billboards use one material row with original geometry and matrices',()=>{
  const main=camera();
  const sprite=createSprite3D({rotation:.25});
  const instances=new InstancedMesh3D(createPlaneGeometry3D({width:1,height:1}),createSpriteMaterial3D({rotation:-.4}),2);
  instances.setTransformAt(0,[1,2,3],[0,0,0,1],[2,3,4]);
  const emitter=new ParticleEmitter3D({capacity:3,rate:0,seed:3});
  emitter.burst(2);emitter.update(.05);
  const matrices=emitter.instanceMatrices.slice(),version=emitter.instanceVersion;
  const records=[item(sprite),item(instances),item(emitter)];
  const packet=encodeWorldBillboards(records,main),before=packet.slice(),rows=read(packet).rows;
  assert.deepEqual(rows,[[0,.25,1],[1,Math.fround(-.4),1],[2,0,1]]);
  main.setPosition(3,4,5).lookAt(0,0,0);main.updateViewMatrices();
  const moved=read(encodeWorldBillboards(records,main));
  assert.deepEqual(moved.rows,rows);
  assert.notDeepEqual(moved.main,read(packet).main);
  assert.deepEqual(packet,before);
  assert.equal(emitter.instanceVersion,version);assert.deepEqual(emitter.instanceMatrices,matrices);
});

test('nonrigid view, malformed material, GPU particle rows, skeleton and custom hooks fail explicitly',()=>{
  const main=camera(),sprite=createSprite3D();
  main.setScale(2,1,1);main.updateViewMatrices();
  assert.throws(()=>encodeWorldBillboards([item(sprite)],main),/rigid camera/i);
  const m=sprite.material;
  m.rotation=NaN;assert.throws(()=>nativeBillboardRow(item(sprite)),/rotation/i);m.rotation=0;
  m.sizeAttenuation='yes';assert.throws(()=>nativeBillboardRow(item(sprite)),/size attenuation/i);m.sizeAttenuation=true;
  m.screenSpace=true;assert.throws(()=>nativeBillboardRow(item(sprite)),/screen-space/i);m.screenSpace=false;
  m.side='front';assert.throws(()=>nativeBillboardRow(item(sprite)),/double-sided/i);m.side='double';
  m.shader=createCustomShader3D({key:'billboard-fixture',glslVertex:'vec3 customVertex(vec3 p, vec3 q, vec3 n, vec2 uv, vec4 c) { return p; }'});
  assert.throws(()=>nativeBillboardRow(item(sprite)),/custom shader/i);m.shader=undefined;
  sprite.skeleton={};
  assert.throws(()=>nativeBillboardRow(item(sprite)),/skin/i);sprite.skeleton=undefined;
  const gpu=new GpuParticles3D({count:1});
  assert.throws(()=>nativeBillboardRow(item(gpu)),/GPU particle/i);
  const rigid=camera();
  assert.equal(read(encodeWorldBillboards(Array(2048).fill(item(sprite)),rigid)).rows.length,2048);
  assert.throws(()=>encodeWorldBillboards(Array(2049).fill(item(sprite)),rigid),/row budget/i);
});
