// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEventType,createEngine,createImageData2D,createSharedMaterial2D,Sprite} from '@egret/engine';
import {createNativeAtlasLabels} from './native-atlas-labels.mjs';
import {captureHost} from '../scene/scene.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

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


test('native atlas labels opt in to region-clamped linear sampling without changing logical bounds',async()=>{
  const outcomes=[];
  for(const [sampling,parentSampling,expected] of [
    [undefined,undefined,'nearest'],[undefined,'linear','linear'],
    ['nearest','linear','nearest'],['linear','nearest','linear']]) {
    const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),provider=raster();
    try {
      assert.throws(()=>createNativeAtlasLabels({engine,scope,raster:provider,sampling:'invalid'}),/sampling|options/i);
      const atlas=createNativeAtlasLabels({engine,scope,raster:provider,pixelRatio:2,
        ...(sampling!==undefined&&{sampling})});
      const group=scope.use(new Sprite());
      if(parentSampling)group.sharedMaterial=createSharedMaterial2D({filter:parentSampling});
      engine.stage.addChild(group);
      try {
        const label=await atlas.createAtlasLabel({text:'中文 Latin',fontSize:13,color:0xffdd88});
        await label.ready;
        label.display.x=7;label.display.y=9;label.display.scaleX=1.25;label.display.scaleY=1.25;
        group.addChild(label.display);
        const capture=()=>{
          const frame=engine.captureSharedFrame({width:220,height:80,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
          const image=frame.commands.find(command=>command.kind==='image');
          assert(image);
          const material=frame.materials[image.materialIndex];
          assert.equal(material.filter,expected);assert.equal(material.minFilter,expected);assert.equal(material.magFilter,expected);
          assert.equal(material.samplingDomain,'region');assert.equal(material.addressU,'clamp-to-edge');assert.equal(material.addressV,'clamp-to-edge');
          const bytes=encodeProjectFrame(frame,1,new Map(atlas.pages.map(page=>[page.source,page.slot])));
          const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
          assert.equal(view.getUint32(0,true),expected==='linear'?0x35524745:0x32524745);
          if(expected==='linear')assert.equal(view.getUint32(24,true)&16,16);
          return {bounds:{...label.bounds},display:[label.display.x,label.display.y,label.display.scaleX,label.display.scaleY],
            page:atlas.pages.map(page=>[page.width,page.height])};
        };
        outcomes.push(capture());
        // Rerasterization/new packed Bitmap must inherit the same root material.
        label.setRasterActive(false);assert.equal(atlas.pages.length,0);
        label.setRasterActive(true);await label.ready;assert.deepEqual(capture(),outcomes.at(-1));
        label.dispose();assert.equal(atlas.pages.length,0);assert.equal(atlas.snapshot().labels,0);
      } finally {atlas.dispose();group.dispose();}
    } finally {scope.dispose();await engine.dispose();}
  }
  for(const outcome of outcomes.slice(1))assert.deepEqual(outcome,outcomes[0]);
});

test('replacing native damage text retires pictures without accumulating scope registrations',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),owner=engine.createScope();
  const atlas=createNativeAtlasLabels({engine,scope,raster:raster(),pixelRatio:1});
  let registrations=0;
  const use=owner.use.bind(owner);
  owner.use=value=>{registrations++;return use(value);};
  try {
    const label=await atlas.createAtlasLabel({scope:owner,text:'HP 500'});
    await label.ready;
    for(let i=0;i<48;i++){
      const old=label.display.getChildAt(0);
      label.set({text:'HP '+(499-i)});
      await label.ready;
      assert.ok(old.isDisposed);
      assert.equal(label.display.numChildren,1);
      assert.equal(atlas.pages.length,1);
    }
    assert.equal(registrations,1);
    const picture=label.display.getChildAt(0);
    picture.on(createEventType('retire'),()=>{},{
      signal:{aborted:false,addEventListener(){},removeEventListener(){label.setRasterActive(false);}}
    });
    label.set({text:'HP 1'});
    await label.ready;
    assert.equal(label.display.numChildren,0);
    assert.equal(atlas.pages.length,0);
    label.setRasterActive(true);await label.ready;
    assert.equal(label.display.numChildren,1);
    label.set({text:'HP 0'});
    const waiting=label.ready;
    owner.dispose();
    await waiting;
    assert.equal(label.display.isDisposed,true);
    assert.equal(atlas.pages.length,0);
    assert.equal(atlas.snapshot().labels,0);
  } finally {owner.dispose();atlas.dispose();scope.dispose();await engine.dispose();}
});

test('native atlas replacement and scope shutdown finish after listener cleanup reports an error',async()=>{
  const diagnostics=[];
  const engine=await createEngine({host:captureHost(),onDiagnostic:d=>diagnostics.push(d)}),scope=engine.createScope();
  const atlas=createNativeAtlasLabels({engine,scope,raster:raster(),pixelRatio:1,maxPages:1,firstSlot:240,lastSlot:241});
  function watch(label) {
    const picture=label.display.getChildAt(0),lease=picture.textureLease;
    picture.on(createEventType('retire'),()=>{},{
      signal:{aborted:false,addEventListener(){},removeEventListener(){throw Error('failed to detach');}}
    });
    return ()=>{assert.ok(picture.isDisposed);assert.throws(()=>lease.value,{code:'ASSET_LEASE_RELEASED'});};
  }
  try {
    const first=await atlas.createAtlasLabel({text:'one'});
    await first.ready;
    const replaced=watch(first);
    first.text='replace';
    await first.ready;
    replaced();
    assert.equal(first.display.numChildren,1);
    assert.equal(atlas.pages.length,1);
    const last=await atlas.createAtlasLabel({text:'two'});
    await last.ready;
    const retired=watch(first);
    first.text='pending';
    const pending=first.ready;
    scope.dispose();
    await pending;
    retired();
    assert.ok(first.display.isDisposed&&last.display.isDisposed);
    assert.equal(atlas.pages.length,0);
    assert.equal(atlas.snapshot().labels,0);
    assert.equal(atlas.snapshot().queued,0);
    assert.equal(diagnostics.filter(d=>d.code==='EVENT_LISTENER_CLEANUP_FAILED').length,2);
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});

test('clearing native text cannot resolve a newer request made by an old bitmap listener',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const atlas=createNativeAtlasLabels({engine,scope,raster:raster(),pixelRatio:1});
  try {
    const label=await atlas.createAtlasLabel({text:'old'});
    await label.ready;
    const old=label.display.getChildAt(0);
    old.on(createEventType('retire'),()=>{},{
      signal:{aborted:false,addEventListener(){},removeEventListener(){label.text='restored';}}
    });
    label.text='';
    await label.ready;
    assert.ok(old.isDisposed);
    assert.equal(label.text,'restored');
    assert.equal(label.display.numChildren,1);
    assert.equal(atlas.pages.length,1);
    assert.ok(label.bounds.width>0);
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});

test('a new native atlas page survives a sibling being hidden during the same commit',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const atlas=createNativeAtlasLabels({engine,scope,raster:raster(),pixelRatio:1,maxPages:1,firstSlot:240,lastSlot:241});
  try {
    const [a,b]=await Promise.all(['a','b'].map(text=>atlas.createAtlasLabel({text})));
    await Promise.all([a.ready,b.ready]);
    const old=b.display.getChildAt(0),prior=old.textureLease;
    assert.equal(a.display.getChildAt(0).textureLease,prior);
    old.on(createEventType('retire'),()=>{},{
      // A has adopted the new page. B has yet to adopt it when the old picture is retired.
      signal:{aborted:false,addEventListener(){},removeEventListener(){a.setRasterActive(false);}}
    });
    a.text='aa';b.text='bb';
    await Promise.all([a.ready,b.ready]);
    assert.ok(old.isDisposed);
    assert.throws(()=>prior.value,{code:'ASSET_LEASE_RELEASED'});
    assert.equal(a.display.numChildren,0);
    assert.equal(b.display.numChildren,1);
    assert.equal(atlas.pages.length,1);
    const current=b.display.getChildAt(0).textureLease;
    assert.equal(current.value.imageData,atlas.pages[0].source);
    b.setRasterActive(false);
    assert.equal(atlas.pages.length,0);
    assert.throws(()=>current.value,{code:'ASSET_LEASE_RELEASED'});
    // Both slots can still be reused after the interrupted batch.
    a.setRasterActive(true);b.setRasterActive(true);
    await Promise.all([a.ready,b.ready]);
    assert.equal(atlas.pages.length,1);
    assert.equal(a.display.getChildAt(0).textureLease,b.display.getChildAt(0).textureLease);
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});

test('a label goes on showing its words when it has held more large texts than the text cache keeps',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),provider=raster();
  const atlas=createNativeAtlasLabels({engine,scope,raster:provider,pixelRatio:2});
  try {
    const score=await atlas.createAtlasLabel({text:'0'});await score.ready;
    const label=await atlas.createAtlasLabel({text:' ',fontSize:24});
    // Two megabytes each: the cache takes sixteen, and lets the oldest go by their number alone.
    for(let i=1;i<=24;i++) {
      const line='Line '+i+' of a letter, as wide as its page.';
      label.set({text:Array(6).fill(line).join('\n')});await label.ready;
      assert.equal(label.display.numChildren,1,'letter '+i);
      assert(label.bounds.width>600&&label.bounds.height>150);
    }
    assert.equal(score.display.numChildren,1,'what is shown besides stays');
    assert.equal(atlas.snapshot().refusals,0);
    label.set({text:'The end'});await label.ready;
    assert(label.bounds.height<40);
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});

test('the byte limits grow with the square of a density above two and stay as they were at two and below',async()=>{
  const MiB=1024*1024;
  const admitted=async options=>{
    const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
    try {createNativeAtlasLabels({engine,scope,raster:raster(),...options}).dispose();return true;}
    catch(error){if(error instanceof TypeError)return false;throw error;}
    finally {scope.dispose();await engine.dispose();}
  };
  assert.equal(await admitted({pixelRatio:2,maxLabelBytes:32*MiB,maxPageBytes:48*MiB}),true);
  assert.equal(await admitted({pixelRatio:2,maxLabelBytes:32*MiB+1}),false);
  assert.equal(await admitted({pixelRatio:1,maxPageBytes:48*MiB+1}),false);
  assert.equal(await admitted({pixelRatio:4,maxLabelBytes:64*MiB,maxPageBytes:96*MiB}),true);
  assert.equal(await admitted({pixelRatio:4,maxLabelBytes:128*MiB+1}),false);
});

test('a label too large for one picture at its density is drawn whole with fewer pixels, not cut off',async()=>{
  const lines=Array.from({length:30},(_,i)=>'Line '+(i+1)+' of a long page').join('\n');
  const shown=async(pixelRatio,strokeWidth)=>{
    const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),provider=raster(),pictures=[];
    const atlas=createNativeAtlasLabels({engine,scope,pixelRatio,raster:{measureTextInk:provider.measureTextInk,drawText(width,height,runs){
      pictures.push({width,height,runs});return provider.drawText(width,height,runs);
    }}});
    try {
      const label=await atlas.createAtlasLabel({text:lines,fontSize:24,strokeWidth});await label.ready;
      return {picture:pictures.at(-1),bounds:label.bounds};
    } finally {atlas.dispose();scope.dispose();await engine.dispose();}
  };
  const small=await shown(1,3),{picture:{width,height,runs},bounds}=await shown(4,3);
  assert.equal(runs.length,30);
  const {size}=runs[0],density=size/24;
  assert(density>1&&density<4,'drawn with '+density+' pixels for a unit');
  for(const [i,{text,x,y,strokeWidth,maxWidth,...run}] of runs.entries()) {
    assert.equal(run.size,size);
    assert(Math.abs(strokeWidth-3*density)<1e-9);
    // The font of this raster takes .8 of its size above the line and .2 below it, and .8 for a letter.
    assert(x>=strokeWidth&&x+text.length*size*.8+strokeWidth<=width,'line '+(i+1)+' is as wide as the picture allows');
    assert(maxWidth>=text.length*size*.8-1e-9,'line '+(i+1)+' is not made narrower');
    assert(y>=strokeWidth&&y+size+strokeWidth<=height,'line '+(i+1)+' stands in the picture');
  }
  for(const side of ['width','height'])assert(Math.abs(bounds[side]-small.bounds[side])<4,side+' as at a density of one');
});

test('the lines of a long notice share pages, although each is longer than a page is wide',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const atlas=createNativeAtlasLabels({engine,scope,raster:raster(),pixelRatio:2});
  try {
    const texts=['Notice','x'.repeat(200),...Array.from({length:40},(_,i)=>'Line '+(i+1)+' of a notice, as wide as its board')];
    const labels=await Promise.all(texts.map(text=>atlas.createAtlasLabel({text,fontSize:22})));
    await Promise.all(labels.map(label=>label.ready));
    assert.equal(atlas.snapshot().refusals,0);
    assert(atlas.pages.length<=3,atlas.pages.length+' pages');
    assert(atlas.pages.every(page=>page.width<=4096&&page.height<=1024));
    const placed=labels.map(({display})=>{
      const {sourceRect:{x,y,width,height},textureLease}=display.getChildAt(0),image=textureLease.value.imageData;
      assert(x>=0&&y>=0&&x+width<=image.width&&y+height<=image.height,'a picture lies in its page');
      return {x,y,width,height,image};
    });
    assert(placed.slice(1).every(({width})=>width>1024));
    for(const [i,a] of placed.entries())for(const b of placed.slice(i+1))
      assert(a.image!==b.image||a.x+a.width<b.x||b.x+b.width<a.x||a.y+a.height<b.y||b.y+b.height<a.y,'no picture touches another');
  } finally {atlas.dispose();scope.dispose();await engine.dispose();}
});

test('a text for which there is no room is refused alone, and the others of its turn are shown',async()=>{
  const within=async(options,use)=>{
    const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
    const atlas=createNativeAtlasLabels({engine,scope,raster:raster(),pixelRatio:1,...options});
    const several=async number=>{
      const labels=await Promise.all(Array.from({length:number},()=>atlas.createAtlasLabel({text:'A line'})));
      const errors=await Promise.all(labels.map(label=>label.ready.then(()=>undefined,error=>error)));
      return labels.map((label,i)=>({label,error:errors[i],shown:label.display.numChildren===1}));
    };
    try{return await use(several,atlas);}
    finally {atlas.dispose();scope.dispose();await engine.dispose();}
  };
  const {width,height}=await within({},async several=>(await several(1))[0].label.display.getChildAt(0).sourceRect);
  await within({maxLabelBytes:7*width*height*4},async(several,atlas)=>{
    const before=await several(4),after=await several(5);
    assert.deepEqual(before.map(({shown})=>shown),[true,true,true,true]);
    assert.deepEqual(after.map(({shown})=>shown),[true,true,true,false,false]);
    assert.deepEqual(after.map(({error})=>error instanceof RangeError),[false,false,false,true,true]);
    assert.equal(atlas.snapshot().refusals,2);
    before[0].label.dispose();
    const last=after.at(-1).label;last.text='A word';await last.ready;
    assert.equal(last.display.numChildren,1,'there is room again');
  });
});
