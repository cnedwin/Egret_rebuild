// SPDX-License-Identifier: Apache-2.0
// One original composable scene checks native direct lighting and per-material fog.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,createPlaneGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,
  createUnlitMaterial3D,createPointLight3D,createDirectionalLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeLightingFixtures(dir) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  scene.background=[0,0,0];
  const lit=new InstancedMesh3D(createPlaneGeometry3D({width:2.5,height:3}),createStandardMaterial3D({color:[.5,.5,.5],roughness:1}),1);
  lit.setTransformAt(0,[-1.5,0,0]);
  const unlit=new Mesh3D(createPlaneGeometry3D({width:2.5,height:3}),createUnlitMaterial3D({color:[1,0,0],fog:false})).setPosition(1.5,0,0);
  scene.addChild(lit);scene.addChild(unlit);
  const sun=createDirectionalLight3D({intensity:0});
  sun.setPosition(0,0,4).lookAt(0,0,0);scene.addChild(sun);
  const fill=createDirectionalLight3D({color:[1,0,0],intensity:1});
  fill.setPosition(0,0,4).lookAt(0,0,0);
  const point=createPointLight3D({color:[0,1,0],intensity:4,range:8}).setPosition(-1.5,0,2);
  const world=createPortableWorld3D(()=>({scene,camera}),{
    composableWorld3D:true,composableLighting:true,residentGeometry:true,streamGeometry:true
  });
  const cases=[];
  function save(name,id,recover=false){
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,144,96,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    const packet=Buffer.from(world.encode(hud,new Map(),1,id-1)),batches=packet.readUInt32LE(168);
    assert.equal(packet.toString('ascii',0,4),'E3DB');
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,id,i));
    writeFileSync(join(dir,name+'.bin'),packet);
    let recoveryBatches;
    if(recover){
      const full=Buffer.from(world.recover(1,id));recoveryBatches=full.readUInt32LE(168);
      for(let i=0;i<recoveryBatches;i++)writeFileSync(join(dir,name+'.recover.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,name+'.recover.bin'),full);
    }
    cases.push({name,batches,recover,recoveryBatches});
  }
  save('light-dark',1);
  scene.addChild(fill);scene.addChild(point);save('light-direct',2);
  scene.fog={kind:'exponential',density:.25,color:[0,0,1]};save('light-fog',3,true);
  scene.removeChild(fill);scene.removeChild(point);scene.fog=undefined;save('light-clear',4);
  writeFileSync(join(dir,'world-lighting-composable.json'),JSON.stringify(cases));
}
