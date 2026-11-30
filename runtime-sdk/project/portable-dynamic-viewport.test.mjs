// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine,Sprite} from '@egret/engine';
import {createAndroidPortableProject} from './portable-android.mjs';
import {readAndroidViewport} from './portable-viewport.mjs';

const viewport=(revision,width,height,pixelRatio=2)=>({revision,width,height,
  pixelWidth:width*pixelRatio,pixelHeight:height*pixelRatio,pixelRatio,insets:{left:3,top:5,right:7,bottom:2}});
function dimensions(packet){const view=new DataView(packet);return [view.getUint32(8,true),view.getUint32(12,true)];}

test('a pending surface layout retains non-positional key release',async()=>{
  let measured=viewport(1,320,180);const keys=[];
  const native={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),windowControlsVersion:()=>1,
    hostStart(){return false;},hostCancel(){},hostTake(){},page(){},releasePage(){}};
  const player=createAndroidPortableProject({width:320,height:180,dynamicViewport:true,openGame(){return {
    width:320,height:180,pages:[],capture(){},resize(){},confirmFrame(){},retireFrame(){},close(){},dispatchKey(type,sample){keys.push([type,sample.code]);return true;}
  };}},native);
  await player.start();try{
    assert.equal(player.input({type:'keyDown',code:'KeyW',key:'w'}),true);
    measured=viewport(2,400,240);
    assert.equal(player.input({type:'keyUp',code:'KeyW',key:'w'}),true);
    assert.equal(player.input({type:'down',id:0,x:100,y:100}),false);
    assert.deepEqual(keys,[['down','KeyW'],['up','KeyW']]);
  }finally{await player.close();}
});

test('Android dynamic stage measures before open, projects contacts, and acknowledges only actual draws',async()=>{
  let measured=viewport(1,400,300),host;
  const calls=[],events=[];
  const native={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),page(){},releasePage(){}};
  const player=createAndroidPortableProject({width:320,height:180,dynamicViewport:true,async openGame(services){
    host=services;
    assert.deepEqual(host.viewport.current,measured);
    let width=host.viewport.current.width,height=host.viewport.current.height;
    const engine=await createEngine({host}),scope=engine.createScope(),node=scope.use(new Sprite());
    engine.stage.addChild(node);node.graphics.beginFill(0x123456).drawRect(0,0,30,30).endFill();
    return {get width(){return width;},get height(){return height;},pages:[],
      capture(index){calls.push(['capture',index]);return engine.captureSharedFrame({width,height,clearColor:0,clearAlpha:1,outputAlpha:'opaque'});},
      resize(next){assert.equal(host.viewport.current,next);width=next.width;height=next.height;calls.push(['resize',next.revision]);},
      input(event){events.push(event);},
      confirmFrame(index){calls.push(['confirm',index]);},
      retireFrame(index){calls.push(['retire',index]);},
      close(){scope.dispose();return engine.dispose();}
    };
  }},native);
  try {
    await player.start();
    assert.deepEqual(dimensions(player.frame(0,1,-1)),[400,300]);
    assert.throws(()=>player.frame(16,1,-1),/previous frame not acknowledged/);
    assert.equal(player.confirmFrame(0,0),false);
    assert.equal(player.confirmFrame(0,1),true);
    assert.equal(player.confirmFrame(0,1),false);
    assert(player.input({type:'down',id:0,x:160,y:90}));
    assert.deepEqual([events[0].x,events[0].y],[200,150]);
    measured=null;
    assert.equal(player.input({type:'move',id:0,x:160,y:90}),false);
    measured=viewport(2,300,500);
    assert.equal(player.input({type:'move',id:0,x:100,y:100}),false,'Old physical revision cannot deliver a contact');
    assert.deepEqual(dimensions(player.frame(16,1,0)),[300,500]);
    assert.equal(events[1].type,'cancel');
    assert.equal(player.input({type:'up',id:0,x:100,y:100}),false);
    assert(player.input({type:'down',id:1,x:160,y:90}));
    assert.deepEqual([events.at(-1).x,events.at(-1).y],[150,250]);
    // The interrupted second draw must never be confirmed after the epoch changes.
    player.pause();player.resume();
    assert.equal(player.confirmFrame(1,1),false);
    assert.deepEqual(dimensions(player.frame(32,2,-1)),[300,500]);
    assert.equal(player.confirmFrame(2,1),false);
    assert.equal(player.confirmFrame(2,2),true);
    assert.deepEqual(dimensions(player.frame(48,2,2)),[300,500]);
    // A new EGL epoch can invalidate a capture even without an app pause.
    assert.deepEqual(dimensions(player.frame(64,3,-1)),[300,500]);
    assert.equal(player.confirmFrame(3,2),false);
    assert.equal(player.confirmFrame(4,3),true);
    assert.deepEqual(calls,[['capture',0],['confirm',0],['resize',2],['capture',1],['retire',1],['capture',2],['confirm',2],
      ['capture',3],['retire',3],['capture',4],['confirm',4]]);
  } finally {await player.close();}
});

test('dynamic viewport startup is measured, cancellable, and older bridges are not admitted',async()=>{
  assert.throws(()=>createAndroidPortableProject({width:10,height:10,dynamicViewport:true,openGame(){}},{}),/not available/);
  const invalid={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify({...viewport(1,100,100),pixelWidth:7})};
  assert.throws(()=>readAndroidViewport(invalid),/Invalid Android measured viewport/);
  let opened=0;
  const player=createAndroidPortableProject({width:10,height:10,dynamicViewport:true,openGame(){opened++;}},
    {projectViewportVersion:()=>1,projectViewport:()=> 'null'});
  const pending=player.start();
  await Promise.resolve();
  await player.close().catch(()=>{});
  await assert.rejects(pending);
  assert.equal(opened,0);
});
