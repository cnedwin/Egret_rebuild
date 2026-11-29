// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels,isImageData2D} from '@egret/engine';
import {createHarmonyMedia} from './raster.mjs';

const png=Uint8Array.from([137,80,78,71,13,10,26,10,...Array(20).fill(7)]);
function fixture(signal,assets){
  let decodes=0,draws=0;
  const data=Uint8Array.of(255,0,0,127);
  const native={
    decodeImage(bytes){
      decodes++;
      assert.deepEqual([...new Uint8Array(bytes)],[...png]);
      return {width:1,height:1,pixels:data};
    },
    measureText(runs){
      assert.ok(runs.every(run=>run.fontFamily==='sans-serif'&&typeof run.italic==='boolean'));
      return runs.map(run=>run.size/2);
    },
    measureTextInk(runs){
      return runs.map(run=>({width:run.size/2,ascent:run.size,descent:0,left:0,top:-run.size,right:run.size/2,bottom:0}));
    },
    drawText(width,height,runs){
      draws++;
      assert.ok(runs.every(run=>typeof run.color==='number'&&typeof run.strokeColor==='number'));
      const pixels=new Uint8Array(width*height*4);
      for(let i=3;i<pixels.length;i+=4)pixels[i]=127;
      return {width,height,pixels};
    }
  };
  return {media:createHarmonyMedia(native,{signal,assets}),data,counts:()=>[decodes,draws]};
}

test('Harmony receives typed owned decoder bytes, chunked PNG assets, and bitmap PNG with shared page contract',async()=>{
  const lifetime=new AbortController();
  let released=0;
  const assets={async *readChunks(path){assert.equal(path,'art.png');try{yield png.subarray(0,7);yield png.subarray(7);}finally{released++;}}};
  const {media,data,counts}=fixture(lifetime.signal,assets);
  const {raster,images}=media;
  assert.equal(!!raster,true);
  const source=images.decode(png);
  data.fill(0);
  assert.ok(isImageData2D(source));
  assert.deepEqual([...copyImageData2DPixels(source)],[255,0,0,127]);
  const page=images.page(2,source), patch=await raster.loadPng('art.png',1,1);
  const revised=images.updateRegion(page,0,0,patch);
  assert.deepEqual([...revised.pixels()],[0,0,0,0]);
  assert.deepEqual([...page.pixels()],[255,0,0,127]);
  assert.equal(released,1);
  assert.ok(isImageData2D(raster.decodeBitmapPng(Buffer.from(png).toString('base64'))));
  assert.throws(()=>raster.decodeBitmapPng('AAAA'),/truncated/);
  await assert.rejects(raster.loadPng('art.png',2,1),/dimensions/);
  const cancel=new AbortController();cancel.abort();
  await assert.rejects(raster.loadPng('art.png',1,1,cancel.signal),{name:'AbortError'});
  lifetime.abort();
  assert.throws(()=>images.decode(png),{name:'AbortError'});
  assert.deepEqual(counts(),[4,0]);
});

test('Harmony measures, paints, segments and rasterizes glyphs with the Android run contract',()=>{
  const lifetime=new AbortController(),{media,counts}=fixture(lifetime.signal);
  const {raster,text}=media;
  const run={text:'A你',size:20,weight:600};
  assert.deepEqual(raster.measureText([run]),[10]);
  assert.deepEqual(raster.measureTextInk([run]),[{width:10,ascent:20,descent:0,left:0,top:-20,right:10,bottom:0}]);
  const combining='A\u0301',emoji='👩‍👧';
  assert.deepEqual(raster.graphemes(combining+emoji),[combining,emoji]);
  const painted={...run,x:1,y:2,maxWidth:30,color:'#f2f2f2',strokeWidth:2,strokeColor:'#000000'};
  assert.ok(isImageData2D(raster.drawText(32,32,[painted])));
  assert.throws(()=>raster.drawText(32,32,[{...painted,color:'red'}]),/RRGGBB/);
  assert.throws(()=>raster.drawText(4096,4096,[painted]),/dimensions/);
  const atlas=text.rasterizeGlyphs('A中',32,20);
  assert.deepEqual([atlas.width,atlas.height,atlas.columns],[64,32,2]);
  assert.deepEqual([...atlas.advances],[10,10]);
  assert.ok(atlas.alpha.every(a=>a===127));
  assert.equal(counts()[1],2);
  lifetime.abort();
  assert.throws(()=>raster.measureText([run]),{name:'AbortError'});
});
