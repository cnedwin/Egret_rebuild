// SPDX-License-Identifier: Apache-2.0
// Actual public scene path: one visible terminal row in a dense explicit group.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Scene3D,createPlaneGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeLargeInstanceFixtures(dir){
  const width=144,height=96,count=4097,scene=new Scene3D();
  scene.background=[0,0,0];
  const camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  const group=scene.addChild(new InstancedMesh3D(createPlaneGeometry3D({width:1.8,height:1.8}),createUnlitMaterial3D(),count,4));
  for(let i=0;i<count-1;i++)group.setTransformAt(i,[100,0,0]);
  group.setColorAt(count-1,1.3087695,0,0,1);
  const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableLargeInstances:true,composableHdrInstances:true});
  const cases=[];
  for(const [id,name] of [[1,'large-reset'],[2,'large-change']]){
    if(id===2)group.setColorAt(count-1,0,1.3087695,0,1);
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((value,i)=>h.setUint32(i*4,value,true));
    const packet=Buffer.from(world.encode(hud,new Map(),1,id-1)),batches=packet.readUInt32LE(168);
    assert.equal(packet.readUInt32LE(176),0xc0000001);
    assert.equal(packet.readUInt32LE(188),count);
    assert.equal(packet.readUInt32LE(208),id===1?count:1);
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,id,i));
    writeFileSync(join(dir,name+'.bin'),packet);
    let recoveryBatches=0;
    if(id===2){
      const full=Buffer.from(world.recover(1,id));recoveryBatches=full.readUInt32LE(168);
      for(let i=0;i<recoveryBatches;i++)writeFileSync(join(dir,name+'.recover.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,name+'.recover.bin'),full);
    }
    cases.push({name,batches,recoveryBatches,upload:id===1?count*80:16});
  }
  writeFileSync(join(dir,'world-large-instance.json'),JSON.stringify({width,height,count,cases}));
}
