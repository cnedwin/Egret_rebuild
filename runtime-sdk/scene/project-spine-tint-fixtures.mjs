// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {copyImageData2DPixels,createEngine} from '@egret/engine';
import {Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
import {createSpineContentLoader,createSpineInstance,createSpineDisplay} from '@egret/spine';
import {fixture,ports} from '../../packages/spine/test/fixtures.mjs';
import {renderingSource} from '../../packages/spine/test/renderingFixture.mjs';
import {captureHost} from './scene.mjs';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {encodeProjectFrame} from './project-frame.mjs';
import {CASES,LOGICAL,BACKGROUND,pixelSource,tintOracle,createSpineTintProbe,spineTintProbes} from './project-spine-tint-probe.mjs';

async function originalSpine(){
 const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
 const rawA=[80,120,160,255],rawB=[200,80,40,192];
 const source=renderingSource({blend:'screen',mesh:true,weighted:true,tint:true});
 const data=fixture({skeleton:source,pagePixels:{e_a:pixelSource(rawA),e_b:pixelSource(rawB)}});
 const loader=createSpineContentLoader(engine,engine.createScope(),data.manifest,ports(data).factory);
 const group=loader.load(scope,['e_json']);await group.ready;
 const player=createSpineInstance(group.getSpine('e_json'),scope);
 const display=createSpineDisplay(player,scope,{colorProfile:'egret-shared-linear/1'});
 engine.stage.addChild(display.node);display.node.x=10;display.node.y=8;
 const frame=engine.captureSharedFrame({width:LOGICAL[0],height:LOGICAL[1],clearColor:0x204060,clearAlpha:1,outputAlpha:'opaque'});
 const cmds=frame.commands.filter(c=>c.kind==='mesh');
 assert.equal(cmds.length,2);const second=cmds[1],g=frame.geometries[second.geometryIndex];
 assert.equal(frame.materials[second.materialIndex].blend,'screen');assert.ok(g.darkColors[0]>0&&g.vertexCount===4&&g.indexCount===6);
 const pages=new Map(),uploads=[];
 for(const row of frame.pages){const image=row.source,slot=pages.size+1;pages.set(image,slot);uploads.push({slot,width:image.width,height:image.height,pixels:copyImageData2DPixels(image)});}
 const tinted={vertexLight:[128/255,1,128/255,128/255],vertexDark:[128/255,64/255,32/255],blend:'screen'};
 const expected=[[2,2,...BACKGROUND,2],[8,8,...rawA.slice(0,3),2],[12,8,...tintOracle(rawB,rawA,tinted),2],[16,8,...tintOracle(rawB,BACKGROUND,tinted),2]];
 return {pages,uploads,expected,capture:()=>frame,async close(){try{scope.dispose();await loader.close();}finally{await engine.dispose();}}};
}
/** Real shared captures plus an independent analytical pixel oracle. */
export async function writeSpineTintFixtures(dir){
 const cases=[];
 // This authored Spine numerical corpus is first-party, not an Editor export.
 for(const [index,row] of [...CASES,{name:'spine-weighted',kind:'spine',format:'EGR8'}].entries()){
  const probe=row.kind==='spine'?await originalSpine():await createSpineTintProbe(row.kind),id=index+1;
  try{
   const pages=probe.uploads.map(p=>{const file=row.name+'-'+p.slot+'.rgba';writeFileSync(join(dir,file),p.pixels);return {slot:p.slot,width:p.width,height:p.height,file};});
   const capture=probe.capture(!!row.world);
   const hud=encodeProjectFrame(capture,id,probe.pages,{affineClip:true,spineTintScreen:true});
   let bytes=hud,recover=hud,batches=0,recoveryBatches=0;
   if(row.world){
    const scene=new Scene3D();scene.background=[1,1,0];const camera=createPerspectiveCamera3D({aspect:LOGICAL[0]/LOGICAL[1]}).setPosition(0,0,4).lookAt(0,0,0);scene.addChild(camera);
    const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true});
    bytes=world.encode(hud,new Map(),1,id-1);recover=world.recover(1,id);
    const writeBatches=(packet,stem)=>{const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),count=v.getUint32(168,true);for(let i=0;i<count;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));return count;};
    batches=writeBatches(bytes,row.name);recoveryBatches=writeBatches(recover,row.name+'.recover');
   }
   assert.equal(Buffer.from(bytes).toString('ascii',0,4),row.format,row.name);
   writeFileSync(join(dir,row.name+'.bin'),bytes);writeFileSync(join(dir,row.name+'.recover.bin'),recover);
   cases.push({...row,id,physical:LOGICAL,pages,batches,recoveryBatches,recover:true,expected:probe.expected??spineTintProbes(row.kind)});
  }finally{await probe.close();}
 }
 writeFileSync(join(dir,'project-spine-tint.json'),JSON.stringify({logical:LOGICAL,cases}));
}
