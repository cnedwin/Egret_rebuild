// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Mesh3D,Scene3D,createPerspectiveCamera3D,createPlaneGeometry3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';

const limit=2*1024*1024,chunk=limit-32;
function setup(n=4,segments=330){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5}).setPosition(0,0,5);
  const material=createStandardMaterial3D();const meshes=[];
  for(let i=0;i<n;i++){
    const mesh=new Mesh3D(createPlaneGeometry3D({widthSegments:segments,heightSegments:segments}),material);
    mesh.frustumCulled=false;scene.addChild(mesh);meshes.push(mesh);
  }
  return {scene,camera,meshes};
}
function hud(id){const bytes=new Uint8Array(24),v=new DataView(bytes.buffer);[0x32524745,id,144,96,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));return bytes;}
function pull(world,draw,epoch,id){
  const header=Buffer.from(draw),count=header.readUInt32LE(168),result=new Map(),packets=[];
  for(let ordinal=0;ordinal<count;ordinal++){
    const packet=Buffer.from(world.geometryBatch(epoch,id,ordinal));
    assert.equal(packet.toString('ascii',0,4),'E3G2');
    assert.deepEqual([4,8,12].map(at=>packet.readUInt32LE(at)),[id,ordinal,count]);
    const [meshId,vertices,indices,offset]=[16,20,24,28].map(at=>packet.readUInt32LE(at));
    assert.ok(packet.length<=limit); const length=68*vertices+4*indices;
    assert.equal(packet.length,32+Math.min(chunk,length-offset));
    const record=result.get(meshId)??{vertices,indices,length,bytes:Buffer.alloc(length),at:0};
    assert.deepEqual([record.vertices,record.indices,record.length,record.at],[vertices,indices,length,offset]);
    packet.copy(record.bytes,offset,32);record.at+=packet.length-32;result.set(meshId,record);packets.push(packet);
  }
  for(const record of result.values())assert.equal(record.at,record.length);
  return {header,result,packets};
}
test('segmented profiles admit 128 distinct handles and retain the exact recovery packet bound',()=>{
  const data=setup(128,1);
  const opts={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
  const legacy=createPortableWorld3D(()=>data,opts);
  assert.throws(()=>legacy.encode(hud(1),new Map(),1,-1),/more than 64 distinct/);
  const world=createPortableWorld3D(()=>data,{...opts,segmentedGeometry:true});
  const first=pull(world,world.encode(hud(1),new Map(),1,-1),1,1);
  assert.equal(first.result.size,128);
  const next=pull(world,world.encode(hud(2),new Map(),1,1),1,2);
  assert.equal(next.packets.length,0);
  const extra=setup(1,1).meshes[0];
  data.scene.addChild(extra);
  assert.throws(()=>world.encode(hud(3),new Map(),1,2),/more than 128 distinct/);
  data.scene.removeChild(extra);
  // A small delta that adds one two-packet mesh must leave room for a full reset.
  data.meshes[0].geometry=createPlaneGeometry3D({widthSegments:170,heightSegments:170});
  assert.throws(()=>world.encode(hud(3),new Map(),1,2),/segmented geometry packet count/);
});

test('segmented geometry keeps exact >2MiB meshes under64MiB, bounded packets and same-tick recovery',()=>{
  const data=setup(4),{scene,camera,meshes}=data;
  const opts={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
  const legacy=createPortableWorld3D(()=>data,opts);
  assert.throws(()=>legacy.encode(hud(1),new Map(),1,-1),/geometry exceeds/);
  const world=createPortableWorld3D(()=>data,{...opts,segmentedGeometry:true});
  let raw=world.encode(hud(1),new Map(),1,-1);
  let full=pull(world,raw,1,1);
  assert.equal(full.header.readUInt32LE(160),7);
  assert.equal(full.result.size,4);assert.ok(full.packets.length>16);
  let total=0;
  for(const mesh of meshes){
    const geometry=mesh.geometry,record=full.result.get(geometry.id),pos=geometry.getAttribute('position').data;
    const stride=68,verts=record.vertices;total+=record.bytes.length+12;
    assert.equal(record.bytes.readFloatLE(0),pos[0]);
    assert.equal(record.bytes.readFloatLE((verts-1)*stride+8),pos.at(-1));
    for(const i of [0,1,geometry.index.data.length-1])assert.equal(record.bytes.readUInt32LE(verts*stride+i*4),geometry.index.data[i]);
  }
  assert.ok(total>16*1024*1024&&total<64*1024*1024);
  // Mutate source after capture. A retry retains the original immutable definitions.
  const positions=meshes[0].geometry.getAttribute('position');
  positions.data[0]=-4;positions.touch();
  assert.deepEqual(pull(world,world.recover(1,1),1,1).packets,full.packets);
  raw=world.encode(hud(2),new Map(),1,1);
  const changed=pull(world,raw,1,2);assert.equal(changed.result.size,1);
  assert.equal(changed.result.get(meshes[0].geometry.id).bytes.readFloatLE(0),-4);
  const stable=Buffer.from(world.encode(hud(3),new Map(),1,2));assert.equal(stable.readUInt32LE(168),0);assert.equal(stable.readUInt32LE(160),6);
  const recovery=pull(world,world.recover(1,3),1,3);assert.equal(recovery.result.size,4);
  const recovered=Buffer.from(world.encode(hud(4),new Map(),2,-1));assert.equal(recovered.readUInt32LE(160),7);
});
test('expanded profile retains explicit per-mesh and aggregate bounds',()=>{
  const options={composableWorld3D:true,residentGeometry:true,streamGeometry:true,segmentedGeometry:true};
  const oversize=setup(1,500);
  assert.throws(()=>createPortableWorld3D(()=>oversize,options).encode(hud(1),new Map(),1,-1),/geometry exceeds frame budget/);
  const aggregate=setup(7,330);
  assert.throws(()=>createPortableWorld3D(()=>aggregate,options).encode(hud(1),new Map(),1,-1),/residency budget/);
  assert.throws(()=>createPortableWorld3D(()=>aggregate,{segmentedGeometry:true}),/requires composable/);
});
test('segmented host cap is independent and never inferred from composable version',async()=>{
  const caps={};const open=name=>async host=>{caps[name]=host.sharedGameCapabilities;return {width:1,height:1,pages:[],capture(){},close(){}};};
  const old={page(){},releasePage(){},projectFrameVersion:()=>6,worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>12};
  const good={...old,worldSegmentedGeometryVersion:()=>1};
  const a0=createAndroidPortableProject({width:1,height:1,openGame:open('a0')},old),a1=createAndroidPortableProject({width:1,height:1,openGame:open('a1')},good);
  const bridge={...old,upload(){return true;},release(){return true;}};
  const i0=createIosScene(bridge,open('i0')),i1=createIosScene({...bridge,worldSegmentedGeometryVersion:()=>1},open('i1'));
  const profile={mixedWorld3D:true,instancedWorld3D:true,composableWorld3D:true};
  const h0=createHarmonySession(open('h0'),{},undefined,profile),h1=createHarmonySession(open('h1'),{},undefined,{...profile,segmentedGeometry:true});
  try {
    await Promise.all([a0.start(),a1.start(),i0.start(),i1.start(),h0.ready,h1.ready]);
    for(const p of ['a','i','h']){assert.ok(!caps[p+'0'].includes('world3d.segmentedGeometry'));assert.ok(caps[p+'1'].includes('world3d.segmentedGeometry'));}
  }finally{await Promise.all([a0.close(),a1.close(),i0.close(),i1.close(),h0.close(),h1.close()]);}
});
