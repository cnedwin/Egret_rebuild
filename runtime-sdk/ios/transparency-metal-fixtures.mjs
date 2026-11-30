// SPDX-License-Identifier: Apache-2.0
// Shared encoder fixture: normal and additive groups, HDR colors, independently
// switching depth on consecutive blended draws, and a fading opaque transition.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,createPlaneGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeTransparencyFixtures(dir) {
  const width=144,height=96,scene=new Scene3D();scene.background=[0,0,0];
  const camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  const g=createPlaneGeometry3D({width:1.8,height:1.8});
  const material=createUnlitMaterial3D({color:[1.5,1,1],alphaMode:'blend',depthWrite:true});
  const group=scene.addChild(new InstancedMesh3D(g,material,1,4));
  group.castShadow=false;group.renderOrder=10;group.setTransformAt(0,[0,0,1]);group.setColorAt(0,2,0,0,.5);
  const blue=scene.addChild(new Mesh3D(g,createUnlitMaterial3D({color:[0,0,1],alphaMode:'blend',opacity:.25,depthWrite:false})));
  blue.castShadow=false;blue.renderOrder=20;
  const green=scene.addChild(new Mesh3D(g,createUnlitMaterial3D({color:[0,1,0],alphaMode:'blend',opacity:.25,depthWrite:false}))).setPosition(0,0,-1);
  green.castShadow=false;green.renderOrder=30;
  const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,composableAdvancedTransparency:true,residentGeometry:true,streamGeometry:true});
  const aces=t=>t*(2.51*t+.03)/(t*(2.43*t+.59)+.14),one=aces(1);
  const srgb=t=>Math.round(255*(t<=.0031308?t*12.92:1.055*Math.pow(t,1/2.4)-.055));
  const probe=(x,y,r,g,b)=>[x,y,srgb(r),srgb(g),srgb(b),3];
  const cases=[];
  function save(name,id,r,g,b,upload,recover=false){
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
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
    cases.push({name,batches,recover,recoveryBatches,probes:[probe(72,48,r,g,b),probe(10,10,0,0,0)],upload});
  }
  const red=aces(3)*.5;
  save('transparency-group-depth',1,red,0,0,80);
  material.depthWrite=false;blue.material.depthWrite=true;
  save('transparency-ordinary-depth',2,red*.75,0,one*.25,0);
  blue.material.depthWrite=false;save('transparency-no-depth',3,red*.75*.75,one*.25,one*.25*.75,0,true);
  material.blending='additive';group.setColorAt(0,4,0,0,.5);
  save('transparency-additive-hdr',4,Math.min(aces(6),1)*.5*.75*.75,one*.25,one*.25*.75,16,true);
  material.alphaMode='opaque';material.blending='normal';material.depthWrite=true;material.opacity=.99;material.color.set([1,1,1]);
  group.setColorAt(0,1,0,0,1);save('transparency-opaque-return',5,one,0,0,16,true);
  writeFileSync(join(dir,'world-transparency-composable.json'),JSON.stringify(cases));
}
