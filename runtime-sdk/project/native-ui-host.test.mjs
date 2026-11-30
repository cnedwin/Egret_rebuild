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
