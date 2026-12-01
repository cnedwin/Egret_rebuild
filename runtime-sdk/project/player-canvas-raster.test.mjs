// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels} from '@egret/engine';
import {createPlayerRaster} from './player-raster.mjs';
import {usableSharedGameCapabilities,withSharedGameMedia} from './shared-game-capabilities.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {openGame} from '../ios/fixture-game.mjs';
import {PAGE,createScene} from '../scene/scene.mjs';

function fixture() {
  const jobs=[],abort=new AbortController();
  let id=0,fail=false;
  const native={canvasRasterVersion:()=>1,raster(encoded){
    const job=JSON.parse(encoded);jobs.push({job,length:encoded.length});
    if(job.op==='canvasCreate')return JSON.stringify({id:++id});
    if(job.op==='canvasAppend'&&fail)return JSON.stringify({error:'invalid paint'});
    if(job.op==='canvasRead')return JSON.stringify({width:job.width,height:job.height,
      pixels:Buffer.alloc(job.width*job.height*4,127).toString('base64')});
    return JSON.stringify({ok:true});
  }};
  return {native,jobs,abort,fail:()=>{fail=true}};
}

test('canvas raster requires an exact native version and a real provider',()=>{
  const {native,abort}=fixture();
  assert.equal(createPlayerRaster({...native,canvasRasterVersion:()=>0},abort.signal).canvas,undefined);
  assert.equal(createPlayerRaster({...native,canvasRasterVersion:()=>1.5},abort.signal).canvas,undefined);
  const raster=createPlayerRaster(native,abort.signal);
  const host=withSharedGameMedia({sharedGameCapabilities:[]},{raster});
  assert.ok(host.sharedGameCapabilities.includes('host.canvas2d'));
  assert.deepEqual(usableSharedGameCapabilities({raster:{}},['host.canvas2d']),[]);
  assert.deepEqual(usableSharedGameCapabilities(host,['host.canvas2d']),['host.canvas2d']);
});

test('canvas commands are chunked in order and read as a bounded immutable image',()=>{
  const {native,jobs,abort}=fixture();
  const canvas=createPlayerRaster(native,abort.signal).canvas;
  const id=canvas.create(2960,1620);
  const commands=Array.from({length:15000},(_,i)=>['fillRect',i%20,0,2,3]);
  assert.equal(canvas.append(id,commands),true);
  const batches=jobs.filter(({job})=>job.op==='canvasAppend');
  assert(batches.length>1);
  assert(batches.every(({job,length})=>job.commands.length<=4096&&length<=120000));
  assert.deepEqual(batches.flatMap(({job})=>job.commands),commands);
  const tile=canvas.readTile(id,2959,1619,1,1);
  assert.equal(tile.width,1);assert.equal(tile.height,1);
  assert.deepEqual(copyImageData2DPixels(tile),Uint8Array.of(127,127,127,127));
  assert.throws(()=>canvas.readTile(id,2959,1619,2,1),/bounds/i);
  assert.equal(canvas.release(id),true);
  assert.equal(canvas.release(id),false);
  assert.throws(()=>canvas.readTile(id,0,0,1,1),/surface/i);
  assert.throws(()=>canvas.create(4096,4096),/budget/i);
  abort.abort();
  assert.throws(()=>canvas.create(1,1));
});

test('a failed draw transaction cannot publish partial pixels or retain a live surface',()=>{
  const {native,jobs,abort,fail}=fixture();
  const canvas=createPlayerRaster(native,abort.signal).canvas;
  const id=canvas.create(4,4);
  fail();
  assert.throws(()=>canvas.append(id,[['fillRect',0,0,1,1]]),/invalid paint/);
  assert.throws(()=>canvas.readTile(id,0,0,1,1),/surface/i);
  assert.equal(canvas.release(id),false);
  assert.ok(jobs.some(({job})=>job.op==='canvasRelease'&&job.id===id));
});

test('negotiated V8 Canvas tiles copy straight RGBA into a bounded caller-owned buffer without Base64',()=>{
  const {native,jobs,abort}=fixture();
  const pixels=Uint8Array.of(0,0,0,0,240,17,99,128,1,2,3,255,250,128,0,255);
  let received,reads=0;
  const binary={...native,canvasReadBinaryVersion:()=>1,canvasReadBinary(id,x,y,w,h,destination){
    assert.equal(id,1);assert.deepEqual([x,y,w,h],[1,1,2,2]);
    assert.ok(destination instanceof ArrayBuffer);assert.equal(destination.byteLength,16);
    received=new Uint8Array(destination);received.set(pixels);reads++;return true;
  }};
  const canvas=createPlayerRaster(binary,abort.signal).canvas,id=canvas.create(5,5);
  const tile=canvas.readTile(id,1,1,2,2);
  assert.equal(reads,1);assert.deepEqual(copyImageData2DPixels(tile),pixels);
  assert.ok(!jobs.some(({job})=>job.op==='canvasRead'),'Binary path must never encode/decode the large legacy JSON pixel response');
  received.fill(19);assert.deepEqual(copyImageData2DPixels(tile),pixels,'Owned ImageData must not borrow the writable bridge buffer');
  assert.throws(()=>canvas.readTile(id,4,4,2,2),/bounds/i);assert.equal(reads,1);
  canvas.release(id);assert.throws(()=>canvas.readTile(id,1,1,2,2),/surface/i);assert.equal(reads,1);
});

test('binary tile refusal/cancellation never falls back to a second painted snapshot; old host remains on Base64',()=>{
  const {native,jobs,abort}=fixture();
  let binaryCalls=0;
  const raster=createPlayerRaster({...native,canvasReadBinaryVersion:()=>1,canvasReadBinary(){binaryCalls++;return false;}},abort.signal);
  const id=raster.canvas.create(2,2);assert.throws(()=>raster.canvas.readTile(id,0,0,2,2),/binary canvas read refused/i);
  assert.equal(binaryCalls,1);assert.ok(!jobs.some(({job})=>job.op==='canvasRead'));
  const older=createPlayerRaster({...native,canvasReadBinaryVersion:()=>2,canvasReadBinary(){throw Error('unknown version called');}},abort.signal).canvas;
  const oldId=older.create(2,2);assert.equal(copyImageData2DPixels(older.readTile(oldId,0,0,1,1)).length,4);
  assert.ok(jobs.some(({job})=>job.op==='canvasRead'&&job.id===oldId));
  assert.throws(()=>createPlayerRaster({...native,canvasReadBinaryVersion:()=>1},abort.signal),/binary canvas read bridge/i);
  const canceled=new AbortController(),onRead=createPlayerRaster({...native,canvasReadBinaryVersion:()=>1,
    canvasReadBinary(){canceled.abort(new Error('owner retired during read'));return true;}},canceled.signal).canvas;
  const canceledId=onRead.create(2,2);assert.throws(()=>onRead.readTile(canceledId,0,0,1,1),/owner retired during read/);
});

test('binary atlas publication sends exact owned ArrayBuffer once; legacy host and refusal are distinct',async()=>{
  const reference=await createScene();const uploads=[],releases=[],legacy=[];
  const definition={width:320,height:192,openGame};
  const native={pageBinaryVersion:()=>1,pageBinary(id,w,h,buffer){
    assert.ok(buffer instanceof ArrayBuffer);assert.equal(buffer.byteLength,w*h*4);
    uploads.push({id,w,h,data:Buffer.from(new Uint8Array(buffer))});return true;},
    page(id,w,h,base64){legacy.push({id,w,h,data:Buffer.from(base64,'base64')});},releasePage(id){releases.push(id);}};
  const project=createAndroidPortableProject(definition,native);
  try{
    await project.start();assert.deepEqual(uploads,[{id:PAGE.id,w:32,h:8,data:Buffer.from(reference.pageBytes())}]);
    assert.deepEqual(legacy,[]);project.pause();project.resume();assert.equal(uploads.length,1);
    await project.close();assert.deepEqual(releases,[PAGE.id]);
    const refused=createAndroidPortableProject(definition,{...native,pageBinary(){return false;}});
    await assert.rejects(refused.start(),/publication failed/i);await refused.close().catch(()=>{});
    assert.deepEqual(legacy,[],'An admitted binary host refusal cannot silently republish as Base64');
    assert.deepEqual(releases,[PAGE.id],'Refused page never becomes a resident');
    const old=createAndroidPortableProject(definition,{...native,pageBinaryVersion:()=>2});
    await old.start();assert.deepEqual(legacy,[{id:PAGE.id,w:32,h:8,data:Buffer.from(reference.pageBytes())}]);await old.close();
    assert.throws(()=>createAndroidPortableProject(definition,{...native,pageBinary:undefined}),/binary page bridge/i);
  }finally{await project.close();await reference.close();}
});

test('only the Android source exporter admits the optional offscreen canvas capability',()=>{
  const args={required:['host.canvas2d'],metafile:{inputs:{}},projectRoot:'.',workspaceRoot:'.',
    networkEnabled:false,enforced:true};
  assert.equal(analyzeGameCapabilities({...args,target:'android'}).admitted,true);
  for(const target of ['ios','harmonyos','openharmony-api20'])
    assert.deepEqual(analyzeGameCapabilities({...args,target}).unsupportedRequirements,['host.canvas2d']);
});
