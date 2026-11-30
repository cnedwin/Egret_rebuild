// SPDX-License-Identifier: Apache-2.0
// Reuse the real Water3D probe and its exact authored scene/actions. Only the
// native Metal profile requires a readable HDR scene target (PST1).
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createWaterProbeScenario} from '../project/world3d-water-probe.mjs';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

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
}
