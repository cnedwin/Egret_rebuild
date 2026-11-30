// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine,Sprite,Bitmap,createAssetRef,createAssetType,createImageData2D,createTexture,isTexture} from '@egret/engine';
import {captureHost} from '../scene/scene.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';
import {openEngineProject} from './portable-engine-project.mjs';
import {defineSharedGame,openSharedGame} from './shared-game.mjs';
import {Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {layerWorldHudBody} from '../scene/project-static-layers.mjs';

async function actualScene(){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  engine.stage.addChild(scope.use(new Sprite())).graphics.beginFill(0xff0000).drawRect(0,0,4,4).endFill();
  const capture=(width=8,height=8,alpha=1)=>engine.captureSharedFrame({width,height,clearColor:0,clearAlpha:alpha,
    outputAlpha:alpha?'opaque':'premultiplied'});
  return {capture,close:async()=>{scope.dispose();await engine.dispose();}};
}
test('actual negotiated Metal owner can bake during game setup, then restore immutable layers before presentation',async()=>{
  const source=await actualScene(),calls=[];let epoch=1,layer;
  const bridge={projectLayerVersion:()=>1,layerEnsure:()=>true,layerEpoch:()=>epoch,
    layerBake(packet){calls.push(['bake',new Uint8Array(packet).slice()]);return true;},
    layerRelease(packet){calls.push(['release',new Uint8Array(packet).slice()]);return true;},
    upload:()=>true,release:()=>true};
  const scene=createIosScene(bridge,async host=>{
    assert(host.sharedGameCapabilities.includes('ui.staticLayers'));
    const layers=host.createStaticLayers(()=>[]);layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:1,y:1,width:4,height:4}]);
    return {width:8,height:8,pages:[],capture:()=>source.capture(),close:source.close};
  });
  try{
    await scene.start();assert.equal(layer.state,'ready');assert(scene.publish(false));
    assert.equal(Buffer.from(scene.frame(1,1,-1)).toString('ascii',0,4),'LFR1');assert.equal(calls.length,1);
    epoch=2;assert(scene.publish(true));assert(scene.restoreLayersSync(2));
    assert.equal(calls.length,2);assert.deepEqual(calls[0][1],calls[1][1]);
    assert.equal(Buffer.from(scene.frame(2,2,-1)).toString('ascii',0,4),'LFR1');assert(scene.confirmFrame(2));
    await layer.dispose();assert.equal(calls.at(-1)[0],'release');
  }finally{await scene.close();}
});

test('a forged/native version without command transport never reports usable static layers',async()=>{
  const source=await actualScene();let seen;
  const scene=createPortableScene({},async host=>{seen=host;return {width:8,height:8,pages:[],capture:()=>source.capture(),close:source.close};},
    'Controlled',{advanced2D:true,staticLayers:true,sharedGameCapabilities:['ui.staticLayers']});
  try{await scene.start();assert(!seen.sharedGameCapabilities.includes('ui.staticLayers'));assert.equal(seen.createStaticLayers,undefined);}
  finally{await scene.close();}
});

test('Android binary mailbox admits layers only after actual owner result and restores before new-epoch frame',async()=>{
  const source=await actualScene(),queued=[],replies=new Map();let layer;
  const native={projectFrameVersion:()=>7,projectLayerVersion:()=>1,projectLayerTransport:()=>2,
    hostStart:()=>false,hostCancel:()=>{},hostTake:id=>replies.get(id),layerRecoveryReady:()=>{},
    hostStartLayer(id,action,packet){assert(packet instanceof ArrayBuffer);queued.push({id,action,packet});return true;},
    page:()=>{},releasePage:()=>{}};
  const project=createAndroidPortableProject({width:8,height:8,async openGame(host){
    assert(host.sharedGameCapabilities.includes('ui.staticLayers'));
    const layers=host.createStaticLayers(()=>[]);await layers.whenReady();layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:1,y:1,width:4,height:4}]);return {width:8,height:8,pages:[],capture:()=>source.capture(),close:source.close};
  }},native);
  const next=async()=>{for(let i=0;i<20&&!queued.length;i++)await Promise.resolve();return queued.shift();};
  const deliver=(job,epoch)=>{replies.set(job.id,JSON.stringify({epoch}));project.hostResult(job.id,true);};
  try{
    const starting=project.start(),barrier=await next();assert.equal(barrier.action,'egret.layerReady');assert.equal(layer,undefined);deliver(barrier,1);const first=await next();assert.equal(first.action,'egret.layerBake');assert.equal(layer.state,'empty');
    deliver(first,1);await starting;assert.equal(layer.state,'ready');assert.equal(Buffer.from(project.frame(0,1,-1)).toString('ascii',0,4),'LFR1');
    const recovery=project.restoreLayers(2),newBarrier=await next();assert.equal(newBarrier.action,'egret.layerReady');deliver(newBarrier,2);const second=await next();assert.equal(second.action,'egret.layerBake');assert.equal(layer.state,'stale');
    assert.deepEqual(new Uint8Array(first.packet),new Uint8Array(second.packet));deliver(second,2);await recovery;
    assert.equal(Buffer.from(project.frame(1,2,-1)).toString('ascii',0,4),'LFR1');assert(project.confirmFrame(1,2));
    const disposal=layer.dispose(),release=await next();assert.equal(release.action,'egret.layerRelease');deliver(release,2);await disposal;
  }finally{await project.close();}
});

test('Harmony takes binary layer jobs before setup returns, discards old epoch jobs and restores immutable accepted content',async()=>{
  const source=await actualScene();
  let layer;
  const session=createHarmonySession(async host=>{
    assert(host.sharedGameCapabilities.includes('ui.staticLayers'));
    const layers=host.createStaticLayers(()=>[]);layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:1,y:1,width:4,height:4}]);return {width:8,height:8,pages:[],capture:()=>source.capture(),close:source.close};
  },{},undefined,{projectLayerVersion:1});
  const next=async()=>{for(let i=0;i<100;i++){const job=session.layerRequests()[0];if(job)return job;await Promise.resolve();}throw Error('Expected layer command');};
  try{
    const initial=await next();assert.equal(layer.state,'empty');assert.equal(initial.ownerOperation,1);assert(session.layerResult(initial.id,0,1));
    await session.ready;session.pages(false);assert.equal(layer.state,'ready');
    const update=layer.update(source.capture(4,4,0));const refusal=assert.rejects(update,/epoch|Refused|refused/);
    const stale=await next();assert.equal(stale.epoch,1);
    session.pages(true);assert.equal(session.layerRestoreState(2),0);await refusal;
    const barrier=await next();assert.equal(barrier.ownerOperation,2);assert(session.layerResult(barrier.id,0,2));const recovery=await next();assert.notEqual(recovery.id,stale.id);assert.equal(recovery.epoch,2);
    assert.equal(session.layerResult(stale.id,0,2),false);assert.deepEqual(new Uint8Array(recovery.data),new Uint8Array(initial.data));
    assert(session.layerResult(recovery.id,0,2));
    for(let i=0;i<100&&session.layerRestoreState(2)===0;i++)await Promise.resolve();
    assert.equal(session.layerRestoreState(2),1);assert.equal(layer.state,'ready');
    assert.equal(Buffer.from(session.frame(1,2,-1)).toString('ascii',0,4),'LFR1');assert(session.confirmLayerFrame(1));
    const disposal=layer.dispose(),release=await next();assert.equal(release.ownerOperation,0);assert(session.layerResult(release.id,0,2));await disposal;
  }finally{await session.close();}
});

test('engine project gives setup a real retained layer owner, not a private page manager or public renderer control',async()=>{
  let layer,services;
  const calls=[];
  const bridge={projectLayerVersion:()=>1,layerEnsure:()=>true,layerEpoch:()=>12,
    layerBake(packet){calls.push(new Uint8Array(packet).slice());return true;},layerRelease:()=>true,
    upload:()=>true,release:()=>true};
  const scene=createIosScene(bridge,host=>openEngineProject({width:8,height:8,requires:['ui.staticLayers'],async create(value){
    services=value;assert(services.staticLayers);assert.equal(services.staticLayers.recoverSync,undefined);
    layer=services.staticLayers.createLayer();
    services.engine.stage.addChild(services.scope.use(new Sprite())).graphics.beginFill(0xabcdef).drawRect(0,0,2,2).endFill();
    const frame=services.engine.captureSharedFrame({width:4,height:4,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
    await layer.update(frame);
    services.staticLayers.setPlacements([{layer,x:0,y:0,width:4,height:4}]);
    return {update(){}};
  }},host));
  try{await scene.start();assert.equal(layer.state,'ready');assert(scene.publish(false));assert.equal(calls.length,1);
    assert.equal(Buffer.from(scene.frame(1,12,-1)).toString('ascii',0,4),'LFR1');assert(scene.confirmFrame(1));await layer.dispose();}
  finally{await scene.close();}
});

test('cached pixels may outlive a source lease, but context recovery refuses replacement of that exact slot identity',async()=>{
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const pixels=new Uint8Array([255,0,0,255]),image=createImageData2D({width:1,height:1,pixels});
  const other=createImageData2D({width:1,height:1,pixels});
  const type=createAssetType('source-identity',isTexture);
  engine.assets.register(type,{async load(){return createTexture(image);},dispose(texture){texture.dispose();}});
  const lease=scope.use(await engine.assets.acquire(createAssetRef(type,'layer')));
  const bitmap=engine.stage.addChild(scope.use(new Bitmap(lease)));
  const capture=(width=8,height=8,alpha=1)=>engine.captureSharedFrame({width,height,clearColor:0,clearAlpha:alpha,outputAlpha:alpha?'opaque':'premultiplied'});
  let pages=[{slot:1,width:1,height:1,source:image,pixels:()=>pixels}],layer,epoch=1,bakes=0;
  const scene=createIosScene({projectLayerVersion:()=>1,layerEnsure:()=>true,layerEpoch:()=>epoch,
    layerBake(){bakes++;return true;},layerRelease:()=>true,upload:()=>true,release:()=>true},async host=>{
    const layers=host.createStaticLayers(()=>pages);layer=layers.createLayer();await layer.update(capture(4,4,0));bitmap.visible=false;
    layers.setPlacements([{layer,x:0,y:0,width:4,height:4}]);
    return {width:8,height:8,pages,currentPages:()=>pages,capture:()=>capture(),async close(){scope.dispose();await engine.dispose();}};
  });
  try{
    await scene.start();assert.equal(layer.state,'ready');
    pages=[{slot:1,width:1,height:1,source:other,pixels:()=>pixels}];
    epoch=2;assert(scene.publish(true));
    assert.throws(()=>scene.restoreLayersSync(2),/original page owner/);
    assert.equal(layer.state,'stale');assert.equal(bakes,1);
    assert.throws(()=>scene.frame(1,2,-1),/not ready/);
  }finally{await scene.close();}
});

test('shared game declares the retained layer profile only for standalone 2D',()=>{
  const base={width:8,height:8,create(){return {};}};
  assert.deepEqual(defineSharedGame({...base,requires:['ui.staticLayers']}).requires,['ui.staticLayers']);
  assert.throws(()=>defineSharedGame({...base,requires:['ui.staticLayers','world3d']}),/standalone 2D/);
});

test('replacement requested inside a capture cannot invalidate its still-unconfirmed layer revision',async()=>{
  const source=await actualScene(),nativeReady=new Map();let layer,pending;
  const bridge={projectLayerVersion:()=>1,layerEnsure:()=>true,layerEpoch:()=>1,
    layerBake(bytes){const packet=new DataView(bytes);nativeReady.set(packet.getUint32(8,true),packet.getUint32(12,true));return true;},
    layerRelease:()=>true,upload:()=>true,release:()=>true};
  const scene=createIosScene(bridge,async host=>{
    const layers=host.createStaticLayers(()=>[]);layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:0,y:0,width:4,height:4}]);
    return {width:8,height:8,pages:[],capture(index){
      if(index===1){pending=layer.update(source.capture(4,4,0));void pending.catch(()=>{});}
      return source.capture();
    },close:source.close};
  });
  try{
    await scene.start();
    const frame=new DataView(scene.frame(1,1,-1));
    const id=frame.getUint32(24,true),revision=frame.getUint32(28,true);
    // Native renderer must still own exactly the immutable revision the
    // current frame names, even though game.update requested replacement.
    assert.equal(nativeReady.get(id),revision,'cannot retire an encoded frame reader before host acknowledgement');
    scene.confirmFrame(1);await pending;
    assert.equal(nativeReady.get(id),2);
    const next=new DataView(scene.frame(2,1,-1));assert.equal(next.getUint32(28,true),2);
    scene.confirmFrame(2);await layer.dispose();
  }finally{await scene.close();}
});

test('Android acknowledges the old frame before issuing in-tick replacement and defers a new capture until its actual acknowledgement',async()=>{
  const source=await actualScene(),queued=[],replies=new Map();let layer,pending,captures=0;
  const native={projectFrameVersion:()=>7,projectLayerVersion:()=>1,projectLayerTransport:()=>2,
    hostStart:()=>false,hostCancel:()=>{},hostTake:id=>replies.get(id),layerRecoveryReady:()=>{},
    hostStartLayer(id,action,packet){queued.push({id,action,packet});return true;},page:()=>{},releasePage:()=>{}};
  const project=createAndroidPortableProject({width:8,height:8,async openGame(host){
    const layers=host.createStaticLayers(()=>[]);layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:1,y:1,width:4,height:4}]);
    return {width:8,height:8,pages:[],capture(index){
      captures++;
      if(index===0){pending=layer.update(source.capture(4,4,0));void pending.catch(()=>{});}
      return source.capture();
    },close:source.close};
  }},native);
  const next=async()=>{for(let i=0;i<100;i++){if(queued.length)return queued.shift();await Promise.resolve();}throw Error('Expected native layer job');};
  const accept=job=>{replies.set(job.id,JSON.stringify({epoch:1}));project.hostResult(job.id,true);};
  try{
    const opening=project.start(),first=await next();accept(first);await opening;
    const old=new DataView(project.frame(0,1,-1));assert.equal(old.getUint32(28,true),1);assert.equal(queued.length,0);
    assert.equal(project.confirmFrame(0,99),false);assert.equal(queued.length,0);
    assert(project.confirmFrame(0,1));const replace=await next();assert.equal(replace.action,'egret.layerBake');
    assert.equal(project.frame(16,1,0),null);assert(project.takeDeferredLayerFrame());assert.equal(project.takeDeferredLayerFrame(),false);
    assert.equal(captures,1);accept(replace);await pending;
    const fresh=new DataView(project.frame(32,1,0));assert.equal(fresh.getUint32(28,true),2);assert.equal(fresh.getUint32(24,true),old.getUint32(24,true));
    assert.equal(captures,2);assert(project.confirmFrame(1,1));
    const disposal=layer.dispose(),release=await next();accept(release);await disposal;
  }finally{await project.close();}
});

test('version 2 actual retained HUD owner preserves E3DB identity and immutable same-tick transparent suffix',async()=>{
  const source=await actualScene(),worldScene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,aspect:1,near:.1,far:20});
  let layers,layer;
  const bridge={projectFrameVersion:()=>7,projectLayerVersion:()=>2,worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>1,
    layerEnsure:()=>true,layerEpoch:()=>1,layerBake:()=>true,layerRelease:()=>true,upload:()=>true,release:()=>true};
  const scene=createIosScene(bridge,async host=>{
    assert(host.sharedGameCapabilities.includes('ui.staticLayersWorldHud'));
    layers=host.createStaticLayers(()=>[]);layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:0,y:0,width:4,height:4}]);
    return {width:8,height:8,pages:[],capture:()=>source.capture(8,8,0),close:source.close,
      world3D:createPortableWorld3D(()=>({scene:worldScene,camera}),{residentGeometry:true,streamGeometry:true,composableWorld3D:true,composableLayeredHud:true})};
  });
  const tail=bytes=>{const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return bytes.subarray(bytes.length-data.getUint32(8,true));};
  try{
    await scene.start();
    const first=new Uint8Array(scene.frame(19,1,-1));assert.equal(Buffer.from(first.subarray(0,4)).toString(),'E3DB');
    const hud=tail(first),inner=layerWorldHudBody(hud);assert.equal(Buffer.from(hud.subarray(0,4)).toString(),'LFR2');
    assert.equal(new DataView(inner.buffer,inner.byteOffset,inner.byteLength).getUint32(4,true),19);
    assert.equal(inner[16],0);
    layers.setPlacements([]);
    const recovery=new Uint8Array(scene.recoverWorldFrame(1,19));
    assert.deepEqual(tail(recovery),hud,'same-tick replay must not use changed placements');
    assert(scene.confirmFrame(19));
    const plain=new Uint8Array(scene.frame(20,1,19)),plainHud=tail(plain);
    assert.equal(Buffer.from(plainHud.subarray(0,3)).toString(),'EGR');
    assert(scene.confirmFrame(20));await layer.dispose();
  }finally{await scene.close();}
});

test('mixed retained HUD extension requires actual version 2 and explicit shared game opt-in',async()=>{
  const base={width:8,height:8,create(){return {};}};
  assert.throws(()=>defineSharedGame({...base,requires:['ui.staticLayersWorldHud']}),/requires/);
  assert.deepEqual(defineSharedGame({...base,requires:['ui.staticLayers','world3d','world3d.composable','ui.staticLayersWorldHud']}).requires,
    ['ui.staticLayers','world3d','world3d.composable','ui.staticLayersWorldHud']);
  const source=await actualScene();
  const scene=createIosScene({projectLayerVersion:()=>1,worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>1,
    layerEnsure:()=>true,layerEpoch:()=>1,layerBake:()=>true,layerRelease:()=>true,upload:()=>true,release:()=>true},async host=>{
    assert(!host.sharedGameCapabilities.includes('ui.staticLayersWorldHud'));
    return {width:8,height:8,pages:[],capture:()=>source.capture(),close:source.close};
  });
  try{await scene.start();}finally{await scene.close();}
});

test('world HUD rebake borrows the combined authoritative table and never releases a live world texture page',async()=>{
  const source=await actualScene(),worldScene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,aspect:1,near:.1,far:20});
  const image={width:1,height:1},pixel=new Uint8Array([10,20,30,255]),worldPage={slot:9,source:image,width:1,height:1,pixels:()=>pixel,worldColor:true};
  const pages=Object.freeze([worldPage]);let layer,uploads=0,releases=0;
  const scene=createIosScene({projectLayerVersion:()=>2,worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>1,
    layerEnsure:()=>true,layerEpoch:()=>1,layerBake:()=>true,layerRelease:()=>true,upload(){uploads++;return true;},release(){releases++;return true;}},async host=>{
    const layers=host.createStaticLayers(()=>[]);layer=layers.createLayer();await layer.update(source.capture(4,4,0));
    layers.setPlacements([{layer,x:0,y:0,width:4,height:4}]);
    return {width:8,height:8,pages,currentPages:()=>pages,capture:()=>source.capture(8,8,0),close:source.close,
      world3D:createPortableWorld3D(()=>({scene:worldScene,camera}),{residentGeometry:true,streamGeometry:true,composableWorld3D:true,composableLayeredHud:true})};
  });
  try{await scene.start();assert(scene.publish(false));assert.equal(uploads,1);
    await layer.update(source.capture(4,4,0));assert.equal(uploads,1);assert.equal(releases,0);
    await layer.dispose();
  }finally{await scene.close();}
});

test('public openSharedGame carries the explicit layered HUD adapter to real portable scene capture',async()=>{
  let layer;
  const definition=defineSharedGame({width:8,height:8,requires:['ui','world3d','world3d.composable','ui.staticLayers','ui.staticLayersWorldHud'],
    async create({engine,scope,staticLayers}){
      const world=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({fov:60,aspect:1,near:.1,far:10});
      const marker=engine.stage.addChild(scope.use(new Sprite()));marker.graphics.beginFill(0xff0000).drawRect(0,0,4,4).endFill();
      layer=staticLayers.createLayer();await layer.update(engine.captureSharedFrame({width:4,height:4,clearAlpha:0,outputAlpha:'premultiplied'}));
      marker.visible=false;staticLayers.setPlacements([{layer,x:0,y:0,width:4,height:4}]);
      return {world3D:()=>({scene:world,camera})};
    }});
  const scene=createIosScene({projectLayerVersion:()=>2,worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>1,
    layerEnsure:()=>true,layerEpoch:()=>1,layerBake:()=>true,layerRelease:()=>true,upload:()=>true,release:()=>true},host=>
    openSharedGame(definition,host,{world3D:{kind:'native',compose:view=>createPortableWorld3D(view,
      {residentGeometry:true,streamGeometry:true,composableWorld3D:true,composableLayeredHud:true})}}));
  try{
    await scene.start();const bytes=new Uint8Array(scene.frame(1,1,-1)),v=new DataView(bytes.buffer);
    assert.equal(Buffer.from(bytes.subarray(bytes.length-v.getUint32(8,true),bytes.length-v.getUint32(8,true)+4)).toString(),'LFR2');
    assert(scene.confirmFrame(1));await layer.dispose();
  }finally{await scene.close();}
});
