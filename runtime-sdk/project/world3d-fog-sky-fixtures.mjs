// SPDX-License-Identifier: Apache-2.0
// Common GLES/Metal corpus uses the real scene also driven by physical hosts.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createFogSkyProbeScenario} from './world3d-fog-sky-probe.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';
export function writeWorldFogSkyFixtures(dir){
  const probe=createFogSkyProbeScenario(),{width,height,edge,scene}=probe;
  const registry=createNativeWorldPageRegistry(),makeWorld=()=>createPortableWorld3D(probe.view,{
    composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableLighting:true,composableLinearFog:true,composableIbl:true,composableSkyCube:true,composableReflection:true,composablePost:true});
  // Recovery acknowledges the refreshed mirror at this tick, so use a second
  // encoder lineage rather than changing the sequential un-recovered lineage.
  const world=makeWorld(),recoveryWorld=makeWorld();
  const cases=[],live=new Map();let prior=[];
  function save(state,recover=true){
    const {name,id}=state;
    const next=registry.capture(scene),uploads=[],releases=[],nextSlots=new Set(next.map(p=>p.slot));
    for(const p of prior)if(!nextSlots.has(p.slot)){releases.push(p.slot);live.delete(p.slot);}
    for(const p of next)if(!prior.includes(p)){
      const file=name+'-page-'+p.slot+'.rgba';writeFileSync(join(dir,file),p.pixels());
      const row={slot:p.slot,width:p.width,height:p.height,worldColor:p.worldColor,worldData:p.worldData,file};
      uploads.push(row);live.set(p.slot,row);
    }
    const pages=new Map(next.filter(p=>p.worldColor).map(p=>[p.source,p.slot]));
    const dataPages=new Map(next.filter(p=>p.worldData).map(p=>[p.source,p.slot]));
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    function write(stem,bytes,owner=world){const packet=Buffer.from(bytes),batches=packet.readUInt32LE(168);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),owner.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;}
    const batches=write(name,world.encode(hud,pages,1,id-1,dataPages));
    recoveryWorld.encode(hud,pages,1,id-1,dataPages);
    const recoveryBatches=recover?write(name+'.recover',recoveryWorld.recover(1,id),recoveryWorld):undefined;
    cases.push({name,batches,uploads,releases,livePages:[...live.values()],...state,recover,recoveryBatches,allocatesCube:state.cube&&uploads.length>0,zeroUpload:id>1&&batches===0});
    prior=next;
  }

  for(let id=1;id<=probe.stepCount;id++)save(probe.step(id));
  registry.dispose();probe.close();
  writeFileSync(join(dir,'world-fog-sky-composable.json'),JSON.stringify({width,height,edge,cases}));
}
