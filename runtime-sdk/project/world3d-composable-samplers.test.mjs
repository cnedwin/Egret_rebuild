// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene3D,Mesh3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createEngine} from '@egret/engine';
import {analyzeGameCapabilities} from './game-capabilities.mjs';

const base={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
const SMP1=0x31504d53;
const hud=id=>{const h=new Uint8Array(24),v=new DataView(h.buffer);[0x32524745,id,144,96,0,0].forEach((x,i)=>v.setUint32(i*4,x,true));return h;};
function fixture(){
  const scene=new Scene3D(),camera=createPerspectiveCamera3D().setPosition(0,0,6);
  const source={width:2,height:2,data:new Uint8Array(16)};
  const color=new Texture3D(source,{wrapS:'clamp',wrapT:'clamp',anisotropy:2});
  const data=new Texture3D(source,{colorSpace:'linear',wrapS:'mirror',magFilter:'nearest',minFilter:'nearest',mipmaps:false});
  const material=createStandardMaterial3D({map:color,normalMap:data});
  const mesh=new Mesh3D(createPlaneGeometry3D({width:2,height:2}),material);scene.addChild(mesh);
  return {scene,camera,color,data,material,pages:new Map([[source,7]]),dataPages:new Map([[source,8]])};
}
function lanes(packet){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),word=o=>v.getUint32(o,true);
  assert.equal(word(0),0x42443345);
  const len=word(16)>>>16,start=packet.length-word(8)-len;
  assert.equal(word(start),0x31584657);
  let at=start+16,rows;
  for(let i=0;i<word(start+8);i++){
    const kind=word(at),size=word(at+4);
    if(kind===SMP1){
      assert.equal(word(at+8),SMP1);
      rows=Array.from({length:word(at+12)},(_,r)=>[word(at+16+12*r),word(at+20+12*r),word(at+24+12*r)]);
      assert.equal(size,8+12*rows.length);
    }
    at+=8+size;
  }
  assert.equal(at,start+len);
  return {rows,batches:word(168),aux:packet.slice(start,start+len)};
}
test('v8 preserves independently addressed color/data samplers and immutable recovery',()=>{
  const f=fixture();
  const old=createPortableWorld3D(()=>f,base);
  assert.throws(()=>old.encode(hud(0),f.pages,1,-1,f.dataPages),/sampler/i);
  assert.throws(()=>createPortableWorld3D(()=>f,{...base,composableSamplers:1}),/sampler/i);
  const world=createPortableWorld3D(()=>f,{...base,composableSamplers:true});
  assert.ok(world.composableSamplers);
  const packet=lanes(world.encode(hud(0),f.pages,1,-1,f.dataPages));
  assert.deepEqual(packet.rows,[[0,0,1|4|128],[0,2,2|16|32|64]]);
  f.color.wrapS='repeat';f.color.anisotropy=1;
  const delta=lanes(world.encode(hud(1),f.pages,1,0,f.dataPages));
  assert.deepEqual(delta.rows,[[0,0,4],[0,2,2|16|32|64]]);
  assert.equal(delta.batches,0);
  f.color.wrapT='mirror';assert.deepEqual(lanes(world.recover(1,1)).aux,delta.aux);
  f.color.anisotropy=17;assert.throws(()=>world.encode(hud(2),f.pages,1,1,f.dataPages),/sampler/i);
  f.color.anisotropy=2;f.color.magFilter='nearest';
  assert.throws(()=>world.encode(hud(2),f.pages,1,1,f.dataPages),/sampler/i);
  f.color.magFilter='linear';f.color.anisotropy=1;f.color.offset[0]=.1;
  assert.throws(()=>world.encode(hud(2),f.pages,1,1,f.dataPages),/sampler/i);
});
test('v8 sampler opt-in is gated on actual host and packet',async()=>{
  const f=fixture(),world=createPortableWorld3D(()=>f,{...base,composableSamplers:true});let current=world;
  const open=async host=>{const engine=await createEngine({host});return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
  const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const old=createPortableScene({},open,'v7',config);await assert.rejects(old.start(),/samplers/i);await old.close().catch(()=>{});
  const packet=world.encode(hud(0),f.pages,1,-1,f.dataPages);
  current={...world,composableSamplers:undefined,encode:()=>packet,recover:()=>packet};
  const guard=createPortableScene({},open,'v8',{...config,composableSamplers:true});await guard.start();
  try{
    assert.throws(()=>guard.frame(0,1,-1),/sampler.*packet/i);
    assert.throws(()=>guard.recoverWorldFrame(1,0),/sampler.*packet/i);
  }finally{await guard.close();}
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableSamplers'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);assert.equal(report.profile.composableVersion,8);
  }
});
