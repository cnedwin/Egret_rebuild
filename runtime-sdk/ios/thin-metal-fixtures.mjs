// SPDX-License-Identifier: Apache-2.0
// The same procedural authored scenes as the GLES receipt. Metal main
// transmission explicitly retains a scene-linear PST1 target; the refreshed
// mirror already has a readable private color attachment.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {createThinOnlyProbe,createThinMirrorProbe,createCombinedThinWaterProbe} from '../project/world3d-thin-transmission-probe.mjs';

function lane(packet,kind){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-n;
  if(!n||v.getUint32(start,true)!==0x31584657)return;
  for(let at=start+16;at<start+n;){const k=v.getUint32(at,true),s=v.getUint32(at+4,true);
    if(k===kind)return new DataView(packet.buffer,packet.byteOffset+at+8,s);at+=8+s;}
}
export function writeMetalThinFixtures(dir){
  mkdirSync(dir,{recursive:true});const profiles=[];
  const options={composableWorld3D:true,residentGeometry:true,streamGeometry:true,
    composableReflection:true,composablePost:true,composableWater:true,composableThinTransmission:true};
  function hud(width,height,id){const b=new Uint8Array(24),v=new DataView(b.buffer);
    [0x32524745,id,width,height,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return b;}
  function write(stem,id,packet,owner){
    const batches=new DataView(packet.buffer,packet.byteOffset,packet.byteLength).getUint32(168,true);
    assert.equal(Buffer.from(packet).toString('ascii',0,4),'E3DB');
    writeFileSync(join(dir,stem+'.bin'),packet);
    for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),owner.geometryBatch(1,id,i));
    return batches;
  }
  const direct=createThinOnlyProbe();
  try{
    direct.step(0);direct.step(1);
    const owner=createPortableWorld3D(direct.view,options);
    const packet=owner.encode(hud(direct.width,direct.height,1),new Map(),1,-1);
    assert.ok(lane(packet,0x314e5254));assert.ok(!lane(packet,0x31545350));
    profiles.push({name:'direct-main-refusal',cases:[{name:'metal-thin-refused-direct',id:1,refuse:true,
      batches:write('metal-thin-refused-direct',1,packet,owner),targetBytes:0}]});
  }finally{direct.close();}

  for(const [name,make] of [['thin-only',()=>createThinOnlyProbe({forceHdr:true})],
    ['thin-mirror',createThinMirrorProbe],['water-thin',createCombinedThinWaterProbe]]){
    const probe=make(),{width,height}=probe;
    const view=()=>{const value=probe.view();return name==='water-thin'?{...value,post:value.post??{}}:value;};
    const owner=createPortableWorld3D(view,options),recovery=createPortableWorld3D(view,options),cases=[];
    try{
      for(let id=0;id<probe.stepCount;id++){
        const step=probe.step(id),p=owner.encode(hud(width,height,id),new Map(),1,id-1),
          trn=lane(p,0x314e5254),wat=lane(p,0x31544157),ref=lane(p,0x31464552),stem='metal-'+step.name;
        const total=new DataView(p.buffer,p.byteOffset,p.byteLength).getUint32(16,true)&0xffff;
        const mainCount=ref?.getUint32(32,true)??total;
        const indices=new Set(Array.from({length:trn?.getUint32(16,true)??0},(_,i)=>trn.getUint32(24+i*16,true)));
        const mainThin=[...indices].some(index=>index<mainCount),waterRows=wat?.getUint32(12,true)??0,
          mirrorThin=ref&&Array.from({length:ref.getUint32(36,true)},(_,i)=>ref.getUint32(128+4*i,true)).some(index=>indices.has(index));
        const targetBytes=(waterRows?12:mainThin?8:0)*width*height+
          (mirrorThin?4*ref.getUint32(16,true)*ref.getUint32(20,true):0);
        assert.ok(!(waterRows||mainThin)||lane(p,0x31545350));
        const batches=write(stem,id,p,owner);
        recovery.encode(hud(width,height,id),new Map(),1,id-1);
        const recoveryBatches=write(stem+'.recover',id,recovery.recover(1,id),recovery);
        cases.push({...step,name:stem,id,batches,recoveryBatches,targetBytes,
          sameAs:step.sameAs&&'metal-'+step.sameAs,differentFrom:step.differentFrom&&'metal-'+step.differentFrom});
      }
    }finally{probe.close();}
    profiles.push({name,cases});
  }
  writeFileSync(join(dir,'metal-thin-transmission.json'),JSON.stringify({width:144,height:96,profiles}));
}
