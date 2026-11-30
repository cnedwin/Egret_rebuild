// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {encodeProjectFrame} from './project-frame.mjs';
import {CASES,LOGICAL,createAffineClipProbe,affineClipProbes} from './project-affine-clip-probe.mjs';

/** Independent display captures and top-left physical-pixel oracle. */
export async function writeAffineClipFixtures(dir){
  const cases=[];
  for(const [index,row] of CASES.entries()){
    const probe=await createAffineClipProbe(row.kind),id=index+1;
    try{
      const pages=probe.uploads.map(p=>{const file=`affine-${p.slot}.rgba`;writeFileSync(join(dir,file),p.pixels);return {slot:p.slot,width:p.width,height:p.height,file};});
      const hud=encodeProjectFrame(probe.capture(!!row.world),id,probe.pages,{affineClip:true});
      let bytes=hud,batches=0,recoveryBatches=0,recover=hud;
      if(row.world){
        const scene=new Scene3D();scene.background=[1,1,0];
        const camera=createPerspectiveCamera3D({aspect:LOGICAL[0]/LOGICAL[1]}).setPosition(0,0,4).lookAt(0,0,0);scene.addChild(camera);
        const legacy=createPortableWorld3D(()=>({scene,camera}),{skinning:true,residentGeometry:true,streamGeometry:true,advancedWorld3D:true});
        assert.throws(()=>legacy.encode(hud,new Map(),1,0),/transparent EGR2 HUD/,'old world profile cannot consume EGR7');
        const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true});
        bytes=world.encode(hud,new Map(),1,id-1);recover=world.recover(1,id);
        const writeBatches=(packet,stem)=>{const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),count=v.getUint32(168,true);for(let i=0;i<count;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));return count;};
        batches=writeBatches(bytes,row.name);recoveryBatches=writeBatches(recover,row.name+'.recover');
      }
      assert.equal(Buffer.from(bytes).toString('ascii',0,4),row.format,row.name);
      writeFileSync(join(dir,row.name+'.bin'),bytes);writeFileSync(join(dir,row.name+'.recover.bin'),recover);
      const probes=affineClipProbes(row.kind,row.physical);
      assert.ok(probes.some(p=>p[2]>0||p[4]>0)&&probes.some(p=>p[2]===0&&p[3]===0&&p[4]===0));
      // A distinct yellow world must survive in every transparent HUD pixel.
      const expected=row.world?probes.map(p=>p[2]===0&&p[3]===0&&p[4]===0?[p[0],p[1],255,255,0,p[5]]:p):probes;
      cases.push({...row,id,pages,batches,recover:true,recoveryBatches,expected});
    }finally{await probe.close();}
  }
  writeFileSync(join(dir,'project-affine-clips.json'),JSON.stringify({logical:LOGICAL,cases}));
}
