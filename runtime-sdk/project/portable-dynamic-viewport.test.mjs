// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine,Sprite} from '@egret/engine';
import {createAndroidPortableProject} from './portable-android.mjs';
import {readAndroidViewport} from './portable-viewport.mjs';
import {Mesh3D,Scene3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D,nativeWorldSceneScale} from './portable-world3d.mjs';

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

test('a finger that leaves while the layout changes is let go without a click, and an editor goes on',async()=>{
  let measured=viewport(1,320,180);const events=[];
  const native={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),page(){},releasePage(){}};
  const player=createAndroidPortableProject({width:320,height:180,dynamicViewport:true,openGame(){return {
    width:320,height:180,pages:[],capture(){},resize(){},close(){},input(event){events.push(event);}
  };}},native);
  await player.start();try{
    assert.equal(player.input({type:'down',id:0,x:100,y:100}),true);
    assert.equal(player.input({type:'down',id:1,x:120,y:100}),true);
    // The surface has no size for a moment, and gets the one that it had: no layout follows that would let the finger go.
    measured=null;
    assert.equal(player.input({type:'move',id:0,x:140,y:100}),false);
    assert.equal(player.input({type:'up',id:0,x:140,y:100}),true);
    assert.equal(player.input({type:'cancel',id:1,x:140,y:100}),true);
    assert.equal(player.input({type:'editorFocus',id:7}),true);
    assert.equal(player.input({type:'editorChange',id:7,text:'灯'}),true);
    measured=viewport(1,320,180);
    assert.equal(player.input({type:'down',id:0,x:50,y:50}),true);
    assert.deepEqual(events.map(({type,id})=>type+id),['down1','down2','cancel1','cancel2','editorFocus7','editorChange7','down1']);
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

test('retire a resize-refused native draw without acknowledgement or a new device epoch',async()=>{
  let measured=viewport(1,400,300);
  const calls=[];
  const native={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),page(){},releasePage(){}};
  const player=createAndroidPortableProject({width:320,height:180,dynamicViewport:true,async openGame(host){
    let width=400,height=300;
    const engine=await createEngine({host});
    return {get width(){return width;},get height(){return height;},pages:[],
      capture(index){calls.push(['capture',index]);return engine.captureSharedFrame({width,height,clearColor:0,clearAlpha:1,outputAlpha:'opaque'});},
      resize(next){width=next.width;height=next.height;calls.push(['resize',next.revision]);},
      confirmFrame(index){calls.push(['confirm',index]);},
      retireFrame(index){calls.push(['retire',index]);},
      close(){return engine.dispose();}
    };
  }},native);
  try {
    await player.start();
    assert.deepEqual(dimensions(player.frame(0,1,-1)),[400,300]);
    assert.equal(player.confirmFrame(0,1),true);
    assert.deepEqual(dimensions(player.frame(16,1,0)),[400,300]);
    measured=viewport(2,300,500);
    assert.equal(player.retireViewportFrame(0,1),false,'Confirmed predecessor is still valid');
    assert.equal(player.retireViewportFrame(1,0),false,'Old epoch cannot retire current frame');
    assert.equal(player.retireViewportFrame(1,1),true);
    assert.equal(player.retireViewportFrame(1,1),false,'A retirement is delivered at most once');
    assert.equal(player.confirmFrame(1,1),false,'Refused frame never acknowledges');
    assert.deepEqual(dimensions(player.frame(32,1,0)),[300,500]);
    assert.equal(player.confirmFrame(2,1),true);
    assert.deepEqual(calls,[['capture',0],['confirm',0],['capture',1],['retire',1],['resize',2],['capture',2],['confirm',2]]);
  } finally {await player.close();}
});

test('a surface that loses its size while a frame is under way does not end the game',async()=>{
  let measured=viewport(1,400,300);
  const calls=[];
  const native={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),page(){},releasePage(){}};
  const player=createAndroidPortableProject({width:320,height:180,dynamicViewport:true,async openGame(host){
    let width=400,height=300;
    const engine=await createEngine({host});
    return {get width(){return width;},get height(){return height;},pages:[],
      capture(){return engine.captureSharedFrame({width,height,clearColor:0,clearAlpha:1,outputAlpha:'opaque'});},
      resize(next){width=next.width;height=next.height;calls.push(['resize',next.revision]);},
      confirmFrame(index){calls.push(['confirm',index]);},
      retireFrame(index){calls.push(['retire',index]);},
      close(){return engine.dispose();}
    };
  }},native);
  try {
    await player.start();
    assert.deepEqual(dimensions(player.frame(0,1,-1)),[400,300]);
    assert.equal(player.confirmFrame(0,1),true);
    // A window folds away between the request for a frame and its capture. The player retires what no surface shows.
    measured=null;
    assert.deepEqual(dimensions(player.frame(16,1,0)),[400,300]);
    assert.equal(player.retireViewportFrame(1,1),true);
    measured=viewport(2,300,500);
    assert.deepEqual(dimensions(player.frame(32,1,0)),[300,500]);
    assert.equal(player.confirmFrame(2,1),true);
    assert.deepEqual(calls,[['confirm',0],['retire',1],['resize',2],['confirm',2]]);
  } finally {await player.close();}
});

test('an old RSL1 capture retires before a fresh-size World3D packet replaces it',async()=>{
  let measured=viewport(1,400,300),world;
  const native={projectViewportVersion:()=>1,projectViewport:()=>JSON.stringify(measured),page(){},releasePage(){},
    projectFrameVersion:()=>8,portableWorldVersion:()=>10,worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,
    worldComposableVersion:()=>20,worldSceneScaleVersion:()=>1};
  const player=createAndroidPortableProject({width:320,height:180,dynamicViewport:true,async openGame(host){
    let width=400,height=300;
    const engine=await createEngine({host});
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:4/3}).setPosition(0,0,5);
    scene.addChild(new Mesh3D(createPlaneGeometry3D({width:1,height:1}),createUnlitMaterial3D({color:0xffffff})));
    world=createPortableWorld3D(()=>({scene,camera,post:{},sceneScale:nativeWorldSceneScale(host.viewport.current,1)}),{
      composableWorld3D:true,composablePost:true,composableSceneScale:true,residentGeometry:true,streamGeometry:true
    });
    return {get width(){return width;},get height(){return height;},pages:[],world3D:world,
      capture(){return engine.captureSharedFrame({width,height,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});},
      resize(next){width=next.width;height=next.height;},confirmFrame(){},retireFrame(){},close(){return engine.dispose();}
    };
  }},native);
  function packetInfo(bytes){
    const p=Buffer.from(bytes),aux=p.readUInt32LE(16)>>>16,start=p.length-p.readUInt32LE(8)-aux;
    assert.equal(p.toString('ascii',0,4),'E3DB');
    for(let i=start+16;i<start+aux;){
      const section=p.toString('ascii',i,i+4),length=p.readUInt32LE(i+4);
      if(section==='RSL1'){
        const size=p.subarray(i+8,i+8+length);
        return {id:p.readUInt32LE(4),complete:Boolean(p.readUInt32LE(160)&1),batches:p.readUInt32LE(168),
          resolution:[size.readUInt32LE(4),size.readUInt32LE(8)],physical:[size.readUInt32LE(12),size.readUInt32LE(16)]};
      }
      i+=8+length;
    }
    assert.fail('missing real RSL1 section');
  }
  try {
    await player.start();
    const first=packetInfo(player.frame(0,1,-1));
    assert.deepEqual(first.physical,[800,600]);assert(first.complete&&first.batches>0);
    assert(player.confirmFrame(0,1));
    const stale=packetInfo(player.frame(16,1,0));
    assert.deepEqual(stale.physical,[800,600]);assert(!stale.complete&&stale.batches===0);
    measured=viewport(2,300,500);
    assert(player.retireViewportFrame(stale.id,1));
    assert.equal(player.confirmFrame(stale.id,1),false);
    const resized=packetInfo(player.frame(32,1,0));
    assert.deepEqual(resized.physical,[600,1000]);assert.deepEqual(resized.resolution,[300,500]);
    // The skipped id is not a GPU predecessor. Existing wire validation
    // deliberately requires a fresh complete packet rather than a delta gap.
    assert(resized.complete&&resized.batches>0);
    assert(player.confirmFrame(resized.id,1));
    const steady=packetInfo(player.frame(48,1,resized.id));
    assert.deepEqual(steady.physical,resized.physical);assert(!steady.complete&&steady.batches===0);
    assert(player.confirmFrame(steady.id,1));
  }finally{await player.close();}
});
