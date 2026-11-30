// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine,createImageData2D} from '@egret/engine';
import {createNativeAtlasLabels} from './native-atlas-labels.mjs';
import {captureHost} from '../scene/scene.mjs';

function raster() {
  let paints=0;
  return {
    measureTextInk(runs) {
      return runs.map(run=>{
        const width=Array.from(run.text).length*run.size*.8;
        return {width,ascent:run.size*.8,descent:run.size*.2,left:0,top:-run.size*.8,right:width,bottom:run.size*.2};
      });
    },
    drawText(width,height,runs) {
      paints++;
      const bytes=new Uint8Array(width*height*4);
      const color=Number.parseInt(runs[0].color.slice(1),16);
      for(let i=0;i<bytes.length;i+=4){bytes[i]=color>>>16;bytes[i+1]=color>>>8&255;bytes[i+2]=color&255;bytes[i+3]=255;}
      return createImageData2D({width,height,pixels:bytes});
    },
    get paints(){return paints;}
  };
}

test('64 multilingual styled atlas labels share native pages and expose genuine Engine bounds/leasing',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),provider=raster();
  const atlas=createNativeAtlasLabels({engine,scope,raster:provider,pixelRatio:2});
  try {
    const labels=await Promise.all(Array.from({length:64},(_,i)=>atlas.createAtlasLabel({
      text:'营建'+i+' Snow',fontFamily:'KaiTi',fontSize:18,fontWeight:600,color:0xffdd88,strokeWidth:1
    })));
    await Promise.all(labels.map(label=>label.ready));
    assert.equal(atlas.snapshot().labels,64);
    assert.equal(provider.paints,64);
    assert(atlas.pages.length<8,'labels share packed images, not one slot each');
    assert(labels.every(label=>label.bounds.width>40&&label.bounds.height>0));
    for(const [i,label] of labels.entries()) {
      label.display.x=i%8*85;label.display.y=(i/8|0)*30;
      engine.stage.addChild(label.display);
    }
    const frame=engine.captureSharedFrame({width:720,height:300,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
    assert(frame);
    const old=atlas.pages;
    await Promise.all(labels.slice(0,16).map((label,i)=>{label.set({text:'价格 '+i+' 元'});return label.ready;}));
    assert(atlas.pages.length<16);
    assert.notEqual(atlas.pages,old);
    for(const label of labels.slice(0,32))label.dispose();
    assert.equal(atlas.snapshot().labels,32);
    for(const label of labels.slice(32))label.dispose();
    assert.equal(atlas.pages.length,0);
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});

test('packing compacts generations without losing live labels, supports hidden and stale revisions',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),provider=raster();
  const atlas=createNativeAtlasLabels({engine,scope,raster:provider,firstSlot:210,lastSlot:217,maxPages:4,pageEdge:256,pixelRatio:1});
  try {
    const labels=[];
    for(let i=0;i<8;i++){
      const label=await atlas.createAtlasLabel({text:'甲 '+i,fontSize:16});
      await label.ready;labels.push(label);
    }
    assert(atlas.pages.length<=4);
    assert(atlas.snapshot().compactions>0);
    const owner=engine.createScope();
    const label=await atlas.createAtlasLabel({scope:owner,text:'old'});
    label.set({text:'new'});
    await label.ready;
    assert.equal(label.text,'new');
    label.setRasterActive(false);assert.equal(label.display.numChildren,0);
    label.setRasterActive(true);await label.ready;assert.equal(label.display.numChildren,1);
    owner.dispose();assert(label.display.isDisposed);
    for(const item of labels)item.dispose();
    assert.equal(atlas.pages.length,0);
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});
