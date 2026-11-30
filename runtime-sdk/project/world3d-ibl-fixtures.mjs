// SPDX-License-Identifier: Apache-2.0
// Independent procedural, analytical IBL probes. Each color face is a real
// immutable RGBA page, and the same source packets drive GLES and Metal.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createIblProbeScenario} from './world3d-ibl-probe.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';

export function writeIblFixtures(dir){
  const {width,height,edge,scene,camera,faces,colors,rgba,step,stepCount}=createIblProbeScenario();
  const registry=createNativeWorldPageRegistry();
  const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,composableReflection:true,
    composableIbl:true,residentGeometry:true,streamGeometry:true});
  const cases=[],live=new Map();
  let priorPages=[];
  const exportPage=(name,page,pixels=page.pixels())=>{
    const file=name+'-page-'+page.slot+'.rgba';
    writeFileSync(join(dir,file),pixels);
    return {slot:page.slot,width:page.width,height:page.height,worldColor:page.worldColor,worldData:page.worldData,file};
  };
  function save({name,id,recover,directReplacement,cube,cubeBytes,allocatesCube,expected}){
    const next=registry.capture(scene),uploads=[],releases=[];
    const nextSlots=new Set(next.map(page=>page.slot));
    for(const old of priorPages)if(!nextSlots.has(old.slot)){releases.push(old.slot);live.delete(old.slot);}
    for(const page of next)if(!priorPages.includes(page)){
      const upload=exportPage(name,page);uploads.push(upload);live.set(upload.slot,upload);
    }
    // This lower-level probe explicitly re-publishes a native page under the
    // same slot even when the scene's cube id/version stays unchanged. The
    // renderer must retire the derived copy; cached GL names are not identity.
    if(directReplacement!==undefined){
      const page=next.find(p=>p.source===faces[directReplacement]);
      assert.ok(page);
      const upload=exportPage(name,page,rgba(colors()[directReplacement]));
      uploads.push(upload);live.set(upload.slot,upload);
    }
    const pages=new Map(next.filter(p=>p.worldColor).map(p=>[p.source,p.slot]));
    const dataPages=new Map(next.filter(p=>p.worldData).map(p=>[p.source,p.slot]));
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((v,i)=>h.setUint32(4*i,v,true));
    function write(stem,bytes){
      const packet=Buffer.from(bytes),batches=packet.readUInt32LE(168);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const batches=write(name,world.encode(hud,pages,1,id-1,dataPages));
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,uploads,releases,livePages:[...live.values()],cube,cubeBytes,allocatesCube,expected,recover,recoveryBatches});
    priorPages=next;
  }
  for(let id=1;id<=stepCount;id++)save(step(id,{nativeOnlyReplacement:true}));
  registry.dispose();
  writeFileSync(join(dir,'world-ibl-composable.json'),JSON.stringify({width,height,edge,cases}));
}
