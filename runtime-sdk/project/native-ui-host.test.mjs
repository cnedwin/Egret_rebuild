// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Bitmap,Sprite,createEngine,createImageData2D} from '@egret/engine';
import {createActionControl} from '@egret/engine/ui';
import {createNativeUiHost} from './native-ui-host.mjs';
import {captureHost} from '../scene/scene.mjs';

function fakeServices(signal) {
  const pixel=createImageData2D({width:2,height:2,pixels:new Uint8Array(16).fill(255)});
  let reads=0,decodes=0;
  return {signal,
    assets:{async *readChunks(name,cancel) {reads++;if(cancel.aborted)throw cancel.reason;yield Uint8Array.of(1,2,3);}},
    images:{decode(bytes){decodes++;assert.equal(bytes.length,3);return pixel;}},
    raster:{
      graphemes(text){return Array.from(new Intl.Segmenter("en",{granularity:"grapheme"}).segment(text),item=>item.segment);},
      measureTextInk(runs){return runs.map(run=>({width:run.text.length*run.size/2,ascent:run.size*.8,descent:run.size*.2,
        left:0,right:run.text.length*run.size/2,top:-run.size*.8,bottom:run.size*.2}));},
      drawText(width,height){return createImageData2D({width,height,pixels:new Uint8Array(width*height*4).fill(255)});}
    },
    status:()=>({reads,decodes})
  };
}
const screen=(width,height)=>({width,height,scale:1,safe:{x:0,y:0,width,height}});
test('native overlay contracts use real engine stage, controls, semantic tree, atlas and shared image leases',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const host=fakeServices(controller.signal);
  const ui=createNativeUiHost({engine,host,screen:screen(320,180)});
  const {game}=ui;
  try {
    const [a,b]=await Promise.all([game.loadTexture('assets/logo.webp'),game.loadTexture('assets/logo.webp')]);
    assert.equal(a.value,b.value);
    assert.deepEqual(host.status(),{reads:1,decodes:1});
    assert.equal(ui.currentPages().length,1);
    const image=game.scope.use(new Bitmap(a));image.x=200;engine.stage.addChild(image);
    const label=await game.createAtlasLabel({text:'确定 Start',fontSize:20,color:0xabcdef});
    await label.ready;label.display.y=75;game.stage.addChild(label.display);
    assert.equal(ui.currentPages().length,2);
    assert(ui.capture());
    const node=game.scope.use(new Sprite());
    node.touchEnabled=true;node.hitArea={x:0,y:0,width:70,height:45};node.graphics.beginFill(0xffaa00).drawRect(0,0,70,45).endFill();
    game.stage.addChild(node);
    let activations=0;
    const action=game.scope.use(createActionControl({input:game.pointer,target:node,activation:'releaseInside',
      onActivate(){activations++;}}));action.setEnabled(true);
    const handle=game.semantics.add({id:'confirm',role:'button',describe:()=>({name:'确定',bounds:{x:0,y:0,width:70,height:45}}),
      onActivate:()=>{action.press();action.release();}});
    game.semantics.publish();
    assert(ui.input({type:'down',id:1,x:15,y:18}));assert(ui.input({type:'up',id:1,x:15,y:18}));
    assert.equal(activations,1);
    assert(ui.input({type:'down',id:2,x:15,y:18}));
    game.onScreenChange(value=>assert.equal(value.width,180));
    assert(ui.resize(screen(180,320)));
    assert.equal(ui.snapshot().contacts,0);
    assert.equal(ui.input({type:'up',id:2,x:15,y:18}),false);
    assert.equal(activations,1);
    assert.deepEqual(game.frame,{width:180,height:320});
    handle.remove();
    image.dispose();a.release();b.release();
    assert.equal(ui.currentPages().length,1);
    label.dispose();assert.equal(ui.currentPages().length,0);
  } finally {ui.dispose();await engine.dispose();}
});

test('host abort retires original texture and label ownership and refuses stale operations',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:screen(200,120)});
  const lease=await ui.game.loadTexture('a.png');
  const label=await ui.game.createAtlasLabel({text:'live'});await label.ready;
  controller.abort();
  assert.equal(ui.snapshot().closed,true);
  assert.throws(()=>lease.value);
  assert(label.display.isDisposed);
  assert.throws(()=>ui.currentPages(),{name:'AbortError'});
  await engine.dispose();
});

test('provided Scope retirement is idempotent and shares repeated decoded source identity',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const scope=engine.createScope(),host=fakeServices(controller.signal);
  const ui=createNativeUiHost({engine,scope,host,screen:screen(200,120)});
  const [a,b]=await Promise.all([ui.game.loadTexture('a.png'),ui.game.loadTexture('b.png')]);
  assert.notEqual(a.value,b.value);
  assert.equal(a.value.imageData,b.value.imageData);
  assert.equal(ui.currentPages().length,1);
  a.release();assert.equal(ui.currentPages().length,1);
  scope.dispose();
  assert(ui.snapshot().closed);
  assert.throws(()=>b.value);
  ui.dispose();await engine.dispose();
});

test('native declaration shares view layout, scroll and focus with real pointer clicks and retires 48 labels',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const host=fakeServices(controller.signal),ui=createNativeUiHost({engine,host,screen:screen(320,180)});
  let presses=0;
  const state={price:2};
  const bindings=Object.fromEntries(Array.from({length:48},(_,i)=>['row'+i,{text:s=>'营建 '+i+' '+s.price,tap:()=>{presses++;}}]));
  const view=ui.game.show({root:{type:'panel',name:'market',layout:'column',width:280,height:160,scroll:'vertical',gap:2,
    children:Array.from({length:48},(_,i)=>({type:'button',name:'row'+i,text:'工坊 '+i,width:240,height:28}))}},
    {state,bind:bindings,gamepad:true});
  try {
    ui.updateViews(0);await view.textReady('row0');
    assert.equal(view.visibleRect('row47'),undefined);assert(ui.snapshot().labels.pageBytes<400000);
    const first=view.visibleRect('row0');
    assert(first&&first.width>0);
    assert(ui.input({type:'down',id:1,x:first.x+10,y:first.y+10}));
    assert(ui.input({type:'up',id:1,x:first.x+10,y:first.y+10}));
    assert.equal(presses,1);
    assert(view.focus('row47'));
    ui.updateViews(0);await view.textReady('row47');
    assert(view.visibleRect('row47'));assert.equal(view.visibleRect('row0'),undefined);
    assert(ui.dispatchViewPad(new Set(['a'])).has('a'));assert.equal(presses,2);
    const key={code:'Enter',shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,repeat:false};
    assert(ui.dispatchKey('down',key));assert.equal(presses,3);
    state.price=3;view.refresh();const superseded=view.textReady("row47");state.price=4;view.refresh();ui.updateViews(0);await assert.rejects(superseded,{name:"AbortError"});await view.textReady('row47');
    assert(ui.currentPages().length>0);assert(ui.capture());
    view.hide();ui.updateViews(0);assert.equal(ui.currentPages().length,0);
    view.show();ui.updateViews(0);await view.textReady('row47');assert(ui.currentPages().length>0);
    view.close();ui.updateViews(0);
    assert.equal(ui.snapshot().labels.labels,0);assert.equal(ui.currentPages().length,0);
  }finally{ui.dispose();await engine.dispose();}
});

test('native rich view uses actual cache sources in the same frame page table, removes them on close',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:screen(320,180)});
  try {
    const view=ui.game.show({root:{type:'panel',name:'sheet',layout:'column',width:280,height:160,
      children:[{type:'text',name:'body',text:'营建清单 Construction requirements',width:120,height:90,
        paragraph:{fontFamilies:['sans-serif'],lineHeight:22,locale:'zh-CN',maxLines:3}}]}});
    for(let i=0;i<20&&ui.snapshot().paragraphPages===0;i++){
      await new Promise(resolve=>setTimeout(resolve,0));ui.capture();
    }
    assert(ui.snapshot().paragraphPages>0);
    const frame=ui.capture(),pages=ui.currentPages();
    assert(frame.pages.some(page=>pages.some(native=>native.source===page.source)));
    assert(pages.every(page=>page.slot>=192&&page.slot<=223));
    view.close();ui.capture();assert.equal(ui.snapshot().paragraphPages,0);assert.equal(ui.currentPages().length,0);
  }finally{ui.dispose();await engine.dispose();}
});

test('native keyed list replacement retains existing row identity, layout and scroll while releasing removed labels',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:screen(320,180)});
  try {
    const rows=Array.from({length:20},(_,i)=>({type:'button',name:'row'+i,text:'Building '+i,width:240,height:28}));
    const binds=Object.fromEntries(rows.map(row=>[row.name,{tap(){}}]));
    const view=ui.game.show({root:{type:'panel',name:'list',layout:'column',width:280,height:150,scroll:'vertical',children:rows}},{bind:binds});
    assert(view.focus('row10'));ui.updateViews(0);await view.textReady('row10');
    const identity=view.get('row10'),offset=view.scroll('list').offset;
    const replacements=rows.filter(row=>row.name!=='row19');
    view.replaceChildren('list',replacements,Object.fromEntries(replacements.map(row=>[row.name,binds[row.name]])));
    ui.capture();assert.equal(view.get('row10'),identity);assert.equal(view.scroll('list').offset,offset);
    assert.equal(view.focused,'row10');assert.equal(ui.snapshot().labels.labels,19);
    view.close();ui.capture();assert.equal(ui.currentPages().length,0);
  }finally{ui.dispose();await engine.dispose();}
});
