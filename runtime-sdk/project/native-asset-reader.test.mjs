// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createPlayerAssets} from './player-text-assets.mjs';
import {createNativeAssetReader} from './native-asset-reader.mjs';

test('range reader asks the actual native bridge for an exact region and preserves cancellation',async()=>{
  const source=new Uint8Array(200000).map((_,i)=>i%251),log=[];
  let pending,owner;const lifetime=new AbortController();
  const native={
    openRangeChunks(id,path,start,length){log.push([path,start,length]);pending={id,at:start,end:start+length};return pull(id);},
    nextChunk:pull,
    takeTextResult(){return '';},
    takeBytesResult(){return pending?.value;},
    cancelReadText(id){log.push(['cancel',id]);pending=undefined;}
  };
  function pull(id){queueMicrotask(()=>{
    if(pending?.id!==id)return;
    if(pending.at===pending.end){owner.textResult(id,'eof');return;}
    pending.value=source.slice(pending.at,Math.min(pending.end,pending.at+65536));pending.at+=pending.value.length;owner.textResult(id,'');
  });return true;}
  owner=createPlayerAssets(native,lifetime.signal);
  const reader=createNativeAssetReader({assets:owner.assets},{index:{'assets/level.bin':source.length}});
  const result=await reader.readBytes('level.bin',{range:{start:67000,end:140999,total:200000}});
  assert.equal(result.status,206);assert.equal(result.offset,67000);assert.deepEqual(new Uint8Array(result.bytes),source.slice(67000,141000));
  assert.deepEqual(log[0],['assets/level.bin',67000,74000]);
  assert.equal((await reader.readBytes('missing.bin')).status,404);
  assert.equal((await reader.readBytes('level.bin',{range:{start:10,end:20,total:99}})).status,416);
  assert.equal((await reader.readBytes('../level.bin')).status,404);
  const abort=new AbortController();let iterator=owner.assets.readRangeChunks('assets/level.bin',90000,100000,abort.signal);
  const pendingRead=iterator.next();abort.abort(new Error('cancel fixture'));
  await assert.rejects(pendingRead,/cancel fixture/);assert.equal(pending,undefined);
  assert.ok(log.some(row=>row[0]==='cancel'));
});

test('older hosts stream-discard prefix, return exact owned bytes and close early',async()=>{
  let transferred=0,retired=0;
  const bytes=new Uint8Array(170000).map((_,i)=>i%239);
  const host={assets:{async *readChunks(){
    try{for(let at=0;at<bytes.length;at+=65536){const value=bytes.slice(at,at+65536);transferred+=value.length;yield value;}}
    finally{retired++;}
  }}};
  const reader=createNativeAssetReader(host,{index:{'assets/model.bin':bytes.length}});
  const r=await reader.readBytes('model.bin',{range:{start:65500,end:65699,total:bytes.length}});
  assert.equal(r.status,206);assert.equal(r.offset,65500);assert.deepEqual(new Uint8Array(r.bytes),bytes.slice(65500,65700));
  assert.equal(retired,1);assert.equal(transferred,131072);
  await assert.rejects(async()=>createNativeAssetReader({assets:{async *readChunks(){yield new Uint8Array(1);}}},{index:{'assets/bad.bin':3}}).readBytes('bad.bin'),/truncated/);
  for(const chunks of [[new Uint8Array(4)],[new Uint8Array(3),new Uint8Array(1)]]){
    const bad=createNativeAssetReader({assets:{async *readChunks(){yield* chunks;}}},{index:{'assets/bad.bin':3}});
    await assert.rejects(bad.readBytes('bad.bin'),/exceeded/);
  }
});

test('packaged JSON and image sources keep UTF-8, straight pixels and explicit ownership',async()=>{
  const {createImageData2D}=await import('@egret/engine');
  const pixels=new Uint8Array([12,34,56,128]);
  const host={assets:{readText:async()=>String.fromCharCode(0xfeff)+'{"label":"白鹭"}'},
    images:{decode(bytes){assert.deepEqual([...bytes],[1,2]);return createImageData2D({width:1,height:1,pixels});}}};
  const reader=createNativeAssetReader(host,{index:{'assets/label.json':20}});
  assert.deepEqual(await reader.readJson('label.json'),{status:200,value:{label:'白鹭'}});
  const image=await reader.decodeImage(new Uint8Array([1,2]),{mimeType:'image/png'});
  assert.deepEqual([image.width,image.height,...image.data],[1,1,12,34,56,128]);
  pixels[0]=99;assert.equal(image.data[0],12);
  image.close();assert.throws(()=>image.data,/closed/);
});
