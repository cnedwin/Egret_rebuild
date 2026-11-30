// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Bitmap,copyImageData2DPixels,isImageData2D} from '@egret/engine';
import {defineSharedGame,openSharedGame} from '../project/shared-game.mjs';
import {createIosScene} from './scene.mjs';

const png=Uint8Array.from([137,80,78,71,13,10,26,10,...Array(20).fill(7)]);

function fixture(){
  const measured=[],draws=[],source=Uint8Array.of(255,0,0,127);
  const bridge={
    decodeImage(bytes){assert.deepEqual([...new Uint8Array(bytes)],[...png]);return {width:1,height:1,pixels:source};},
    rasterizeGlyphs(){return true;},
    openChunks(){throw Error('Unexpected manifest read');},nextChunk(){throw Error('Unexpected manifest pull');},
    takeTextResult(){throw Error('Unexpected manifest bytes');},cancelReadText(){},
    measureTextRuns(input){
      const runs=JSON.parse(input);measured.push(runs);
      return runs.map(run=>run.size/2);
    },
    measureTextInkRuns(input){
      return JSON.parse(input).map(run=>({width:run.size/2,ascent:run.size,descent:1,left:-1,top:-run.size,right:run.size/2,bottom:1}));
    },
    textGraphemeEnds(text){
      return Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),
        row=>row.index+row.segment.length);
    },
    drawTextRuns(width,height,input){
      const runs=JSON.parse(input);draws.push(runs);
      const pixels=new Uint8Array(width*height*4);
      pixels.set([255,0,0,127]);
      return {width,height,pixels};
    }
  };
  return {bridge,measured,draws,source};
}

async function open(bridge){
  let host,closed=0;
  const scene=createIosScene(bridge,h=>{
    host=h;
    return {width:80,height:60,pages:[],capture(){},close(){closed++;}};
  });
  await scene.start();
  return {scene,host,closed:()=>closed};
}

test('iOS full-run capability needs all native methods; glyph-only and image-only hosts stay usable',async()=>{
  const {bridge}=fixture();
  const full=await open(bridge);
  assert.ok(full.host.sharedGameCapabilities.includes('ui.text'));
  assert.ok(full.host.sharedGameCapabilities.includes('ui.glyphs'));
  assert.ok(full.host.sharedGameCapabilities.includes('images'));
  assert.ok(!full.host.sharedGameCapabilities.includes('host.textEditor'));
  assert.ok(!full.host.sharedGameCapabilities.includes('network'));
  await full.scene.close();
  for(const method of ['drawTextRuns','measureTextRuns','measureTextInkRuns','textGraphemeEnds','decodeImage','openChunks','nextChunk','takeTextResult','cancelReadText']){
    const older=await open({...bridge,[method]:undefined});
    assert.ok(!older.host.sharedGameCapabilities.includes('ui.text'),method);
    assert.equal(older.host.raster,undefined);
    assert.ok(older.host.sharedGameCapabilities.includes('ui.glyphs'));
    if(method!=='decodeImage')assert.ok(older.host.images);
    await older.scene.close();
  }
});

test('iOS whole-run transport preserves style and UTF-16 graphemes and owns returned image bytes',async()=>{
  const {bridge,measured,draws,source}=fixture();
  const {scene,host,closed}=await open(bridge);
  const {raster,images}=host;
  const runs=[{text:'AV 中文 A\u0301 👩‍👧 العربية',size:24,fontFamily:'serif',weight:700,italic:true}];
  assert.deepEqual(raster.measureText(runs),[12]);
  assert.deepEqual(measured[0],runs);
  assert.deepEqual(raster.measureTextInk(runs),[{width:12,ascent:24,descent:1,left:-1,top:-24,right:12,bottom:1}]);
  assert.deepEqual(raster.graphemes('A\u0301👩‍👧中'),['A\u0301','👩‍👧','中']);
  assert.deepEqual(raster.graphemes(''),[]);
  const paint={...runs[0],x:3,y:7,maxWidth:24,color:'#00aaff',strokeWidth:2,strokeColor:'#bb0000'};
  const result=raster.drawText(32,48,[paint]);
  assert.ok(isImageData2D(result));
  assert.deepEqual(draws[0],[{...paint,color:0xff00aaff,strokeColor:0xffbb0000}]);
  assert.deepEqual([...copyImageData2DPixels(result).subarray(0,4)],[255,0,0,127]);
  const image=images.decode(png);
  source.fill(0);
  assert.deepEqual([...copyImageData2DPixels(image)],[255,0,0,127]);
  assert.ok(isImageData2D(raster.decodeBitmapPng(Buffer.from(png).toString('base64'))));
  assert.throws(()=>raster.decodeBitmapPng('AAAA'),/truncated/);
  assert.throws(()=>raster.drawText(4096,4096,[paint]),/dimensions/);
  assert.throws(()=>raster.drawText(4,4,[{...paint,strokeWidth:513}]),/number/);
  assert.throws(()=>raster.measureText([{text:'\ud800',size:12}]),/Invalid iOS text run/);
  assert.throws(()=>raster.graphemes('\udc00'),/grapheme/);
  const bad=bridge.textGraphemeEnds;
  bridge.textGraphemeEnds=()=>[1,2];
  assert.throws(()=>raster.graphemes('😀'),/grapheme boundaries/);
  bridge.textGraphemeEnds=()=>[,2];
  assert.throws(()=>raster.graphemes('AB'),/grapheme boundaries/);
  bridge.textGraphemeEnds=bad;
  const widths=bridge.measureTextRuns;
  bridge.measureTextRuns=()=>new Array(1);
  assert.throws(()=>raster.measureText(runs),/text widths/);
  bridge.measureTextRuns=widths;
  const original=bridge.drawTextRuns;
  bridge.drawTextRuns=()=>({width:32,height:48,pixels:new Uint8Array(1)});
  assert.throws(()=>raster.drawText(32,48,[paint]));
  bridge.drawTextRuns=original;
  await scene.close();
  assert.equal(closed(),1);
  assert.throws(()=>raster.measureText(runs),{name:'AbortError'});
  assert.throws(()=>raster.graphemes('中'),{name:'AbortError'});
  await assert.rejects(raster.loadPng('protected.png',1,1),{name:'AbortError'});
});

test('shared game setup leases iOS text pages before capture and retires them with the scene',async()=>{
  const {bridge,draws}=fixture();
  const uploads=[],released=[];
  bridge.upload=(slot,width,height,bytes)=>(uploads.push({slot,width,height,bytes:new Uint8Array(bytes)}),true);
  bridge.release=slot=>(released.push(slot),true);
  let useRaster;
  const game=defineSharedGame({width:120,height:100,requires:['ui','ui.text'],async create({engine,scope,raster}){
    useRaster=raster;
    const style={size:18,fontFamily:'sans-serif',weight:400,color:'#ff0000',x:4,maxWidth:100};
    const runs=[{...style,text:'第一行 A\u0301',y:2},{...style,text:'第二行 👩‍👧',y:30}];
    const lease=await raster.acquireText(110,72,runs);
    const label=scope.use(new Bitmap(lease));
    engine.stage.addChild(label);
    return {close(){label.dispose();lease.release();}};
  }});
  const scene=createIosScene(bridge,host=>openSharedGame(game,host));
  await scene.start();
  assert.equal(scene.publish(),true);
  assert.equal(Buffer.from(scene.frame(1)).toString('ascii',0,4),'EGR2');
  assert.equal(draws.length,1);
  assert.equal(draws[0].length,2);
  assert.equal(uploads.length,1);
  assert.equal(useRaster.textPageUsage().occupied,1);
  await scene.close();
  assert.equal(useRaster.textPageUsage().occupied,0);
});

test('iOS PNG raster reuses bounded manifest pulls, aborts an in-flight pull and closes without decoding stale data',async()=>{
  const {bridge}=fixture();
  let scene,host,decodes=0;
  const nativeDecode=bridge.decodeImage,files=new Map(),values=new Map(),canceled=[];
  const waiting=Promise.withResolvers();
  bridge.decodeImage=bytes=>{decodes++;return nativeDecode(bytes);};
  function pull(id){
    const row=files.get(id);
    if(row.path==='slow.png'&&row.offset!==0){waiting.resolve(id);return true;}
    setImmediate(()=>{
      if(!files.has(id))return;
      if(row.path==='missing.png'){files.delete(id);scene.textResult(id,'NotFoundError');return;}
      if(row.offset===png.length){files.delete(id);scene.textResult(id,'eof');return;}
      const part=png.subarray(row.offset,row.offset+7);
      row.offset+=part.length;
      values.set(id,Buffer.from(part).toString('base64'));
      scene.textResult(id,'');
    });
    return true;
  }
  bridge.openChunks=(id,path)=>{files.set(id,{path,offset:0});return pull(id);};
  bridge.nextChunk=pull;
  bridge.takeTextResult=id=>{const value=values.get(id);values.delete(id);return value;};
  bridge.cancelReadText=id=>{canceled.push(id);files.delete(id);values.delete(id);};
  scene=createIosScene(bridge,h=>{host=h;return {width:8,height:8,pages:[],capture(){},close(){}};});
  await scene.start();
  try{
    assert.deepEqual([...copyImageData2DPixels(await host.raster.loadPng('tile.png',1,1))],[255,0,0,127]);
    await assert.rejects(host.raster.loadPng('tile.png',2,1),/dimensions/);
    await assert.rejects(host.raster.loadPng('missing.png',1,1),{name:'NotFoundError'});
    const cancel=new AbortController();
    const loading=host.raster.loadPng('slow.png',1,1,cancel.signal);
    const id=await waiting.promise;
    cancel.abort();
    await assert.rejects(loading,{name:'AbortError'});
    assert.deepEqual(canceled,[id]);
    scene.textResult(id,'');
    assert.equal(files.size,0);
    assert.equal(decodes,2);
    await scene.close();
    await assert.rejects(host.raster.loadPng('tile.png',1,1),{name:'AbortError'});
  }finally{await scene.close();}
});
