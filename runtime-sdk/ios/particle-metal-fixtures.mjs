// SPDX-License-Identifier: Apache-2.0
// Shared source capture: additive alpha per instance, depth occlusion and
// ordinary blend ordering, all with acknowledged resident geometry.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,createPlaneGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeParticleFixtures(dir) {
  const width=144,height=96,scene=new Scene3D();
  scene.background=[0,0,0];
  const camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  const geometry=createPlaneGeometry3D({width:1.8,height:1.8});
  const foreground=scene.addChild(new Mesh3D(geometry,createUnlitMaterial3D({color:[0,1,0]}))).setPosition(2,0,1);
  foreground.castShadow=false;
  const particles=scene.addChild(new InstancedMesh3D(geometry,createUnlitMaterial3D({
    color:[1,0,0],alphaMode:'blend',blending:'additive',depthWrite:false
  }),3,4));
  particles.castShadow=false;particles.renderOrder=10;
  for(let i=0;i<3;i++){
    particles.setTransformAt(i,[2*(i-1),0,0]);
    particles.setColorAt(i,1,1,1,i/2);
  }
  const ordinary=scene.addChild(new Mesh3D(geometry,createUnlitMaterial3D({
    color:[0,0,1],alphaMode:'blend',opacity:.25,depthWrite:false
  }))).setPosition(0,0,-1);
  ordinary.castShadow=false;ordinary.renderOrder=20;
  const world=createPortableWorld3D(()=>({scene,camera}),{
    composableWorld3D:true,composableParticles:true,residentGeometry:true,streamGeometry:true
  });
  const aces=t=>t*(2.51*t+.03)/(t*(2.43*t+.59)+.14);
  const srgb=t=>Math.round(255*(t<=.0031308?t*12.92:1.055*Math.pow(t,1/2.4)-.055));
  const one=aces(1);
  const probe=(x,y,r,g,b)=>[x,y,srgb(r),srgb(g),srgb(b),3];
  const cases=[];
  function save(name,id,alpha,front,upload,recover=false){
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    const packet=Buffer.from(world.encode(hud,new Map(),1,id-1)),batches=packet.readUInt32LE(168);
    assert.equal(packet.toString('ascii',0,4),'E3DB');
    // Flag 1 = colors; flag 2 = additive particle group.
    assert.equal(packet.readUInt32LE(192),3);
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,id,i));
    writeFileSync(join(dir,name+'.bin'),packet);
    let recoveryBatches;
    if(recover){
      const full=Buffer.from(world.recover(1,id));recoveryBatches=full.readUInt32LE(168);
      for(let i=0;i<recoveryBatches;i++)writeFileSync(join(dir,name+'.recover.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,name+'.recover.bin'),full);
    }
    const probes=[probe(44,48,0,0,0),probe(72,48,one*alpha*.75,0,one*.25),
      probe(100,48,front?one:0,one,0)];
    cases.push({name,batches,recover,recoveryBatches,probes,upload});
  }
  save('particle-initial',1,.5,false,3*80);
  particles.setColorAt(1,1,1,1,.25);save('particle-alpha',2,.25,false,16,true);
  particles.setTransformAt(2,[2,0,2]);save('particle-front',3,.25,true,64,true);
  writeFileSync(join(dir,'world-particles-composable.json'),JSON.stringify(cases));
}
