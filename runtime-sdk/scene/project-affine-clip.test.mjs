// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createCapturedProjectEncoder,encodeProjectFrame} from './project-frame.mjs';

const matrix={a:1,b:0,c:0,d:1,tx:0,ty:0};
const axis={matrix,rect:{x:2,y:3,width:14,height:12}};
const affine={matrix:{a:1,b:.5,c:.25,d:1,tx:4,ty:3},rect:{x:0,y:0,width:4,height:6}};
const page={width:4,height:4},ids=new Map([[page,1]]);
const neutral={light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',magFilter:'nearest',minFilter:'nearest',
  addressU:'clamp-to-edge',addressV:'clamp-to-edge',mipLevel:0,maxAnisotropy:1};
const quad={kind:'rect',rect:{x:0,y:0,width:18,height:18},fillColor:0xffaa33,fillAlpha:1,
  materialIndex:0,opacity:1,matrix,clips:[]};
const geom={vertexCount:3,indexCount:3,triangleCount:1,positions:[0,0,18,0,0,18],uvs:[0,0,1,0,0,1],
  lightColors:Array(12).fill(1),indices:[0,1,2]};
const mesh={kind:'mesh',regionIndex:0,geometryIndex:0,materialIndex:0,opacity:1,matrix,clips:[axis,affine]};
const frame={profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',targetRepresentation:'egret.srgb-pma8-target/1',
  width:32,height:24,outputAlpha:'opaque',clearColor:0,clearAlpha:1,pages:[{source:page}],materials:[neutral],
  regions:[{pageIndex:0,packed:{x:0,y:0,width:4,height:4},logicalWidth:4,logicalHeight:4,trimX:0,trimY:0,quarterTurn:0}],
  geometries:[geom]};
const put=(commands,options={affineClip:true})=>encodeProjectFrame({...frame,commands},7,ids,options);
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const word=(v,at)=>v.getUint32(at,true),float=(v,at)=>v.getFloat32(at,true);
const clipped={...quad,clips:[axis,affine]};

test('affine clip is independent, deduplicated by exact inverse rect and preserves axis-only packet bytes',()=>{
  const plain={...quad,clips:[axis]};
  assert.deepEqual(put([plain]),put([plain],{}));
  assert.throws(()=>put([clipped],{}),/non-axis-aligned/);
  const v=view(put([clipped,mesh,quad]));
  assert.equal(word(v,0),0x37524745);
  assert.equal(word(v,20),3);
  assert.equal(word(v,24),1);assert.equal(word(v,28),52);assert.equal(word(v,32),1);
  const expected=[8/7,-4/7,-2/7,8/7,-26/7,-8/7,0,0,4,6].map(Math.fround);
  assert.deepEqual(Array.from({length:10},(_,i)=>float(v,36+4*i)),expected);
  const first=76,second=first+72,third=second+116;
  assert.equal(word(v,first),256);assert.equal(word(v,first+68),1);
  assert.deepEqual([48,52,56,60].map(p=>float(v,first+4+p)),[2,3,16,15]);
  assert.equal(word(v,second),258);assert.equal(word(v,second+112),1);
  assert.equal(word(v,third),0);assert.equal(v.byteLength,third+68);
});

test('effect composition and normal draw share a clip set; cached writer emits current set indices',()=>{
  const enter={kind:'barrier',reason:'effect-enter',boundaryId:4,effect:{clips:[axis,affine],matrix,blurRadius:2}};
  const exit={kind:'barrier',reason:'effect-exit',boundaryId:4};
  const v=view(put([enter,clipped,exit,quad]));
  assert.equal(word(v,24),1);assert.equal(word(v,28),52);
  assert.equal(word(v,76),128);assert.equal(word(v,80),18);assert.equal(float(v,100),2);
  assert.equal(word(v,104),1);assert.equal(word(v,108),256);assert.equal(word(v,176),1);
  assert.equal(word(v,180),129);assert.equal(word(v,184),0);
  const another={...quad,clips:[{...affine,rect:{...affine.rect,x:1}}]};
  const writer=createCapturedProjectEncoder({affineClip:true});
  for(const commands of [[clipped],[clipped],[another,clipped],[clipped,another],[quad]]){
    const input={...frame,commands};
    assert.deepEqual(writer.encode(input,7,ids),put(commands));
  }
});

test('zero-area affine clip empties the draw; unrepresentable inverse and bounded clip tables refuse',()=>{
  const zero={...clipped,clips:[{...affine,rect:{x:0,y:0,width:0,height:1}}]};
  const v=view(put([zero]));
  assert.equal(word(v,0),0x32524745);
  assert.deepEqual([48,52,56,60].map(at=>float(v,24+at)),[0,0,0,0]);
  const singular={...affine,matrix:{a:1,b:2,c:2,d:4,tx:0,ty:0}};
  assert.equal(word(view(put([{...quad,clips:[singular]}])),0),0x32524745);
  const almost={...affine,matrix:{a:1,b:1,c:1,d:1+1e-13,tx:0,ty:0}};
  assert.throws(()=>put([{...quad,clips:[almost]}]),/inverse|clip transform/i);
  assert.throws(()=>put([{...quad,clips:Array.from({length:9},(_,i)=>({...affine,rect:{...affine.rect,x:i}}))}]),/clip.*limit/i);
  assert.throws(()=>put(Array.from({length:129},(_,i)=>({...quad,clips:[{...affine,rect:{...affine.rect,x:i}}]}))),/clip.*limit/i);
});

// Exercise the actual public display tree, not only hand-written frame commands.
test('public rotated and skewed Sprite ancestors capture affine clips on draws and isolated effects',async()=>{
  const {captureHost}=await import('./scene.mjs');
  const {createEngine,Sprite}=await import('@egret/engine');
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  try{
    const parent=engine.stage.addChild(scope.use(new Sprite()));
    parent.x=22;parent.y=8;parent.rotation=32;
    parent.clipRect={x:0,y:0,width:18,height:12};
    const child=parent.addChild(scope.use(new Sprite()));
    child.x=4;child.scaleX=-1.5;child.skewY=12;
    child.clipRect={x:0,y:0,width:10,height:8};
    child.graphics.beginFill(0xffdddd).drawRect(-3,-3,20,20).endFill();
    child.renderEffect={blurRadius:1};
    const capture=()=>engine.captureSharedFrame({width:64,height:48});
    const frame1=capture();
    assert.ok(frame1.commands.some(command=>command.reason==='effect-enter'&&command.effect.clips.length));
    assert.throws(()=>encodeProjectFrame(frame1,2,new Map()),/non-axis-aligned/);
    const bytes=encodeProjectFrame(frame1,2,new Map(),{affineClip:true});
    const v=view(bytes);
    assert.equal(word(v,0),0x37524745);
    assert.ok(word(v,24)>0);
    assert.deepEqual(createCapturedProjectEncoder({affineClip:true}).encode(frame1,2,new Map()),bytes);
    parent.rotation=0;child.skewY=0;
    const axisFrame=capture();
    const oldBytes=encodeProjectFrame(axisFrame,3,new Map());
    assert.equal(word(view(oldBytes),0),0x36524745);
    assert.deepEqual(encodeProjectFrame(axisFrame,3,new Map(),{affineClip:true}),oldBytes);
  }finally{scope.dispose();await engine.dispose();}
});

test('only explicit composable World3D accepts the newer transparent EGR7 HUD and retains it for recovery',async()=>{
  const {createAffineClipProbe}=await import('./project-affine-clip-probe.mjs');
  const {Scene3D,createPerspectiveCamera3D}=await import('@egret/engine/world3d');
  const {createPortableWorld3D}=await import('../project/portable-world3d.mjs');
  const probe=await createAffineClipProbe('nested');
  try{
    const hud=encodeProjectFrame(probe.capture(true),1,probe.pages,{affineClip:true});
    assert.equal(word(view(hud),0),0x37524745);
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.2}).setPosition(0,0,4).lookAt(0,0,0);
    scene.addChild(camera);
    const old=createPortableWorld3D(()=>({scene,camera}),{skinning:true,residentGeometry:true,streamGeometry:true,advancedWorld3D:true});
    assert.throws(()=>old.encode(hud,new Map(),1,0),/transparent EGR2 HUD/);
    const current=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true});
    const bytes=current.encode(hud,new Map(),1,0);
    assert.equal(word(view(bytes),0),0x42443345);
    assert.deepEqual(bytes.slice(-hud.length),hud);
    assert.deepEqual(current.recover(1,1).slice(-hud.length),hud);
  }finally{await probe.close();}
});
