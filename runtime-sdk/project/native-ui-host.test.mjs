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
      measureText(runs){return runs.map(run=>run.text.length*run.size/2);},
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

// A real shared modal owns pointer/focus and one FIFO question until disposal.
test('native confirm uses shared measured layout, modal focus, queued answers and abort retirement',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:screen(390,220),allowConfirm:true});
  try{
    let underlying=0;const base=ui.game.show({root:{type:'panel',width:390,height:220,children:[{type:'button',name:'underlying',text:'Open',x:15,y:15,width:70,height:48}]}},{bind:{underlying:{tap(){underlying++;}}}});
    assert(base.focus('underlying'));
    const first=ui.game.confirm('是否卖掉这个法宝？ Sell this treasure?',{title:'集市',no:'保留 Keep',yes:'卖出 Sell',initialFocus:'no'});
    const second=ui.game.confirm('继续下一波？',{yes:'继续',no:'返回'});
    await Promise.resolve();ui.capture();
    const named=name=>ui.game.semantics.snapshot.nodes.find(n=>n.name===name);
    const no=named('保留 Keep');assert(no?.bounds?.width>0&&no.bounds.height>=44);
    assert.equal(named('继续'),undefined);
    const key={code:'Enter',shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,repeat:false};
    assert(ui.input({type:'down',id:1,x:30,y:30}));assert(ui.input({type:'up',id:1,x:30,y:30}));assert.equal(underlying,0);
    assert(ui.dispatchKey('down',key));assert.equal(await first,false);
    await Promise.resolve();ui.capture();
    const yes=named('继续');assert(yes?.bounds?.width>0&&yes.bounds.height>=44);
    const {x,y,width,height}=yes.bounds;assert(ui.input({type:'down',id:2,x:x+width/2,y:y+height/2}));assert(ui.input({type:'up',id:2,x:x+width/2,y:y+height/2}));assert.equal(await second,true);
    ui.capture();assert.equal(base.focused,'underlying');
    const third=ui.game.confirm('先取消当前',{yes:'好',no:'取消'}),fourth=ui.game.confirm('不要挂回旧的',{yes:'好',no:'取消'});
    await Promise.resolve();ui.capture();controller.abort();
    assert.deepEqual(await Promise.all([third,fourth]),[false,false]);assert(ui.snapshot().closed);
  }finally{ui.dispose();await engine.dispose();}
});

test('native confirm rejects unadmitted and invalid measurement, and preserves no focus through reflow',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController(),host=fakeServices(controller.signal);
  const disabledEngine=await createEngine({host:captureHost()});
  const disabled=createNativeUiHost({engine:disabledEngine,host,screen:screen(390,220)});
  assert.throws(()=>disabled.game.confirm('Question'),{name:'NotSupportedError'});disabled.dispose();await disabledEngine.dispose();
  let invalid=true;const measured={...host,raster:{...host.raster,measureText(runs){return invalid?[NaN]:host.raster.measureText(runs);}}};
  const ui=createNativeUiHost({engine,host:measured,screen:screen(390,220),allowConfirm:true});
  try {
    await assert.rejects(ui.game.confirm('Bad measurement'),/invalid text measurement/);invalid=false;
    assert.throws(()=>ui.game.confirm('Invalid',{initialFocus:'maybe'}),/initialFocus/);
    const pending=ui.game.confirm('要保留这一笔交易吗？ '+('Long multilingual question 👨‍👩‍👧‍👦. '.repeat(18)),{yes:'交易',no:'保留',initialFocus:'no'});
    await Promise.resolve();ui.capture();ui.resize(screen(220,390));ui.capture();
    const no=ui.game.semantics.snapshot.nodes.find(n=>n.name==='保留');assert(no.bounds.width>0&&no.bounds.height>=44);
    ui.setInteractive(false);const key={code:'Enter',shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,repeat:false};assert.equal(ui.dispatchKey('down',key),false);ui.setInteractive(true);
    assert(ui.dispatchKey('down',key));assert.equal(await pending,false);ui.capture();assert.equal(ui.snapshot().labels.labels,0);assert.equal(ui.currentPages().length,0);
  }finally{ui.dispose();await engine.dispose();}
});

test('native confirm uses logical view-to-stage scale once, not a fabricated second CSS projection',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:{...screen(600,400),scale:.5},allowConfirm:true});
  try{
    const pending=ui.game.confirm('Question',{yes:'OK',no:'Cancel'});await Promise.resolve();ui.capture();
    const no=ui.game.semantics.snapshot.nodes.find(n=>n.name==='Cancel');assert(no.bounds.height>=44&&no.bounds.height<48);
    controller.abort();assert.equal(await pending,false);
  }finally{ui.dispose();await engine.dispose();}
});

test('native view drag uses the existing routed contact, real ghost, clips, modal and lifetime',async()=>{
 const engine=await createEngine({host:captureHost()}),controller=new AbortController(),ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:screen(320,180),allowDragAndDrop:true});
 const {game}=ui;let taps=0,drags=[],hover=[],ghost;
 try{
   const base=game.show({root:{type:'panel',width:320,height:180,children:[{type:'button',name:'a',text:'甲',x:10,y:10,width:45,height:45},{type:'button',name:'b',text:'乙',x:70,y:10,width:45,height:45},{type:'button',name:'c',text:'目标',x:150,y:10,width:45,height:45},{type:'panel',name:'clip',x:210,y:10,width:45,height:40,scroll:'vertical',children:[{type:'button',name:'hidden',text:'裁掉',x:0,y:55,width:45,height:45}]}]}},{bind:Object.fromEntries(['a','b','c','hidden'].map(name=>[name,{tap(){taps++;}}]))});
   const dnd=game.dragAndDrop(),remove=dnd.source(base.get('a'),{data:()=> 'a',ghost(){ghost=game.sprite(g=>g.beginFill(0xffff00).drawRect(-8,-8,16,16).endFill());game.text('宝',{size:16,layer:ghost});return ghost;}});dnd.source(base.get('b'),{data:()=> 'b'});
   const target=name=>dnd.target(base.get(name),{drop:data=>drags.push([name,data]),hover:(data,over)=>hover.push([name,data,over])});target('c');target('hidden');
   const event=(type,id,x,y)=>ui.input({type,id,x,y});
   event('down',1,20,20);event('up',1,20,20);assert.equal(taps,1);
   event('down',1,20,20);event('move',1,165,25);assert.equal(dnd.dragging,'a');assert(ghost.parent);
   event('down',2,80,20);event('move',2,165,25);event('up',2,165,25);assert.equal(dnd.dragging,'a');assert.deepEqual(drags,[]);
   event('up',1,165,25);assert.deepEqual(drags,[['c','a']]);assert.equal(dnd.dragging,undefined);assert.equal(ghost.parent,undefined);
   event('down',1,20,20);event('move',1,230,80);event('up',1,230,80);assert.deepEqual(drags,[['c','a']]);
   event('down',1,20,20);event('move',1,165,25);assert.equal(dnd.dragging,'a');const modal=game.show({label:'Drag interruption',modal:true,root:{type:'panel',width:150,height:100,anchor:'center',children:[{type:'button',name:'close',text:'关闭',width:80,height:45}] }},{bind:{close:{tap(){}}}});ui.updateViews(0);assert.equal(dnd.dragging,undefined);event('up',1,165,25);assert.deepEqual(drags,[['c','a']]);modal.close();
   event('down',1,20,20);event('move',1,165,25);ui.setInteractive(false);assert.equal(dnd.dragging,undefined);ui.setInteractive(true);event('up',1,165,25);assert.deepEqual(drags,[['c','a']]);
   event('down',1,20,20);event('move',1,165,25);remove();assert.equal(dnd.dragging,undefined);assert.equal(ghost.parent,undefined);event('up',1,165,25);
   base.close();dnd.dispose();await new Promise(resolve=>setTimeout(resolve,0));ui.capture();assert.equal(ui.snapshot().labels.labels,0);assert.equal(ui.currentPages().length,0);
 }finally{ui.dispose();await engine.dispose();}
});

test('native drag retires replaced helpers while cached and borrowed ghosts remain valid',async()=>{
 const engine=await createEngine({host:captureHost()}),controller=new AbortController(),ui=createNativeUiHost({engine,host:fakeServices(controller.signal),screen:screen(320,180),allowDragAndDrop:true});
 const {game}=ui;let drags=0,ghosts=[],cached,mode='fresh',remove;
 try{
   const base=game.show({root:{type:'panel',width:320,height:180,children:[{type:'button',name:'from',text:'拖',x:10,y:10,width:45,height:45},{type:'button',name:'to',text:'放',x:150,y:10,width:45,height:45}]}},{bind:{from:{tap(){}},to:{tap(){}}}});
   const dnd=game.dragAndDrop(),external=new Sprite();
   remove=dnd.source(base.get('from'),{data:()=>1,ghost(){
     if(mode==='borrowed')return external;
     if(mode==='cached'&&cached)return cached;
     const ghost=game.sprite(g=>g.beginFill(0xffff00).drawRect(-8,-8,16,16).endFill());game.text('图',{size:16,layer:ghost});ghosts.push(ghost);
     if(mode==='cached')cached=ghost;if(mode==='remove')remove();return ghost;
   }});const offTarget=dnd.target(base.get('to'),{drop(){drags++;}});
   const event=(type,id,x,y)=>ui.input({type,id,x,y});
   async function carry(id,drop=true){event('down',id,20,20);event('move',id,165,25);if(drop)event('up',id,165,25);else event('cancel',id,165,25);await Promise.resolve();ui.capture();}
   for(let i=1;i<=40;i++){await carry(i);assert.equal(drags,i);if(i>1)assert(ghosts[i-2].isDisposed,'replaced helper is disposed immediately');assert(!ghosts[i-1].isDisposed);}
   assert(ui.snapshot().labels.labels<=3,'at most one reusable helper label plus two authored labels');
   mode='cached';await carry(41);const reused=cached;await carry(42);assert.equal(cached,reused);assert(!cached.isDisposed);assert.equal(drags,42);
   await carry(43,false);assert.equal(drags,42);assert(!cached.isDisposed);assert.equal(cached.parent,undefined);
   mode='remove';await carry(44);assert(ghosts.at(-1).isDisposed,'reentrant orphan must retire');assert.equal(drags,42);
   const borrow=dnd.source(base.get('from'),{data:()=>1,ghost:()=>external});await carry(45);assert.equal(drags,43);offTarget();let accepts=0,removeTarget;removeTarget=dnd.target(base.get('to'),{accepts(){if(++accepts===2)removeTarget();return true;},drop(){drags++;}});await carry(46);assert.equal(drags,43,'acceptance cannot drop after removing its own target');borrow();dnd.dispose();assert(!external.isDisposed,'external object remains caller-owned');assert(cached.isDisposed);external.dispose();
   base.close();await new Promise(resolve=>setTimeout(resolve,0));ui.capture();assert.equal(ui.snapshot().labels.labels,0);assert.equal(ui.currentPages().length,0);
 }finally{ui.dispose();await engine.dispose();}
});
test('native UI permits an explicitly bounded large semantic map without changing its default',async()=>{
  const engine=await createEngine({host:captureHost()}),controller=new AbortController();
  const host=fakeServices(controller.signal);
  const ui=createNativeUiHost({engine,host,screen:screen(320,180),maxSemanticNodes:1024});
  try{
    for(let i=0;i<300;i++)ui.game.semantics.add({id:'plot-'+i,role:'button',
      describe:()=>({name:'Plot '+i,bounds:{x:0,y:0,width:1,height:1}})});
    ui.game.semantics.publish();
    assert.throws(()=>createNativeUiHost({engine,host,screen:screen(320,180),maxSemanticNodes:1025}),/semantic/i);
    const standardEngine=await createEngine({host:captureHost()});
    const standard=createNativeUiHost({engine:standardEngine,host,screen:screen(320,180)});
    try{
      for(let i=0;i<256;i++)standard.game.semantics.add({id:'default-'+i,role:'button',
        describe:()=>({name:'Default '+i,bounds:{x:0,y:0,width:1,height:1}})});
      assert.throws(()=>standard.game.semantics.add({id:'overflow',role:'button',
        describe:()=>({name:'Overflow',bounds:{x:0,y:0,width:1,height:1}})}),/UI_SEMANTICS_CAPACITY/);
    }finally{standard.dispose();await standardEngine.dispose();}
  }finally{ui.dispose();await engine.dispose();}
});
