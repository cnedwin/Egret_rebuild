// SPDX-License-Identifier: Apache-2.0
// Reuse the real Water3D probe and its exact authored scene/actions. Only the
// native Metal profile requires a readable HDR scene target (PST1).
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createWaterProbeScenario} from '../project/world3d-water-probe.mjs';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {createNativeWorldPageRegistry} from '../project/native-world-pages.mjs';
import {Scene3D,Water3D,CubeTexture3D,createPerspectiveCamera3D} from '@egret/engine/world3d';

export function writeMetalWaterFixtures(dir){
  const options={composableWorld3D:true,residentGeometry:true,streamGeometry:true,
    composableWater:true,composableReflection:true,composablePost:true};
  const probe=createWaterProbeScenario(),{width,height}=probe,cases=[];
  function lane(packet,kind){
    const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),bytes=v.getUint32(16,true)>>>16,
      start=packet.byteLength-v.getUint32(8,true)-bytes;
    if(!bytes||v.getUint32(start,true)!==0x31584657)return undefined;
    for(let at=start+16;at<start+bytes;){
      const k=v.getUint32(at,true),size=v.getUint32(at+4,true);
      if(k===kind)return new DataView(packet.buffer,packet.byteOffset+at+8,size);at+=8+size;
    }
  }
  function save(world,name,id,previous,recover,refuse=false){
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));
    function write(stem,packet){
      const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(168,true);
      assert.equal(Buffer.from(packet).toString('ascii',0,4),'E3DB');
      for(let i=0;i<n;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return n;
    }
    const packet=world.encode(hud,new Map(),1,previous),batches=write(name,packet);
    const w=lane(packet,0x31544157),rows=w?.getUint32(12,true)??0,
      hdr=Boolean(lane(packet,0x31545350));
    assert.ok(!rows||hdr!==refuse);
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,id,batches,recover,recoveryBatches,refuse,waterRows:rows,
      targetBytes:rows&&!refuse?width*height*12:0,
      mirrorTone:w?.getUint32(16,true)??0,hdr});
  }
  // First prove a real unsupported direct-LDR water packet is rejected.
  // A valid HDR reset using the same original geometry follows on that owner.
  probe.step(0);
  try{
    const direct=createPortableWorld3D(probe.view,options);
    save(direct,'metal-water-refused-direct',0,-1,false,true);
    const world=createPortableWorld3D(()=>{const view=probe.view();return {...view,post:view.post??{}};},options);
    save(world,'metal-water-original',0,-1,false);
    let previous=0;
    for(let id=1;id<probe.stepCount;id++){
      const state=probe.step(id);save(world,'metal-'+state.name,id,previous,state.recover);
      previous=state.recover?-1:id;
    }
  }finally{probe.close();}
  writeFileSync(join(dir,'metal-native-water.json'),JSON.stringify({width,height,cases}));
  writeWaterSky(dir,width,height);
}

// A cube-only backdrop behind the same plane isolates the actual sky in the
// opaque copy, not mere SKY draw accounting. Disable IBL and mirror so the
// measured center can change only through the scene-color transmission.
function writeWaterSky(dir,width,height){
  const cases=[];
  for(const [id,color] of [[1,[255,0,0]],[2,[0,0,255]]]){
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({near:.2,far:40,aspect:width/height,fov:48})
      .setPosition(0,3,6).lookAt(0,0,0);
    const raw=()=>Uint8Array.from(Array.from({length:16},()=>[...color,255]).flat());
    const faces=Array.from({length:6},()=>({width:4,height:4,data:raw()}));
    const cube=new CubeTexture3D(faces,{colorSpace:'srgb',mipmaps:false,magFilter:'nearest',minFilter:'nearest'});
    scene.background=scene.environment=cube;scene.environmentIntensity=0;
    const water=new Water3D({width:8,depth:8,segments:4,color:0xffffff,amplitude:0,wavelength:7,clarity:1});
    water.material.reflectionStrength=0;water.material.attenuationDistance=100000;water.material.attenuationColor.fill(1);
    water.material.environmentIntensity=0;water.material.roughness=0;water.material.shader.uniforms[13]=0;water.material.shader.uniforms[14]=0;
    scene.addChild(water);
    const registry=createNativeWorldPageRegistry(),live=registry.capture(scene);
    const pages=new Map(live.filter(p=>p.worldColor).map(p=>[p.source,p.slot]));
    const dataPages=new Map(live.filter(p=>p.worldData).map(p=>[p.source,p.slot]));
    const name='metal-water-sky-'+id,uploads=live.map(p=>{
      const file=name+'-page-'+p.slot+'.rgba';writeFileSync(join(dir,file),p.pixels());
      return {slot:p.slot,width:p.width,height:p.height,file,worldColor:p.worldColor,worldData:p.worldData};
    });
    const world=createPortableWorld3D(()=>({scene,camera,post:{}}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,
      composableWater:true,composableIbl:true,composableSkyCube:true,composableReflection:true,composablePost:true});
    const hud=new Uint8Array(24),v=new DataView(hud.buffer);[0x32524745,id,width,height,0,0].forEach((n,i)=>v.setUint32(4*i,n,true));
    const packet=Buffer.from(world.encode(hud,pages,1,-1,dataPages));assert.equal(packet.toString('ascii',0,4),'E3DB');
    const batches=packet.readUInt32LE(168);for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,id,i));
    writeFileSync(join(dir,name+'.bin'),packet);cases.push({name,id,batches,pages:uploads,red:id===1});
    registry.dispose();cube.dispose();water.reflection.dispose();
  }
  writeFileSync(join(dir,'metal-water-sky.json'),JSON.stringify({width,height,cases}));
}
