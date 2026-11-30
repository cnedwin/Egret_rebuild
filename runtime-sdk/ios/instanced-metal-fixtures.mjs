// SPDX-License-Identifier: Apache-2.0
// Matched original World3D API scenes: hardware instancing vs distinct draws.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Scene3D,Mesh3D,InstancedMesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createAmbientLight3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeInstancedFixtures(dir) {
  const geometry=createBoxGeometry3D(1,1,1),scene=new Scene3D(),reference=new Scene3D(),
    camera=createPerspectiveCamera3D({fov:55,aspect:1.5,near:.1,far:40});
  camera.setPosition(0,0,8).lookAt(0,0,0);
  for(const s of [scene,reference]){s.background=[.02,.03,.04];s.addChild(createAmbientLight3D({intensity:1}));}
  const material=createStandardMaterial3D({color:[1,1,1],roughness:.85});
  const mesh=new InstancedMesh3D(geometry,material,3,4);
  scene.addChild(mesh);
  const transforms=[[-1.65,0,0],[0,0,0],[1.65,0,0]],colors=[[1,.1,.2],[.1,1,.2],[.1,.2,1]];
  const separate=transforms.map(at=>{
    const m=createStandardMaterial3D({color:[1,1,1],roughness:.85}),n=new Mesh3D(geometry,m);
    reference.addChild(n);return {m,n};
  });
  function pose(index,at){transforms[index]=at;mesh.setTransformAt(index,at);separate[index].n.setPosition(...at);}
  function tint(index,value){colors[index]=value;mesh.setColorAt(index,...value,1);separate[index].m.color.set(value);}
  for(let i=0;i<3;i++){pose(i,transforms[i]);tint(i,colors[i]);}
  function active(count){activeRows=count;mesh.count=count;for(let i=0;i<3;i++)separate[i].n.visible=i<count;}
  const view=createPortableWorld3D(()=>({scene,camera}),{instancing:true,residentGeometry:true,streamGeometry:true});
  const plain=createPortableWorld3D(()=>({scene:reference,camera}));
  const cases=[];let epoch=1,previous=-1,activeRows=3;
  const add=(name,upload,group,discard=false,copy=0)=>{
    const frameId=cases.length+1,hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,frameId,144,96,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    const packet=Buffer.from(view.encode(hud,new Map(),epoch,previous));
    assert.equal(packet.toString('ascii',0,4),'E3D9');
    const batches=packet.readUInt32LE(168);
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),view.geometryBatch(epoch,frameId,i));
    writeFileSync(join(dir,name+'.bin'),packet);
    writeFileSync(join(dir,name+'.plain'),plain.encode(hud,new Map()));
    cases.push({name,frameId,batches,upload,copy,group,residentBytes:group?activeRows*80:0,draws:group?1:0,discard});
    previous=frameId;
  };
  add('inst-reset',240,1);
  add('inst-static',0,1);
  pose(1,[.25,.25,0]);add('inst-matrix',64,1,true,128);
  tint(2,[.9,.6,.05]);add('inst-color',16,1,false,32);
  active(2);add('inst-shrink',0,1,false,160);
  active(3);add('inst-grow',80,1,false,160);
  active(0);add('inst-hidden',0,0);
  active(3);add('inst-return',240,1);
  epoch++;previous=-1;add('inst-recover',240,1);
  writeFileSync(join(dir,'world-instances.json'),JSON.stringify(cases));
}
