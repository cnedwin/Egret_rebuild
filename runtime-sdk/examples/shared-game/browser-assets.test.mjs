// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {CancellationController} from '@egret/runtime';
import {createBrowserProjectAssets} from './browser-assets.mjs';
import {createReferenceBrowserHost} from './browser-host.mjs';

const url=new URL('https://local.invalid/game/');
const bytes=new Uint8Array(150000).map((_,i)=>i&255);
test('browser adapter reads only declared assets and produces bounded owned chunks',async()=>{
  const stop=new AbortController();
  const calls=[];
  const assets=createBrowserProjectAssets(url,['data.bin','中文.json'],stop.signal,async (target)=>{
    calls.push(target.href);
    return new Response(target.pathname.endsWith('data.bin')?bytes:new TextEncoder().encode('{"value":"白鹭"}'));
  });
  assert.equal(await assets.readText('中文.json'),'{"value":"白鹭"}');
  assert.deepEqual(await assets.readBytes('data.bin'),bytes);
  const chunks=[];
  for await(const chunk of assets.readChunks('data.bin'))chunks.push(chunk);
  assert.ok(chunks.every(chunk=>chunk.length>0&&chunk.length<=65536));
  assert.deepEqual(Buffer.concat(chunks.map(row=>Buffer.from(row))),Buffer.from(bytes));
  await assert.rejects(assets.readBytes('../data.bin'),{name:'NotFoundError'});
  assert.equal(calls.length,3);
  stop.abort();
  await assert.rejects(assets.readBytes('data.bin'),{name:'AbortError'});
});
test('a direct read refuses oversize and reports missing declared files',async()=>{
  const stop=new AbortController();
  const assets=createBrowserProjectAssets(url,['large.bin','missing.bin'],stop.signal,async target=>
    target.pathname.endsWith('missing.bin')?new Response(null,{status:404}):new Response(new Uint8Array(262145)));
  await assert.rejects(assets.readBytes('large.bin'),RangeError);
  await assert.rejects(assets.readText('missing.bin'),{name:'NotFoundError'});
});

// Engine asset managers send a DOM-free structural CancellationSignal, not a
// browser AbortSignal. This is the exact shape used by Spine resource loads.
test('DOM-free engine cancellation is bridged to fetch and listeners retire',async()=>{
  const life=new AbortController(),engine=new CancellationController();
  let observed;
  const assets=createBrowserProjectAssets(url,['data.bin'],life.signal,async(_url,{signal})=>{
    observed=signal;return new Response(bytes);
  });
  assert.deepEqual(await assets.readBytes('data.bin',engine.signal),bytes);
  assert.ok(observed instanceof AbortSignal);
  engine.abort(new Error('retired engine lease'));
  await assert.rejects(assets.readBytes('data.bin',engine.signal),/retired engine lease/);
});

// Native view images are requested from the shared Engine AssetManager, which
// passes a structural CancellationSignal rather than a DOM AbortSignal.
test('reference view image decoder admits engine signals and retires late browser bitmaps',async()=>{
  const life=new AbortController(),engine=new CancellationController();
  const oldBitmap=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap'),oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  let decoded=0,closed=0,draws=0,finish;
  const makeBitmap=()=>({width:2,height:2,close(){closed++;}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:async()=>{decoded++;return finish?finish.promise:makeBitmap();}});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(name){assert.equal(name,'canvas');const canvas={width:0,height:0,getContext(){return {canvas,drawImage(){draws++;},getImageData(){return {data:new Uint8ClampedArray(16)};}};}};return canvas;}}});
  const adapter=await createReferenceBrowserHost({name:'image-control'},life.signal,url,'webgl2'),decode=adapter.host.decodeViewImage;
  try{
    const image=await decode(Uint8Array.of(7),engine.signal);
    assert.equal(image.width,2);assert.deepEqual([decoded,closed,draws],[1,1,1]);
    const canceled=new CancellationController(),reason=new Error('retired before decode');canceled.abort(reason);
    await assert.rejects(decode(Uint8Array.of(7),canceled.signal),error=>error===reason);
    assert.deepEqual([decoded,closed,draws],[1,1,1]);
    let resolve;finish={promise:new Promise(yes=>{resolve=yes;})};
    const pending=decode(Uint8Array.of(7),engine.signal),late=new Error('retired during decode');engine.abort(late);resolve(makeBitmap());
    await assert.rejects(pending,error=>error===late);assert.deepEqual([decoded,closed,draws],[2,2,1]);
    const stale=new CancellationController(),stop=new Error('reference host closed');life.abort(stop);
    await assert.rejects(decode(Uint8Array.of(7),stale.signal),error=>error===stop);assert.deepEqual([decoded,closed,draws],[2,2,1]);
  }finally{
    await adapter.close();
    if(oldBitmap)Object.defineProperty(globalThis,'createImageBitmap',oldBitmap);else delete globalThis.createImageBitmap;
    if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else delete globalThis.document;
  }
});

test('reference raster paints alphabetic baselines from its exact measured run ascent',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document'),calls=[];let context;
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(){const canvas={width:0,height:0,getContext(){context={canvas,textBaseline:'alphabetic',measureText(){return {width:5,fontBoundingBoxAscent:6,fontBoundingBoxDescent:2,actualBoundingBoxLeft:0,actualBoundingBoxAscent:5,actualBoundingBoxRight:5,actualBoundingBoxDescent:1};},fillText(...args){calls.push([this.textBaseline,...args]);},strokeText(...args){calls.push([this.textBaseline,...args]);},getImageData(){return {data:new Uint8ClampedArray(canvas.width*canvas.height*4)};}};return context;}};return canvas;}}});
  const controller=new AbortController(),adapter=await createReferenceBrowserHost({name:'text-control'},controller.signal,url,'webgl2');
  try{
    const run={text:'工',x:2,y:-1,size:9,fontFamily:'sans-serif',weight:400,color:'#fff',maxWidth:9,strokeWidth:1};
    assert.equal(adapter.host.raster.measureTextInk([run])[0].ascent,6);
    adapter.host.raster.drawText(12,12,[run]);
    assert.deepEqual(calls,[['alphabetic','工',2,5,9],['alphabetic','工',2,5,9]]);
  }finally{await adapter.close();if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;}
});

// The native portable encoder derives camera aspect from the fixed logical
// project buffer on every capture. The reference renderer must do the same
// when a game changes cameras, irrespective of the CSS viewport or DPR.
test('shared browser World3D uses the native logical aspect before every render',async()=>{
  const {drawReferenceWorld}=await import('./browser-host.mjs');
  const {Scene3D,createPerspectiveCamera3D,createOrthographicCamera3D}=await import('@egret/engine/world3d');
  const scene=new Scene3D(),project={width:960,height:540},aspect=project.width/project.height;
  const expectedPerspective=createPerspectiveCamera3D({fov:49,aspect}),expectedOrtho=createOrthographicCamera3D({height:7,aspect});
  const perspective=createPerspectiveCamera3D({fov:49}),ortho=createOrthographicCamera3D({height:7,aspect:3});
  const expected=[expectedPerspective,expectedOrtho,expectedPerspective];let draws=0;
  const renderer={render(actualScene,camera){
    assert.equal(actualScene,scene);assert.equal(camera.aspect,aspect);
    camera.updateProjectionMatrix();expected[draws].updateProjectionMatrix();
    assert.deepEqual(camera.projectionMatrix,expected[draws].projectionMatrix);draws++;
  }};
  drawReferenceWorld(renderer,{scene,camera:perspective},project);
  drawReferenceWorld(renderer,{scene,camera:ortho},project);
  perspective.aspect=2;
  drawReferenceWorld(renderer,{scene,camera:perspective},project);
  assert.equal(draws,3);
});
