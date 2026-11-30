// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createImageData2D,createEngine} from '@egret/engine';
import {createParagraphCache,createParagraph} from '@egret/engine/paragraph';
import {createNativeParagraphProvider} from './native-paragraph-provider.mjs';
import {captureHost} from '../scene/scene.mjs';

// Controlled run-raster port: shaped AV differs from separate A/V advances;
// mixed-script fallback has larger metrics. This is not a platform font test.
function nativeRaster() {
  const measured=[],painted=[];
  const segmenter=new Intl.Segmenter('en',{granularity:'grapheme'});
  const graphemes=text=>Array.from(segmenter.segment(text),item=>item.segment);
  return {measured,painted,graphemes,
    measureTextInk(runs) {
      measured.push(...runs);
      return runs.map(run=>{
        const script=/[\u3400-\u9fff]/u.test(run.text),ink=run.text.trim().length>0;
        const width=(graphemes(run.text).reduce((sum,part)=>sum+(part===' '?0.25:/[\u3400-\u9fff]/u.test(part)?1:.6),0)-
          (run.text.match(/AV/g)?.length??0)*.2)*run.size;
        const ascent=run.size*(script?.95:.75),descent=run.size*(script?.25:.2);
        return {width,ascent,descent,left:ink?-1:0,top:ink?-ascent:0,right:ink?width+1:0,bottom:ink?descent:0};
      });
    },
    drawText(width,height,runs) {
      painted.push({width,height,runs});
      return createImageData2D({width,height,pixels:new Uint8Array(width*height*4).fill(runs.length?255:0)});
    }
  };
}
const base={text:'AV AV 中英文\n尾',width:31,fontFamilies:['Native Sans'],fontSize:20,fillColor:0x112233,
  density:1,locale:'zh-CN',direction:'ltr'};
const context=()=>({signal:new AbortController().signal});

test('measured whole-run shaping, native graphemes, fallback height and mixed text wrapping',async()=>{
  const raster=nativeRaster(),provider=createNativeParagraphProvider(raster);
  const result=await provider.prepare(base,context());
  assert(result.metrics.lines.length>=4);
  assert.equal(result.metrics.lines[0].width,20,'AV retains measured kerning');
  assert.equal(result.metrics.lines[0].start,0);
  assert.equal(result.metrics.lines[0].end,3,'trailing source space retained');
  assert(result.metrics.lines.some(row=>row.ascent===19&&row.descent===5));
  assert(raster.measured.every(run=>run.fontFamily==='Native Sans'));
  assert(raster.painted[0].runs.some(run=>run.text==='AV'));
  assert.equal(result.offsetX,-2,'actual negative bearing and guard');
  assert(result.image.width>0&&result.image.height>0);
  assert.equal(provider.capabilities.textGeometry,false);
});

test('style runs, physical density, line cap after explicit newline and alignment',async()=>{
  const raster=nativeRaster(),provider=createNativeParagraphProvider(raster);
  const result=await provider.prepare({...base,text:'AV\n第二行',width:90,maxLines:1,density:2,textAlign:'right',
    runs:[{start:0,end:2,fontFamilies:['Title'],fontSize:24,fillColor:0xffaa00}]},context());
  assert.equal(result.metrics.truncated,true);
  assert.equal(result.metrics.lines.length,1);
  assert.equal(result.metrics.lines[0].end,2);
  const [run]=raster.painted[0].runs;
  assert.equal(run.text,'AV…');assert.equal(run.fontFamily,'Title');assert.equal(run.size,48);assert.equal(run.color,'#ffaa00');
  assert(result.offsetX>40,'right alignment reflected by ink placement');
  const empty=await provider.prepare({...base,text:'\n',width:100},context());
  assert.equal(empty.metrics.lines.length,2);assert.equal(empty.image.width,1);assert.equal(empty.image.height,1);
});

test('grapheme-safe style and width handling: never fake native geometry or bidi',async()=>{
  const raster=nativeRaster(),provider=createNativeParagraphProvider(raster);
  const emoji='A👩‍👩‍👦B';const result=await provider.prepare({...base,text:emoji,width:1},context());
  assert.deepEqual(result.metrics.lines.map(line=>[line.start,line.end]),[[0,1],[1,9],[9,10]]);
  for(const extra of [{direction:'rtl'},{text:'abc العربية'},{text:'abc\u202efoo'},{textGeometry:true},
    {fontFamilies:['a','b']},{fontSet:'fonts'}, {text:emoji,runs:[{start:2,end:8,fillColor:0}]}])
    await assert.rejects(provider.prepare({...base,...extra},context()),error=>['PARAGRAPH_FEATURE_UNSUPPORTED','PARAGRAPH_REQUEST_INVALID'].includes(error.code));
  await assert.rejects(provider.prepare({...base,text:'A\nB',width:1,maxLines:1},context()),error=>error.code==='PARAGRAPH_ELLIPSIS_DOES_NOT_FIT');
});

test('existing paragraph cache admits the provider and retires its actual texture lease',async()=>{
  const raster=nativeRaster(),engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const cache=createParagraphCache(engine.assets,{provider:createNativeParagraphProvider(raster,{signal:scope.signal})});
  try {
    const p=createParagraph(engine,scope,cache);engine.stage.addChild(p);p.setRequest(base);await p.prepare();
    assert.equal(p.getStatus().state,'ready');assert(p.getStatus().metrics.lines.length>1);
    assert.equal(cache.getStatus().callerLeases,1);p.dispose();assert.equal(cache.getStatus().callerLeases,0);
    const abort=new AbortController();abort.abort(Error('cancelled'));
    await assert.rejects(cache.acquire({...base,text:'cancelled'},{signal:abort.signal}));
    scope.dispose();await assert.rejects(cache.acquire({...base,text:'closed'}));
  } finally {cache.dispose();scope.dispose();await engine.dispose();}
});

test('justification and fallback ink beyond nominal native font metrics preserve measured layout',async()=>{
  const raster=nativeRaster(),measure=raster.measureTextInk;
  raster.measureTextInk=runs=>measure(runs).map((ink,index)=>/[\u3400-\u9fff]/u.test(runs[index].text)?
    {...ink,ascent:10,descent:2,top:-23,bottom:7}:ink);
  const provider=createNativeParagraphProvider(raster);
  const result=await provider.prepare({...base,text:'AV AV AV 中',width:50,textAlign:'justify',lineHeight:25},context());
  assert.equal(result.metrics.lines[0].width,50);
  const firstLine=raster.painted[0].runs.slice(0,2);assert.equal(firstLine.map(row=>row.text).join(''),'AV AV');
  assert(firstLine[1].x-firstLine[0].x>25,'actual shaped word gap, justified to layout width');
  const final=result.metrics.lines.at(-1);assert.equal(final.ascent,23);assert.equal(final.descent,7);assert.equal(final.height,30);
});

test('invalid native result and cancellation during shaping or painting cannot publish paragraph pixels',async()=>{
  const raster=nativeRaster(),provider=createNativeParagraphProvider(raster);
  const originalMeasure=raster.measureTextInk,originalDraw=raster.drawText;
  raster.measureTextInk=()=>[{width:NaN}];
  await assert.rejects(provider.prepare(base,context()),error=>error.code==='PARAGRAPH_PROVIDER_RESULT_INVALID');
  raster.measureTextInk=originalMeasure;
  const cancelled=new AbortController();
  raster.drawText=(...args)=>{const image=originalDraw(...args);cancelled.abort(Error('cancelled paint'));return image;};
  await assert.rejects(provider.prepare(base,{signal:cancelled.signal}),/cancelled paint/);
  raster.drawText=originalDraw;
  const closed=new AbortController();
  const owned=createNativeParagraphProvider(raster,{signal:closed.signal});
  raster.measureTextInk=(...args)=>{const result=originalMeasure(...args);closed.abort(Error('closed shaping'));return result;};
  await assert.rejects(owned.prepare(base,context()),/closed shaping/);
});

test('image observer receives genuine scoped native raster identities, even for transparent empty paragraphs',async()=>{
  const raster=nativeRaster(),images=[],provider=createNativeParagraphProvider(raster,{onRaster:image=>images.push(image)});
  const blank=await provider.prepare({...base,text:''},context());
  const result=await provider.prepare(base,context());
  assert.deepEqual(images,[blank.image,result.image]);assert.equal(raster.painted[0].runs.length,0);
  const abort=new AbortController(),original=raster.drawText;
  raster.drawText=(...args)=>{const image=original(...args);abort.abort(Error('cancelled'));return image;};
  await assert.rejects(provider.prepare(base,{signal:abort.signal}));assert.equal(images.length,2);
});
