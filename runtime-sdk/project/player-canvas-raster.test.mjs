// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyImageData2DPixels} from '@egret/engine';
import {createPlayerRaster} from './player-raster.mjs';
import {usableSharedGameCapabilities,withSharedGameMedia} from './shared-game-capabilities.mjs';
import {analyzeGameCapabilities} from './game-capabilities.mjs';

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

test('only the Android source exporter admits the optional offscreen canvas capability',()=>{
  const args={required:['host.canvas2d'],metafile:{inputs:{}},projectRoot:'.',workspaceRoot:'.',
    networkEnabled:false,enforced:true};
  assert.equal(analyzeGameCapabilities({...args,target:'android'}).admitted,true);
  for(const target of ['ios','harmonyos','openharmony-api20'])
    assert.deepEqual(analyzeGameCapabilities({...args,target}).unsupportedRequirements,['host.canvas2d']);
});
