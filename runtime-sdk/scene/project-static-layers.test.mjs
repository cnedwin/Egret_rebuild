// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine,Sprite} from '@egret/engine';
import {captureHost} from './scene.mjs';
import {encodeProjectFrame} from './project-frame.mjs';
import {createNativeStaticLayers,encodeLayerBake,encodeLayerRelease,encodeLayerFrame,inspectLayerBake} from './project-static-layers.mjs';

async function fixture(){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope(),sprite=engine.stage.addChild(scope.use(new Sprite()));
  sprite.graphics.beginFill(0xff0000).drawRect(0,0,4,4).endFill();
  const frame=engine.captureSharedFrame({width:8,height:8,clearColor:0,clearAlpha:0,outputAlpha:'premultiplied'});
  return {engine,scope,frame,close:async()=>{scope.dispose();await engine.dispose();}};
}
const word=(packet,at)=>new DataView(packet.buffer,packet.byteOffset,packet.byteLength).getUint32(at,true);
const ack=({id,revision,epoch})=>({id,revision,epoch});

function adapter(options={}){
  const baked=[],released=[],restore=[],wakes=[];
  const controller=createNativeStaticLayers({prepareBake:(frame,id,revision)=>encodeLayerBake(frame,id,revision,new Map()),
    async submitBake(packet,context){baked.push({packet:packet.slice(),context});return options.submitBake?options.submitBake(packet,context):ack(context);},
    async releaseNative(packet,context){released.push({packet:packet.slice(),context});return ack(context);},
    async restoreBake(packet,context){restore.push({packet:packet.slice(),context});},
    async waitReady(){wakes.push(true);},...options.override});
  return {controller,baked,released,restore,wakes};
}

test('native layer encode retains actual transparent EGR bytes; no placements keep previous wire unchanged',async()=>{
  const f=await fixture();try{
    const bake=encodeLayerBake(f.frame,9,3,new Map());const info=inspectLayerBake(bake);
    assert.deepEqual([info.id,info.revision,info.width,info.height,info.bytes],[9,3,8,8,256]);
    assert.equal(Buffer.from(bake).subarray(0,4).toString(),'LBK1');
    assert.equal(word(bake,28),3);assert.equal(bake[43],0);
    assert.deepEqual(bake.subarray(24),encodeProjectFrame(f.frame,3,new Map()));
    const foreground=encodeProjectFrame({...f.frame,clearAlpha:1,outputAlpha:'opaque'},19,new Map());assert.equal(encodeLayerFrame(foreground,[]),foreground);
    const frame=encodeLayerFrame(foreground,[{id:9,revision:3,x:-2,y:1,width:8,height:8,
      effect:{bounds:{x:0,y:0,width:2,height:2},multiply:[.5,1,1],add:[0,.2,0]}}]);
    assert.equal(Buffer.from(frame).subarray(0,4).toString(),'LFR1');assert.equal(word(frame,12),1);assert.equal(word(frame,24),9);
    assert.deepEqual(frame.subarray(96),foreground);
    const release=encodeLayerRelease(9,3);assert.equal(Buffer.from(release).toString('ascii',0,4),'LRL1');assert.equal(word(release,12),3);
    assert.throws(()=>encodeLayerBake({...f.frame,clearAlpha:1},9,4,new Map()),/transparent/);
    assert.throws(()=>encodeLayerBake({...f.frame,width:2049},9,4,new Map()),/dimension/);
    assert.throws(()=>encodeLayerBake({...f.frame,commands:[{kind:'mesh'}]},9,4,new Map()),/rectangles and images/);
    assert.throws(()=>encodeLayerBake({...f.frame,shadersReading:true},9,4,new Map()),/custom shaders/);
    assert.throws(()=>encodeLayerBake({...f.frame,commands:f.frame.commands.map(command=>({...command,shader:{use:0,row:0}}))},9,4,new Map()),/custom shaders/);
    assert.throws(()=>encodeLayerFrame(Uint8Array.from([69,51,68,66]),[{id:9,revision:3,x:0,y:0,width:1,height:1}]),/2D/);
  }finally{await f.close();}
});

test('native ready state follows actual acknowledged update; placement uses latest successful revision, never pending',async()=>{
  const f=await fixture(),wait=[];let deferred=false;
  const a=adapter({submitBake:async(packet,context)=>deferred?await new Promise(resolve=>wait.push(()=>resolve(ack(context)))):ack(context)});
  try{
    const cache=a.controller,layer=cache.createLayer();assert.equal(layer.state,'empty');
    assert.throws(()=>cache.setPlacements([{layer,x:0,y:0,width:8,height:8}]),/ready/);
    await layer.update(f.frame);assert.equal(layer.state,'ready');assert.equal(cache.getStatus().residentBytes,256);
    cache.setPlacements([{layer,x:0,y:0,width:8,height:8}]);assert.equal(cache.revision,1);
    const foreground=encodeProjectFrame({...f.frame,clearAlpha:1,outputAlpha:'opaque'},2,new Map());
    deferred=true;const pending=layer.update(f.frame);assert.equal(layer.state,'ready');assert.equal(cache.getStatus().residentBytes,512);
    assert.equal(word(cache.encodePresentation(foreground),28),1);await assert.rejects(layer.update(f.frame),/pending/);
    wait.shift()();await pending;assert.equal(cache.getStatus().residentBytes,256);
    assert.equal(word(cache.encodePresentation(foreground),28),2);await layer.dispose();
    assert.equal(layer.state,'disposed');assert.throws(()=>cache.encodePresentation(foreground),/ready/);
    assert.equal(cache.getStatus().residentBytes,0);assert.equal(a.released.length,1);assert.equal(word(a.released[0].packet,12),2);
  }finally{await a.controller.close();await f.close();}
});

test('failure keeps old pixels and exact immutable recovery; stale ack cannot publish across device epochs',async()=>{
  const f=await fixture();let reject=false,park=false,resume;
  const a=adapter({submitBake:async(packet,context)=>park?await new Promise(resolve=>{resume=()=>resolve(ack(context));}):reject?({id:context.id,revision:0,epoch:context.epoch}):ack(context)});
  try{
    const c=a.controller,l=c.createLayer();await l.update(f.frame);
    c.setPlacements([{layer:l,x:0,y:0,width:8,height:8}]);const foreground=encodeProjectFrame({...f.frame,clearAlpha:1,outputAlpha:'opaque'},5,new Map());
    reject=true;await assert.rejects(l.update(f.frame),/acknowledgement/);assert.equal(l.state,'ready');assert.equal(word(c.encodePresentation(foreground),28),1);
    reject=false;park=true;const pending=l.update(f.frame);c.invalidate();assert.equal(l.state,'stale');assert.equal(c.getStatus().residentBytes,0);
    await assert.rejects(pending,/epoch|cancelled/);assert.throws(()=>c.encodePresentation(foreground),/ready/);
    resume();park=false;await c.recover();assert.equal(l.state,'ready');assert.equal(a.restore.length,1);
    assert.deepEqual(a.restore[0].packet,a.baked[0].packet);assert.equal(word(c.encodePresentation(foreground),28),1);
    await l.update(f.frame);assert.equal(word(c.encodePresentation(foreground),28),4);
  }finally{await a.controller.close();await f.close();}
});

test('dispose while bake pending never publishes its late target, but releases accepted revision',async()=>{
  const f=await fixture();let resume;
  const a=adapter({submitBake:async(packet,context)=>await new Promise(resolve=>{resume=()=>resolve(ack(context));})});
  try{
    const l=a.controller.createLayer(),pending=l.update(f.frame),retired=l.dispose();
    resume();await assert.rejects(pending,/disposed/);await retired;
    assert.equal(l.state,'disposed');assert.equal(a.released.length,1);assert.equal(word(a.released[0].packet,12),1);
    assert.deepEqual(a.controller.getStatus(),{residentBytes:0,readyLayers:0,pendingLayers:0,handles:0,recoveryBytes:0});
  }finally{await a.controller.close();await f.close();}
});

test('a layer disposed while context recovery submits a target releases the acknowledged new-epoch identity',async()=>{
  const f=await fixture();let park=false,resume,started;
  const begun=new Promise(resolve=>{started=resolve;});
  const a=adapter({submitBake:async(packet,context)=>{
    if(!park)return ack(context);started();return await new Promise(resolve=>{resume=()=>resolve(ack(context));});
  }});
  try{
    const layer=a.controller.createLayer();await layer.update(f.frame);a.controller.invalidate();park=true;
    const recovery=a.controller.recover();await begun;const disposed=layer.dispose();resume();await Promise.all([recovery,disposed]);
    assert.equal(a.released.length,1);assert.equal(a.released[0].context.epoch,2);
    assert.deepEqual(a.controller.getStatus(),{residentBytes:0,readyLayers:0,pendingLayers:0,handles:0,recoveryBytes:0});
  }finally{await a.controller.close();await f.close();}
});

test('failed first use retires its empty native ID before another attempt and peak budget keeps existing layer',async()=>{
  const f=await fixture();let reject=true;
  const a=adapter({submitBake:async(packet,context)=>{
    if(reject){reject=false;throw Error('native rejected first use');}return ack(context);
  }});
  try{
    const cache=a.controller,layer=cache.createLayer();await assert.rejects(layer.update(f.frame),/first use/);
    assert.equal(layer.state,'empty');assert.equal(word(a.released[0].packet,12),0);
    await layer.update({...f.frame,width:2048,height:2048});assert.equal(word(a.baked.at(-1).packet,8),2);
    const pending=cache.createLayer();await pending.update({...f.frame,width:2048,height:2048});
    assert.equal(cache.getStatus().residentBytes,32*1024*1024);assert.equal(layer.state,'ready');
    await assert.rejects(layer.update(f.frame),/budget/);assert.equal(cache.getStatus().residentBytes,32*1024*1024);
    assert.throws(()=>cache.setPlacements(Array(1)),/ready/);
    const authored={layer,x:0,y:0,width:1,height:1};cache.setPlacements([authored]);authored.x=900;
    const packet=cache.encodePresentation(encodeProjectFrame({...f.frame,clearAlpha:1,outputAlpha:'opaque'},9,new Map()));assert.equal(new DataView(packet.buffer).getFloat32(40,true),0);
  }finally{await a.controller.close();await f.close();}
});
