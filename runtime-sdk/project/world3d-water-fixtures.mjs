// SPDX-License-Identifier: Apache-2.0
// Emit the actual native packets for the same authored hardware scene used by portable hosts.
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {createWaterProbeScenario} from './world3d-water-probe.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';

export function writeWaterFixtures(out){
  const probe=createWaterProbeScenario(),{width:W,height:H}=probe;
  const world=createPortableWorld3D(probe.view,{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableWater:true,composableReflection:true,composablePost:true});
  const hud=id=>{const b=new Uint8Array(24),v=new DataView(b.buffer);[0x32524745,id,W,H,0,0].forEach((n,i)=>v.setUint32(4*i,n,true));return b;};
  function lane(packet,kind){const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-n;
    if(!n||v.getUint32(start,true)!==0x31584657)return undefined;for(let at=start+16;at<start+n;){const k=v.getUint32(at,true),s=v.getUint32(at+4,true);if(k===kind)return new DataView(packet.buffer,packet.byteOffset+at+8,s);at+=8+s;}return undefined;}
  mkdirSync(out,{recursive:true});const cases=[];
  function save(label,id,previous,recover){
    const packet=world.encode(hud(id),new Map(),1,previous);
    const n=new DataView(packet.buffer).getUint32(168,true),w=lane(packet,0x31544157),r=lane(packet,0x31464552);
    const copy=f=>writeFileSync(path.join(out,f[0]),f[1]);
    copy([label+'.bin',packet]);for(let i=0;i<n;i++)copy([label+'.batch'+i,world.geometryBatch(1,id,i)]);
    const row={name:label,batches:n,bytes:packet.length,waterRows:w?.getUint32(12,true)??0,mirrorTone:w?.getUint32(16,true)??0,reflectionUpdate:r?Boolean(r.getUint32(28,true)&1):null,recover};
    if(recover){const full=world.recover(1,id),count=new DataView(full.buffer).getUint32(168,true);row.recoveryBatches=count;copy([label+'.recover.bin',full]);for(let i=0;i<count;i++)copy([label+'.recover.batch'+i,world.geometryBatch(1,id,i)]);}
    cases.push(row);return row;
  }
  let previous=-1;
  try{for(let id=0;id<probe.stepCount;id++){
    const state=probe.step(id);save(state.name,id,previous,state.recover);
    // Constructing exact recovery claims the refreshed mirror state. The subsequent ordinary
    // fixture therefore resets rather than referring to an unsubmitted recovery predecessor.
    previous=state.recover?-1:id;
  }}finally{probe.close();}
  writeFileSync(path.join(out,'native-water.json'),JSON.stringify({physical:[W,H],cases},null,2)+'\n');
}
