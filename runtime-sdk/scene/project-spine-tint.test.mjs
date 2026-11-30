// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCapturedProjectEncoder,encodeProjectFrame} from './project-frame.mjs';

const matrix={a:1,b:0,c:0,d:1,tx:0,ty:0};
const page={width:4,height:4},slots=new Map([[page,1]]);
const neutral={light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',magFilter:'nearest',minFilter:'nearest',addressU:'clamp-to-edge',addressV:'clamp-to-edge',mipLevel:0,maxAnisotropy:1};
const tinted={...neutral,light:[.8,.7,.6,.5],dark:[.1,.2,.3],blend:'screen'};
const image={kind:'image',rect:{x:0,y:0,width:8,height:8},regionIndex:0,materialIndex:0,opacity:.625,matrix,clips:[]};
const mesh={kind:'mesh',regionIndex:0,geometryIndex:0,materialIndex:0,opacity:.75,matrix,clips:[]};
const geom={vertexCount:3,indexCount:3,triangleCount:1,positions:[0,0,8,0,0,8],uvs:[0,0,1,0,0,1],
  lightColors:[.4,.5,.7,.8,1,1,1,1,.3,.7,.2,.9],darkColors:[.2,.3,.4,0,0,0,.6,.1,.4],indices:[0,1,2]};
const frame={profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',targetRepresentation:'egret.srgb-pma8-target/1',width:12,height:12,outputAlpha:'opaque',clearColor:0,clearAlpha:1,pages:[{source:page}],
  regions:[{pageIndex:0,packed:{x:0,y:0,width:4,height:4},logicalWidth:4,logicalHeight:4,trimX:0,trimY:0,quarterTurn:0}],geometries:[geom]};
const put=(commands,materials=[tinted],options={spineTintScreen:true})=>encodeProjectFrame({...frame,commands,materials},5,slots,options);
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const word=(v,p)=>v.getUint32(p,true),f32s=(v,p,n)=>Array.from({length:n},(_,i)=>v.getFloat32(p+4*i,true));

test('EGR8 adds only used screen, per-vertex dark and material tint data and preserves EGR2–7',()=>{
  assert.deepEqual(put([image],[neutral]),put([image],[neutral],{}));
  assert.throws(()=>put([image],[tinted],{}),/Unsupported project material/);
  assert.throws(()=>put([mesh],[neutral],{}),/Unsupported project mesh vertex tint/);
  const v=view(put([image,mesh]));
  assert.equal(word(v,0),0x38524745);assert.equal(word(v,20),2);
  assert.equal(word(v,24),0);assert.equal(word(v,28),8);
  assert.equal(word(v,32),512|2048);
  assert.deepEqual(f32s(v,32+68,7),[...tinted.light,...tinted.dark].map(Math.fround));
  const second=32+68+28;
  assert.equal(word(v,second),2|32|512|1024|2048);
  assert.deepEqual(f32s(v,second+52+16,7),[...geom.lightColors.slice(0,4),...geom.darkColors.slice(0,3)].map(Math.fround));
  assert.deepEqual(f32s(v,second+52+44+32,3),[0,0,0]);
  const suffix=second+52+3*44+12;
  assert.deepEqual(f32s(v,suffix,7),[...tinted.light,...tinted.dark].map(Math.fround));
  assert.equal(v.byteLength,suffix+28);
  const clips=[{matrix:{a:1,b:.5,c:.25,d:1,tx:2,ty:1},rect:{x:0,y:0,width:6,height:6}}];
  const clipped={...image,clips};
  assert.deepEqual(put([clipped],[neutral],{affineClip:true,spineTintScreen:true}),put([clipped],[neutral],{affineClip:true}));
  const both=view(put([clipped],[tinted],{affineClip:true,spineTintScreen:true}));
  assert.equal(word(both,24),1);assert.equal(word(both,28),52);assert.equal(word(both,76),256|512|2048);
  assert.equal(word(both,76+68),1);assert.deepEqual(f32s(both,76+72,7),[...tinted.light,...tinted.dark].map(Math.fround));
});

test('EGR8 keeps an independent bounded tint profile and reuses captured records without stale coefficients',()=>{
  const writer=createCapturedProjectEncoder({spineTintScreen:true});
  for(const materials of [[tinted],[tinted],[neutral],[{...tinted,light:[1,1,1,1]}],[neutral]]){
    const input={...frame,commands:[image],materials};
    assert.deepEqual(writer.encode(input,5,slots),put([image],materials));
  }
  for(const invalid of [-.1,1.1,NaN,Infinity]){
    assert.throws(()=>put([image],[{...neutral,dark:[invalid,0,0]}]));
    const bad={...frame,commands:[mesh],materials:[neutral],geometries:[{...geom,darkColors:[invalid,...geom.darkColors.slice(1)]}]};
    assert.throws(()=>encodeProjectFrame(bad,5,slots,{spineTintScreen:true}));
  }
  for(const blend of ['erase','add-preserve'])assert.throws(()=>put([image],[{...neutral,blend}]),/Unsupported project material/);
});

test('wire-neutral coefficients do not produce an empty EGR8 extension',()=>{
  const near={...neutral,light:[1-Number.EPSILON,1,1,1],dark:[Number.MIN_VALUE,0,0]};
  assert.deepEqual(put([image],[near]),put([image],[neutral]));
  assert.throws(()=>put([image],[near],{}));
  const tiny={...geom,darkColors:[Number.MIN_VALUE,0,0,0,0,0,0,0,0]};
  const input={...frame,commands:[mesh],materials:[neutral],geometries:[tiny]};
  const bytes=encodeProjectFrame(input,5,slots,{spineTintScreen:true});
  assert.equal(word(view(bytes),0),0x35524745);
  assert.throws(()=>encodeProjectFrame(input,5,slots,{}));
});
