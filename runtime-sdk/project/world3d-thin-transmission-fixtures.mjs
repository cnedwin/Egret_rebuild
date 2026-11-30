// SPDX-License-Identifier: Apache-2.0
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createThinOnlyProbe,createThinMirrorProbe,createCombinedThinWaterProbe} from './world3d-thin-transmission-probe.mjs';
const thin=0x314e5254,water=0x31544157,reflect=0x31464552;
function lane(packet,kind){const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-n;
 if(!n||v.getUint32(start,true)!==0x31584657)return;
 for(let at=start+16;at<start+n;){const k=v.getUint32(at,true),s=v.getUint32(at+4,true);if(k===kind)return new DataView(packet.buffer,packet.byteOffset+at+8,s);at+=8+s;}
}
export function writeThinTransmissionFixtures(dir){
 mkdirSync(dir,{recursive:true});const profiles=[];
 for(const [name,make,withWater] of [['thin-only',createThinOnlyProbe,false],['thin-mirror',createThinMirrorProbe,false],['water-thin',createCombinedThinWaterProbe,true]]){
  const probe=make(),{width,height}=probe,options={composableWorld3D:true,residentGeometry:true,streamGeometry:true,
    composableReflection:true,composablePost:true,composableWater:withWater,composableThinTransmission:true};
  const world=createPortableWorld3D(probe.view,options),recoveryWorld=createPortableWorld3D(probe.view,options),cases=[];
  function hud(id){const b=new Uint8Array(24),v=new DataView(b.buffer);[0x32524745,id,width,height,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return b;}
  function write(stem,id,packet,owner){const batches=new DataView(packet.buffer,packet.byteOffset,packet.byteLength).getUint32(168,true);
    writeFileSync(join(dir,stem+'.bin'),packet);for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),owner.geometryBatch(1,id,i));return batches;}
  try{
   for(let id=0;id<probe.stepCount;id++){
    const state=probe.step(id),p=world.encode(hud(id),new Map(),1,id-1),batches=write(state.name,id,p,world),trn=lane(p,thin),wat=lane(p,water),ref=lane(p,reflect);
    const thinRows=trn?.getUint32(16,true)??0,indices=new Set(Array.from({length:thinRows},(_,i)=>trn.getUint32(24+i*16,true)));
    const mirrorThinRows=ref?Array.from({length:ref.getUint32(36,true)},(_,i)=>ref.getUint32(128+i*4,true)).filter(index=>indices.has(index)).length:0;
    const row={...state,batches,thinRows,waterRows:wat?.getUint32(12,true)??0,mirrorThinRows,reflectionUpdate:ref?Boolean(ref.getUint32(28,true)&1):null,zeroUpload:id>0&&batches===0};
    recoveryWorld.encode(hud(id),new Map(),1,id-1);
    row.recoveryBatches=write(state.name+'.recover',id,recoveryWorld.recover(1,id),recoveryWorld);cases.push(row);
   }
  }finally{probe.close();}
  profiles.push({name,cases});
 }
 writeFileSync(join(dir,'native-thin-transmission.json'),JSON.stringify({width:144,height:96,profiles}));
}
