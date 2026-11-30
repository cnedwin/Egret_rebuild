// SPDX-License-Identifier: Apache-2.0
// Genuine Egret capture of two retained layers. The oracle follows authored
// colors/coverage and positions, not decoded vertices or a cached GPU image.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Bitmap,Sprite,createAssetRef,createAssetType,createEngine,createImageData2D,createTexture,isTexture} from '@egret/engine';
import {captureHost} from './scene.mjs';
import {encodeProjectFrame} from './project-frame.mjs';
import {encodeLayerBake,encodeLayerFrame,encodeLayerRelease} from './project-static-layers.mjs';

const physical=[32,24],logical=[16,12],sourceSize=[2,2],tile=4*4*4;
const black=[0,0,0],red=[255,0,0],green=[0,188,0],blue=[0,0,255],magenta=[255,0,255],cyan=[0,255,255];
const probe=(x,y,color,tolerance=1)=>[x,y,...color,tolerance];
const first=Uint8Array.from([255,0,0,255,0,255,0,128, 0,0,255,255,255,255,255,0]);
const second=first.slice();second.set([0,255,255,255]);

async function imageBake(bytes,revision){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  try {
    const image=createImageData2D({width:2,height:2,pixels:bytes});
    const type=createAssetType('rsdk-layer-pixel-fixture',isTexture);
    engine.assets.register(type,{async load(){return createTexture(image);},dispose(texture){texture.dispose();}});
    const lease=scope.use(await engine.assets.acquire(createAssetRef(type,'tile')));
    const bitmap=engine.stage.addChild(scope.use(new Bitmap(lease)));bitmap.scaleX=bitmap.scaleY=2;
    const frame=engine.captureSharedFrame({width:4,height:4,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
    const page=frame.pages.find(page=>!page.builtin)?.source;assert(page);
    return encodeLayerBake(frame,1,revision,new Map([[page,1]]));
  } finally{scope.dispose();await engine.dispose();}
}
async function solidFrames(){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  try {
    const sprite=engine.stage.addChild(scope.use(new Sprite()));
    sprite.graphics.beginFill(0xffff00,.5).drawRect(0,0,4,4).endFill();
    const layer=engine.captureSharedFrame({width:4,height:4,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
    const bake=encodeLayerBake(layer,2,1,new Map());
    sprite.graphics.clear().beginFill(0xff00ff).drawRect(6,4,2,2).endFill();
    const foreground=engine.captureSharedFrame({width:logical[0],height:logical[1],clearColor:0,clearAlpha:1,outputAlpha:'opaque'});
    return {bake,foreground:encodeProjectFrame(foreground,1,new Map())};
  } finally{scope.dispose();await engine.dispose();}
}
export async function writeStaticLayerFixtures(dir){
  const a1=await imageBake(first,1),a2=await imageBake(second,2),{bake:b,foreground}=await solidFrames();
  const pos=(id,revision,x=2,y=2,width=8,height=8)=>({id,revision,x,y,width,height});
  const a=pos(1,1),changed=pos(1,2),upper=pos(2,1,3,3,4,4);
  const operations=[];
  function file(name,bytes){const filename=name+'.bin';writeFileSync(join(dir,filename),bytes);return filename;}
  function add(name,op,bytes,ready,extra={}){operations.push({name,op,bytes,ready,accept:true,...extra});}
  function upload(name,raw){const filename=name+'.rgba';writeFileSync(join(dir,filename),raw);add(name,'upload',0,0,{slot:1,width:sourceSize[0],height:sourceSize[1],file:filename});}
  function bake(name,packet,bytes,ready,accept=true){add(name,'bake',bytes,ready,{file:file(name,packet),accept});}
  function draw(name,rows,bytes,ready,extra={}){add(name,'draw',bytes,ready,{file:file(name,encodeLayerFrame(foreground,rows)),drawCalls:rows.length,...extra});}
  upload('source-first',first);bake('bake-a1',a1,tile,1);
  const original=[probe(0,0,black),probe(6,6,red),probe(17,6,green),probe(6,17,blue),probe(17,17,black),probe(13,9,magenta)];
  draw('original',[a],tile,1,{probes:original});
  const moved={...pos(1,1,4,1),effect:{bounds:{x:4,y:1,width:2,height:2},multiply:[.5,1,1],add:[0,0,.25]}};
  draw('moved-lit',[moved],tile,1,{probes:[probe(9,3,[188,0,137],2),probe(13,3,red),probe(17,3,green),probe(13,9,magenta)]});
  add('source-retired','releasePage',tile,1,{slot:1});
  draw('without-source',[a],tile,1,{sameAs:'original',probes:original});
  bake('failed-replacement',a2,tile,1,false);
  draw('failed-keeps-old',[a],tile,1,{sameAs:'original'});
  const secondFile='source-second.rgba';writeFileSync(join(dir,secondFile),second);
  add('source-replaced','upload',tile,1,{slot:1,width:2,height:2,file:secondFile});
  bake('bake-a2',a2,tile,1);
  draw('stale-placement',[a],tile,1,{accept:false});
  draw('replacement',[changed],tile,1,{probes:[probe(6,6,cyan),probe(17,6,green),probe(17,17,black)]});
  bake('bake-b',b,tile*2,2);
  const overlap=[probe(8,8,[188,255,188],2),probe(13,9,magenta),probe(17,6,green),probe(17,17,black)];
  draw('overlap',[changed,upper],tile*2,2,{probes:overlap});
  // Native context retirement discards target textures, not the source wire.
  add('reset-context','reset',0,0);
  draw('before-recovery',[changed,upper],0,0,{accept:false});
  add('restore-source','upload',0,0,{slot:1,width:2,height:2,file:secondFile});
  bake('restore-a2',a2,tile,1);bake('restore-b',b,tile*2,2);
  draw('recovered',[changed,upper],tile*2,2,{sameAs:'overlap',probes:overlap});
  add('stale-release','release',tile*2,2,{file:file('stale-release',encodeLayerRelease(1,1)),accept:false});
  add('release-a2','release',tile,1,{file:file('release-a2',encodeLayerRelease(1,2))});
  draw('after-retire-stale',[changed,upper],tile,1,{accept:false});
  draw('just-b',[upper],tile,1,{probes:[probe(8,8,[188,188,0],2),probe(13,9,magenta),probe(17,6,black)]});
  add('release-b','release',0,0,{file:file('release-b',encodeLayerRelease(2,1))});
  add('release-restored-source','releasePage',0,0,{slot:1});
  writeFileSync(join(dir,'native-static-layers.json'),JSON.stringify({physical,logical,operations}));
}
